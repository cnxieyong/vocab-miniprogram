/**
 * 上传新版本到微信小程序。
 * 自己升版本号，不用手改。用开发者工具的登录态，不需要上传密钥。
 * 用法：node tools/publish.js [说明文字]
 *
 * 上传过程会实时打印开发者工具的输出——卡住的时候能看见卡在哪一步。
 */
const fs = require('fs')
const net = require('net')
const path = require('path')
const { spawn } = require('child_process')

const ROOT = path.resolve(__dirname, '..')
const VERSION_FILE = path.join(ROOT, '.version')
const UPLOAD_TIMEOUT_MS = 180000
const CLI_PORT = 24242
const CANDIDATES = [
  'C:\\Program Files (x86)\\Tencent\\微信web开发者工具\\cli.bat',
  'C:\\Program Files\\Tencent\\微信web开发者工具\\cli.bat',
  'D:\\微信web开发者工具\\cli.bat',
  'D:\\Program Files\\微信web开发者工具\\cli.bat'
]

function readVersion() {
  try {
    const text = fs.readFileSync(VERSION_FILE, 'utf8').trim()
    if (/^\d+\.\d+\.\d+$/.test(text)) return text
  } catch (error) {}
  return '1.2.0'
}

function bump(version) {
  const parts = version.split('.').map(Number)
  parts[2] += 1
  return parts.join('.')
}

function findCli() {
  for (const item of CANDIDATES) {
    if (fs.existsSync(item)) return item
  }
  return null
}

/** 开发者工具开着才谈得上上传；端口不通八成是没打开或者没登录 */
function portOpen(port) {
  return new Promise(function (resolve) {
    const socket = net.connect({ host: '127.0.0.1', port: port })
    const done = function (value) {
      socket.destroy()
      resolve(value)
    }
    socket.setTimeout(1200)
    socket.on('connect', () => done(true))
    socket.on('timeout', () => done(false))
    socket.on('error', () => done(false))
  })
}

/** net session 需要管理员权限，跑得通就说明当前是提权的 */
function isElevated() {
  try {
    require('child_process').execSync('net session', { stdio: 'ignore' })
    return true
  } catch (error) {
    return false
  }
}

async function main() {
  const cli = findCli()
  if (!cli) {
    console.error('没找到微信开发者工具。装好后重试。')
    process.exit(1)
  }

  console.log('检查开发者工具…')
  if (!(await portOpen(CLI_PORT))) {
    console.error('连不上开发者工具（端口 ' + CLI_PORT + ' 没开）。')
    console.error('先做这两件事再重试：')
    console.error('  1. 打开微信开发者工具，并确认已经登录（左上角有你的头像）')
    console.error('  2. 设置 -> 安全设置 -> 打开「服务端口」')
    process.exit(1)
  }
  console.log('开发者工具在运行，服务端口正常')

  if (isElevated()) {
    console.log('')
    console.log('注意：现在是以管理员身份在跑。开发者工具 CLI 用管理员跑有卡住的风险，')
    console.log('如果下面卡住不动了，关掉窗口，改成直接双击桌面的快捷方式再试一次。')
    console.log('')
  }

  // 想跳大版本：VERSION=2.1.0 node tools/publish.js "说明"
  const version = /^\d+\.\d+\.\d+$/.test(process.env.VERSION || '') ? process.env.VERSION : bump(readVersion())
  const desc = (process.argv[2] || '更新课程').replace(/"/g, "'")
  console.log('准备上传 ' + version + '：' + desc)

  // 把版本号写进包里。手机上跑的到底是哪一版，一直是靠猜的
  // （.version 在 .gitignore 里，不会被打包，所以必须在包里放一个真实文件）。
  const buildInfoFile = path.join(ROOT, 'data', 'build-info.js')
  // 必须用本地时间。第一版用了 toISOString()，那是 UTC，
  // 显示出来比用户手表的北京时间早 8 小时，看着就像对不上。
  const now = new Date()
  const pad = function (n) { return n < 10 ? '0' + n : String(n) }
  const builtAt = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()) +
    ' ' + pad(now.getHours()) + ':' + pad(now.getMinutes())
  fs.writeFileSync(buildInfoFile,
    '// 由 tools/publish.js 自动生成，不要手改\n' +
    'module.exports = { version: ' + JSON.stringify(version) +
    ', builtAt: ' + JSON.stringify(builtAt) + ' }\n',
    'utf8')
  console.log('版本号已写入 data/build-info.js')

  // 按真实打包体积判断，别拍脑袋定阈值
  const packSize = require('./pack-size.js')
  const measured = packSize.measure(ROOT)
  console.log('打包体积 ' + (measured.bytes / 1024).toFixed(1) + ' KB / 上限 2048 KB' +
    '（最大：' + (measured.files[0] ? measured.files[0].path.replace(/^\//, '') : '无') + '）')
  if (measured.bytes > packSize.LIMIT_BYTES) {
    console.error('超出微信 2MB 主包上限 ' +
      ((measured.bytes - packSize.LIMIT_BYTES) / 1024).toFixed(0) + ' KB。')
    console.error('删掉几段课程视频，或把素材换短一点再来。')
    process.exit(1)
  }
  if (measured.bytes > packSize.COMFORT_BYTES) {
    console.log('注意：离 2MB 上限只剩 ' +
      ((packSize.LIMIT_BYTES - measured.bytes) / 1024).toFixed(0) + ' KB，再加课就装不下了。')
  }

  console.log('开始上传，下面会实时显示开发者工具的输出…\n')

  const child = spawn('powershell.exe', [
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    '& "' + cli + '" upload --project "' + ROOT +
      '" --version ' + version + ' --desc "' + desc + '"'
  ], { stdio: ['inherit', 'pipe', 'pipe'] })
  // 开发者工具上传失败时退出码可能还是 0（比如包超过 2MB），所以还要看它说了什么
  let said = ''
  child.stdout.on('data', function (d) { said += d; process.stdout.write(d) })
  child.stderr.on('data', function (d) { said += d; process.stderr.write(d) })

  const timer = setTimeout(function () {
    console.error('\n上传超过 ' + (UPLOAD_TIMEOUT_MS / 1000) + ' 秒还没结束，判定卡住了。')
    console.error('最常见的原因：')
    console.error('  - 开发者工具窗口里弹了对话框在等你点（比如登录过期、需要重启）')
    console.error('  - 工具正在重新编译整个项目，多等一会儿再试')
    console.error('  - 以管理员身份运行了（这次已经检查过，应该不是）')
    try { child.kill() } catch (error) {}
    process.exit(1)
  }, UPLOAD_TIMEOUT_MS)

  child.on('exit', function (code) {
    clearTimeout(timer)
    const failed = /\[error\]|exceed max limit|源码包超出/.test(said)
    if (code !== 0 || failed) {
      console.error('\n上传失败（退出码 ' + code + '）。上面是开发者工具的原话。')
      process.exit(1)
    }
    fs.writeFileSync(VERSION_FILE, version)
    console.log('\n已上传 ' + version)
    console.log('最后一步：去微信公众平台 -> 版本管理，把 ' + version + ' 设为体验版，')
    console.log('然后手机上关掉小程序重开，就能看到新的课。')
  })
}

main()
