/**
 * 单词配图：第一次用到某个词时让云函数画一张卡通图（存在云存储），
 * 拿到的 fileID 记在这个词身上（word.img；旧的 word.pic 是免费网站画的，画不对，作废不用），以后直接显示，不再画。
 * 一次只画一张（排队），不然手机热点扛不住。
 */
const cloud = require('./cloud')
const store = require('./store')

const waiting = {}   // key → Promise<fileID>
const failed = {}    // 这次打开小程序里画失败的词，不反复重试
let chain = Promise.resolve()
let off = false      // 腾讯云画图没开通：这次打开小程序里不再试

function picOf(key) {
  const w = store.load().words[key]
  return (w && w.img) || ''
}

function wait(ms) {
  return new Promise(function (r) { setTimeout(r, ms) })
}

function drawOnce(w) {
  return cloud.call({ action: 'picture', text: w.text, meaning: w.meaning, example: w.example || '' }, 70000).then(function (r) {
    if (!r || !r.fileID) throw new Error('没拿到图片')
    return r.fileID
  })
}

/** 拿某个词的图：有就直接给，没有就排队画（失败自动重试一次）。Promise<fileID>，画不出来是 '' */
function get(key) {
  const have = picOf(key)
  if (have) return Promise.resolve(have)
  if (failed[key] || off) return Promise.resolve('')
  if (waiting[key]) return waiting[key]
  const p = chain.then(function () {
    const again = picOf(key)
    if (again) return again
    if (off) return ''
    const w = store.load().words[key]
    if (!w) return ''
    return drawOnce(w).catch(function (e) {
      if (/开通|计费|not open|AuthFailure|UnauthorizedOperation/i.test(String(e && e.message))) { off = true; throw e }
      return wait(3000).then(function () { return drawOnce(w) })
    }).then(function (fileID) {
      store.update(function (s) {
        if (s.words[key]) s.words[key].img = fileID
        return s
      })
      return fileID
    })
  }).catch(function () {
    failed[key] = true
    return ''
  }).then(function (id) {
    delete waiting[key]
    return id
  })
  waiting[key] = p
  chain = p
  return p
}

/** 图画得不对：扔掉旧图重画一张。Promise<fileID>，画不出来是 ''（旧图也不要了） */
function redraw(key) {
  if (waiting[key]) return waiting[key]
  store.update(function (s) {
    if (s.words[key]) delete s.words[key].img
    return s
  })
  delete failed[key]
  return get(key)
}

/** 提前把这一组词的图排上队 */
function prepare(keys) {
  ;(keys || []).forEach(function (k) { get(k) })
}

/** 已经有图的其他词（选图题的干扰项用） */
function others(exceptKey) {
  const words = store.load().words
  return Object.keys(words).filter(function (k) { return k !== exceptKey && words[k].img }).map(function (k) { return Object.assign({}, words[k], { pic: words[k].img }) })
}

/** 画图功能这次能不能用（没开通就是 false） */
function available() { return !off }

module.exports = { available: available, get: get, redraw: redraw, prepare: prepare, picOf: picOf, others: others }
