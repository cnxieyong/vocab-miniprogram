/**
 * 把 .bat 统一改成 CRLF。
 *
 * 为什么需要这个：
 * 我写的上传 bat 用了 LF 换行，双击就报
 *   系统找不到指定的路径 / 'il' 不是内部或外部命令 / '紑' 不是内部或外部命令
 * ——cmd 的批处理器按块读文件，纯 LF 会让行边界错位，
 *   中文（多字节）和 goto 标签正好骑在边界上就被切成碎片当命令执行。
 * 同一份内容换成 CRLF 就一切正常。UTF-8 + chcp 65001 反而没问题，别改它。
 *
 * 用法：node tools/fix-bat-eol.js
 */
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const DESKTOP = path.join(process.env.USERPROFILE || '', 'Desktop')

// 只修项目自己的 bat + 桌面上的 NBA英语-*。
// 桌面是公共地盘，别的项目的文件不要动。
const TARGETS = [
  path.join(ROOT, '一键出课.bat'),
  path.join(ROOT, '自检.bat'),
  path.join(DESKTOP, 'NBA英语-上传.bat'),
  path.join(DESKTOP, 'NBA英语-自检.bat')
]

let changed = 0
for (const file of TARGETS) {
  if (!fs.existsSync(file)) {
    console.log('跳过（不存在）：' + file)
    continue
  }
  const buf = fs.readFileSync(file)
  const latin = buf.toString('latin1')
  const crlf = (latin.match(/\r\n/g) || []).length
  const bareLf = (latin.match(/\n/g) || []).length - crlf

  if (bareLf === 0) {
    console.log('已经是 CRLF，不动：' + path.basename(file))
    continue
  }
  // 先把可能存在的 CRLF 归一成 LF，再统一换成 CRLF，避免重复转换
  const fixed = latin.replace(/\r\n/g, '\n').replace(/\n/g, '\r\n')
  fs.writeFileSync(file, Buffer.from(fixed, 'latin1'), null)
  changed++
  console.log('已修：' + path.basename(file) + '（裸 LF ' + bareLf + ' 处 -> CRLF）')
}

console.log('\n共修 ' + changed + ' 个 bat')
