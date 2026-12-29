/**
 * 算小程序真实打包体积：按 project.config.json 里的 packOptions.ignore 排除。
 * 上传前的体检和静态检查都用这一份，别再各写一套。
 */
const fs = require('fs')
const path = require('path')

const SKIP_DIRS = ['node_modules', '.git', 'miniprogram_npm']
const LIMIT_BYTES = 2 * 1024 * 1024          // 微信主包硬上限 2MB
const COMFORT_BYTES = 2 * 1024 * 1024 - 100 * 1024  // 留 100KB 余量才安心

function readIgnore(root) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'project.config.json'), 'utf8'))
    return ((config.packOptions || {}).ignore || [])
  } catch (error) {
    return []
  }
}

/**
 * 四种规则都要认：folder / file / suffix / prefix / regexp。
 * 之前只写了 folder 和 file，suffix 规则（.log / .txt）根本没生效，
 * 于是根目录那几十个临时 .txt 一直被算进体积，看着比真实包大 90KB。
 */
function makeMatcher(ignore) {
  const rules = ignore.map(function (rule) {
    const value = String(rule.value || '')
    let regexp = null
    if (rule.type === 'regexp') {
      try { regexp = new RegExp(value) } catch (error) { regexp = null }
    }
    return { type: rule.type, value: value, regexp: regexp }
  })

  return function (relPath) {
    return rules.some(function (rule) {
      if (rule.type === 'folder') {
        return relPath.indexOf('/' + rule.value + '/') >= 0 || relPath.indexOf(rule.value + '/') === 1
      }
      if (rule.type === 'file') return relPath === '/' + rule.value
      if (rule.type === 'suffix') {
        return rule.value !== '' && relPath.slice(-rule.value.length) === rule.value
      }
      if (rule.type === 'prefix') {
        return rule.value !== '' && relPath.indexOf('/' + rule.value) === 1
      }
      if (rule.type === 'regexp') {
        return !!rule.regexp && rule.regexp.test(relPath)
      }
      return false
    })
  }
}

/** 返回 { bytes, files }，files 是 { path, size } 列表（大的在前） */
/** 云函数目录不进小程序包（它单独上传到云端） */
function cloudRoot(root) {
  try {
    const config = JSON.parse(fs.readFileSync(path.join(root, 'project.config.json'), 'utf8'))
    return String(config.cloudfunctionRoot || '').replace(/[\/]+$/, '')
  } catch (error) {
    return ''
  }
}

function measure(root) {
  const ignore = readIgnore(root)
  const cf = cloudRoot(root)
  if (cf) ignore.push({ type: 'folder', value: cf })
  const isIgnored = makeMatcher(ignore)
  const files = []

  function walk(dir) {
    let entries = []
    try { entries = fs.readdirSync(dir, { withFileTypes: true }) } catch (error) { return }
    entries.forEach(function (entry) {
      if (SKIP_DIRS.indexOf(entry.name) >= 0) return
      const full = path.join(dir, entry.name)
      // 以前是 full.replace(root, '') —— Windows 上 root 用的是斜杠、
      // path.join 出来的是反斜杠，replace 匹配不上，relPath 就变成整条绝对路径，
      // 于是 type=file 的规则（要等于 /assets/demo.mp4）永远不成立，
      // 明明已经忽略的 demo.mp4、speech.mp4 又被算进体积，虚高 2.2MB。
      const relPath = '/' + path.relative(root, full).replace(/\\/g, '/')
      if (entry.isDirectory()) { walk(full); return }
      if (isIgnored(relPath)) return
      let size = 0
      try { size = fs.statSync(full).size } catch (error) { return }
      files.push({ path: relPath, size: size })
    })
  }

  walk(root)
  files.sort(function (a, b) { return b.size - a.size })
  const bytes = files.reduce(function (sum, file) { return sum + file.size }, 0)
  return { bytes: bytes, files: files }
}

module.exports = {
  measure: measure,
  LIMIT_BYTES: LIMIT_BYTES,
  COMFORT_BYTES: COMFORT_BYTES,
  isIgnored: function (root, relPath) { return makeMatcher(readIgnore(root))(relPath) }
}
