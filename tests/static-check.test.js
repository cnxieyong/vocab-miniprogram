/*
 * 静态检查：语法、JSON 合法性、页面注册、跳转死链、包体积。
 * 不需要模拟微信环境，跑得很快。
 * 用法：node tests/static-check.test.js
 */
const fs = require('fs')
const path = require('path')
const vm = require('vm')

const ROOT = path.resolve(__dirname, '..')
const SKIP_DIRS = ['node_modules', '.git', 'miniprogram_npm']

const results = []
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' })
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '   >> ' + detail : ''))
}

function walk(dir, out) {
  out = out || []
  let entries = []
  try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch (e) { return out }
  entries.forEach(function (entry) {
    if (SKIP_DIRS.indexOf(entry.name) >= 0) return
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else out.push(full)
  })
  return out
}

const files = walk(ROOT)
const rel = (p) => p.replace(ROOT, '').replace(/\\/g, '/')

/* ---------- 1. 所有 .js 语法正确 ---------- */
console.log('========== 1. 语法 ==========')
const jsFiles = files.filter((f) => f.endsWith('.js'))
const broken = []
jsFiles.forEach(function (file) {
  const source = fs.readFileSync(file, 'utf8')
  try {
    new vm.Script(source, { filename: file })
  } catch (error) {
    broken.push(rel(file) + ' -> ' + error.message)
  }
})
check('全部 ' + jsFiles.length + ' 个 js 文件语法正确', broken.length === 0, broken.join(' | '))

/* ---------- 2. 所有 .json 合法 ---------- */
console.log('\n========== 2. JSON ==========')
const jsonFiles = files.filter((f) => f.endsWith('.json'))
const badJson = []
jsonFiles.forEach(function (file) {
  try {
    JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    badJson.push(rel(file) + ' -> ' + error.message)
  }
})
check('全部 ' + jsonFiles.length + ' 个 json 文件合法', badJson.length === 0, badJson.join(' | '))

/* ---------- 3. app.json 里注册的页面都真实存在，且四件套齐全 ---------- */
console.log('\n========== 3. 页面注册 ==========')
const app = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'))
const missingPage = []
const missingPart = []
app.pages.forEach(function (page) {
  const base = path.join(ROOT, page)
  if (!fs.existsSync(base + '.js')) missingPage.push(page + '.js')
  if (!fs.existsSync(base + '.wxml')) missingPage.push(page + '.wxml')
  ;['.js', '.wxml', '.json'].forEach(function (ext) {
    if (!fs.existsSync(base + ext)) missingPart.push(page + ext)
  })
})
check('app.json 注册了 ' + app.pages.length + ' 个页面', app.pages.length > 0, app.pages.join(', '))
check('注册的页面文件都存在', missingPage.length === 0, missingPage.join(' | '))
check('每个页面都有 js/wxml/json', missingPart.length === 0, missingPart.join(' | '))

// 反向：有页面文件但没注册
const pageDirs = []
const pagesRoot = path.join(ROOT, 'pages')
if (fs.existsSync(pagesRoot)) {
  fs.readdirSync(pagesRoot, { withFileTypes: true }).forEach(function (entry) {
    if (!entry.isDirectory()) return
    const js = path.join(pagesRoot, entry.name, entry.name + '.js')
    if (fs.existsSync(js)) pageDirs.push('pages/' + entry.name + '/' + entry.name)
  })
}
const unregistered = pageDirs.filter((p) => app.pages.indexOf(p) < 0)
check('没有孤儿页面（有代码但没注册）', unregistered.length === 0, unregistered.join(' | '))

