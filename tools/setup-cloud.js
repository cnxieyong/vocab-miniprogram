/**
 * 接上云开发：把环境 ID 写进 config.js，并检查云函数是否就绪。
 * 密钥不写进代码，只放在云函数的环境变量里（下面会打印设置路径）。
 *
 * 用法：node tools/setup-cloud.js <环境ID>
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const CONFIG = path.join(ROOT, 'config.js')
const CF_DIR = path.join(ROOT, 'cloudfunctions', 'transcribe')

const envId = (process.argv[2] || '').trim()

if (!envId) {
  console.error('用法：node tools/setup-cloud.js <环境ID>')
  console.error('环境 ID 在 云开发控制台 -> 设置 -> 环境 里复制。')
  process.exit(1)
}

if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{2,}$/.test(envId)) {
  console.error('环境 ID 看着不对：' + envId)
  console.error('它应该是英文数字和短横线，形如 nba-english-1a2b3c4d5e6f7g8h')
  process.exit(1)
}

fs.writeFileSync(CONFIG, [
  '/**',
  ' * 云开发环境 ID。',
  ' * 腾讯云密钥不要写在这个文件里，只放在云函数的环境变量中。',
  ' */',
  'module.exports = {',
  "  envId: '" + envId + "'",
  '}',
  ''
].join('\n'), 'utf8')
console.log('已写入 config.js，环境 ID = ' + envId)

// 云函数是否齐全
const missing = ['index.js', 'package.json'].filter(function (name) {
  return !fs.existsSync(path.join(CF_DIR, name))
})
if (missing.length) {
  console.error('云函数缺文件：' + missing.join('、'))
  process.exit(1)
}
console.log('云函数 cloudfunctions/transcribe 文件齐全')

console.log('')
console.log('还需要手动做两件事（在微信开发者工具里）：')
console.log('')
console.log('1) 部署云函数')
console.log('   右键 cloudfunctions/transcribe -> 上传并部署：云端安装依赖')
console.log('')
console.log('2) 给云函数配密钥')
console.log('   云开发控制台 -> 云函数 -> transcribe -> 配置 -> 环境变量，加两条：')
console.log('     TENCENT_SECRET_ID   = 你的 SecretId')
console.log('     TENCENT_SECRET_KEY  = 你的 SecretKey')
console.log('')
console.log('   可选：')
console.log('     TENCENT_REGION = ap-guangzhou   （默认广州）')
console.log('     ASR_ENGINE     = 16k_zh_en      （默认中英混说）')
console.log('')
console.log('做完后，在开发者工具里重新编译，首页点「放入视频，自动出字幕」就能用了。')