// 组件也要在页面 json 里声明
const usedComponents = []
const pageJsons = files.filter((f) => /\\pages\\|\\pages\//.test(rel(f)) && f.endsWith('.json'))
pageJsons.forEach(function (file) {
  let cfg = {}
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) { return }
  Object.keys(cfg.usingComponents || {}).forEach(function (name) {
    usedComponents.push({ page: rel(file), name: name, target: cfg.usingComponents[name] })
  })
})
const badComponent = usedComponents.filter(function (item) {
  const target = item.target.replace(/^\//, '')
  return !fs.existsSync(path.join(ROOT, target + '.js'))
})
check('页面引用的组件都真实存在（' + usedComponents.length + ' 处）',
  badComponent.length === 0,
  badComponent.map((b) => b.page + ' -> ' + b.target).join(' | '))

/* ---------- 4. 跳转没有死链 ---------- */
console.log('\n========== 4. 跳转死链 ==========')
const navTargets = []
const navPattern = /navigateTo\(\s*\{\s*url:\s*['"`]\/([^'"`?]+)/g
files.filter((f) => f.endsWith('.js')).forEach(function (file) {
  const source = fs.readFileSync(file, 'utf8')
  let matched
  while ((matched = navPattern.exec(source)) !== null) {
    navTargets.push({ from: rel(file), to: matched[1] })
  }
})
const deadLinks = navTargets.filter(function (item) {
  return app.pages.indexOf(item.to) < 0
})
check('找到 ' + navTargets.length + ' 处页面跳转', navTargets.length > 0, '')
check('没有跳转到未注册页面的死链', deadLinks.length === 0,
  deadLinks.map((d) => d.from + ' -> ' + d.to).join(' | '))

/* ---------- 5. 主包体积不能超 2MB ---------- */
// 和 tools/publish.js 共用同一份计算，别再各写一套
console.log('\n========== 5. 包体积 ==========')
const packSize = require(path.join(ROOT, 'tools/pack-size.js'))
const measured = packSize.measure(ROOT)
const packedKB = measured.bytes / 1024
const limitKB = packSize.LIMIT_BYTES / 1024
const isIgnored = (relPath) => packSize.isIgnored(ROOT, relPath)
check('打包体积 ' + packedKB.toFixed(1) + ' KB 在 ' + limitKB + ' KB 以内',
  measured.bytes <= packSize.LIMIT_BYTES,
  '超了 ' + ((measured.bytes - packSize.LIMIT_BYTES) / 1024).toFixed(0) + ' KB')
check('还剩一点余量（至少 100 KB）',
  measured.bytes <= packSize.COMFORT_BYTES,
  '剩余 ' + (limitKB - packedKB).toFixed(0) + ' KB')
console.log('        最大的几个文件：' + measured.files.slice(0, 3).map(function (file) {
  return file.path.replace(/^\//, '') + ' ' + (file.size / 1024).toFixed(0) + 'KB'
}).join(' / '))

/* ---------- 6. 不该打进包的东西要排除 ---------- */
console.log('\n========== 6. 打包排除 ==========')
check('测试目录不进包', isIgnored('/tests/x.js'), '')
check('本机听写工具不进包', isIgnored('/tools/x.py'), '')
check('视频素材目录不进包', isIgnored('/assets/downloads/x.mp4'), '')

/* ---------- 7. 没有把密钥写进代码 ---------- */
console.log('\n========== 7. 密钥泄漏 ==========')
const leak = []
files.filter((f) => /\.(js|json|py|md)$/.test(f)).forEach(function (file) {
  const relPath = rel(file)
  // docs 是给人看的说明，tests 不进包（里面本来就有假密钥当夹具）
  if (relPath.indexOf('/docs/') === 0 || relPath.indexOf('/tests/') === 0) return
  const source = fs.readFileSync(file, 'utf8')
  if (/AKID[A-Za-z0-9]{16,}/.test(source)) leak.push(relPath + ' 疑似硬编码 SecretId')
  if (/secretKey['"]?\s*[:=]\s*['"][A-Za-z0-9]{20,}['"]/i.test(source)) leak.push(relPath + ' 疑似硬编码 SecretKey')
})
check('代码里没有硬编码的腾讯云密钥', leak.length === 0, leak.join(' | '))

const config = require(path.join(ROOT, 'config.js'))
check('config.js 里只有环境 ID，没有密钥',
  Object.keys(config).join(',') === 'envId', Object.keys(config).join(','))

/* ============================================================
 * 版本号显示（手机和模拟器数据分离，界面上必须能看到是哪一版）
 * ========================================================== */
console.log('\n========== 版本号 ==========')

const publishSrc = fs.readFileSync(path.join(ROOT, 'tools/publish.js'), 'utf8')
// 只看 builtAt 那一行的赋值，不看注释——注释里也会出现 toISOString 这个词
// （第一版就因为注释而把"通过"的详情写成了"还在用 toISOString"，自相矛盾）
const utcAssign = /builtAt\s*=\s*[^\n]*toISOString/.test(publishSrc)
check('构建时间用本地时间，不能用 toISOString（那是 UTC，会比北京时间早 8 小时）',
  !utcAssign, utcAssign ? '确实还在用 toISOString' : '用的是本地时间')

const buildFile = path.join(ROOT, 'data/build-info.js')
check('build-info.js 存在（上传前由 publish.js 生成）', fs.existsSync(buildFile), buildFile)
if (fs.existsSync(buildFile)) {
  const info = require(buildFile)
  check('有版本号', !!info.version, info.version)
  check('时间格式是 YYYY-MM-DD HH:MM',
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(info.builtAt || '')), String(info.builtAt))
}

const meWxml = fs.readFileSync(path.join(ROOT, 'pages/me/me.wxml'), 'utf8')
check('「我的」页把版本号显示出来了', /版本\s*\{\{version\}\}/.test(meWxml), '')

/* ==========================================================
 * .bat 必须用 CRLF。
 *
 * 踩过一次：用 LF 写了个上传 bat，用户双击直接报
 *   系统找不到指定的路径 / 'il' 不是内部或外部命令 / '紑' 不是内部或外部命令
 * cmd 按块读批处理文件，纯 LF 会让行边界错位，中文（多字节）和 goto 标签
 * 骑在边界上就被切成碎片，碎片被当成命令执行。换 CRLF 就正常。
 * UTF-8 + chcp 65001 本身没问题，不要顺手改掉。
 * ========================================================== */
console.log('\n========== bat 换行符 ==========')

// 只查这个项目自己的 bat。桌面是大家的公共地盘，
// 第一版图省事扫了整个桌面，结果把别的项目的打开Blender工位.bat 也判成失败，
// 那是噪音不是 bug。
const desktop = path.join(process.env.USERPROFILE || '', 'Desktop')
const batFiles = []
fs.readdirSync(ROOT).filter((n) => /\.bat$/i.test(n))
  .forEach((n) => batFiles.push(path.join(ROOT, n)))
try {
  fs.readdirSync(desktop).filter(function (n) {
    return /\.bat$/i.test(n) && n.indexOf('NBA英语') === 0
  }).forEach((n) => batFiles.push(path.join(desktop, n)))
} catch (error) {}

// 旧版的「一键出课」「自检」bat 已随 NBA 精听一起删了；以后再加 bat 这里会自动查
batFiles.forEach(function (full) {
  const name = path.basename(full)
  const latin = fs.readFileSync(full).toString('latin1')
  const crlf = (latin.match(/\r\n/g) || []).length
  const bareLf = (latin.match(/\n/g) || []).length - crlf
  check(name + ' 是 CRLF 换行（LF 会让 cmd 把中文切碎）',
    bareLf === 0 && crlf > 0, 'CRLF ' + crlf + ' 处，裸 LF ' + bareLf + ' 处')
})

console.log('\n========== require 必须写死路径 ==========')
// 2026-11-26 踩过：data/levels.js 里 require(file) 用变量传路径，电脑上 node 能跑、单元测试全过，
// 小程序里却打包不进去，关卡列表整个是空的。
const dynReq = []
files.filter((f) => f.endsWith('.js')).forEach(function (file) {
  const r = rel(file)
  if (/^\/(tests|tools|node_modules|materials|cloudfunctions)\//.test(r)) return
  const src = fs.readFileSync(file, 'utf8')
  if (/\brequire\(\s*[^'"\s)]/.test(src)) dynReq.push(r)
})
check('小程序代码里的 require 都写死路径', dynReq.length === 0, dynReq.join(', '))

console.log('\n========== 页面字段不能和方法同名 ==========')
// 2026-11-25 真机 bug：单词关用 this.done 当计数器，把 done() 方法盖成了数字，
// 结算弹层点「继续」毫无反应。凡页面/组件里 this.xxx = … 赋值的名字，不能和方法重名。
const clashes = []
app.pages.concat(['components/stage-result/stage-result']).forEach(function (p) {
  const file = path.join(ROOT, p + '.js')
  if (!fs.existsSync(file)) return
  const src = fs.readFileSync(file, 'utf8')
  const methods = new Set(Array.from(src.matchAll(/^ {2,4}(\w+)\s*\([^)]*\)\s*\{/gm), (m) => m[1]))
  const fields = new Set(Array.from(src.matchAll(/this\.(\w+)\s*(?:=(?!=)|\+\+|--|\+=|-=)/g), (m) => m[1]))
  fields.forEach(function (f) { if (methods.has(f)) clashes.push(p + ' 的 ' + f) })
})
check('没有字段把同名方法盖掉', clashes.length === 0, clashes.join(' | '))

console.log('\n========== 结果 ==========')
// 计数必须放在所有 check 之后。以前算在中间，新增用例后会出现
// "通过 17 / 23" 却又说"全部通过"这种自相矛盾的报告。
const passed = results.filter((x) => x.ok).length
console.log('通过 ' + passed + ' / ' + results.length)
const failed = results.filter((x) => !x.ok)
if (failed.length) {
  console.log('\n未通过：')
  failed.forEach((f) => console.log('  - ' + f.name + (f.detail ? '  >> ' + f.detail : '')))
  process.exit(1)
}
console.log('全部通过')
