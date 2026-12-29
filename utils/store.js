/**
 * 背单词的数据存在手机本机（规则在 utils/vocab.js）。
 * 页面里：const s = store.load(); ...; store.save(vocab.xxx(s, ...))
 */
const vocab = require('./vocab')

const KEY = 'vb_v1'

function load() {
  try { return vocab.normalize(wx.getStorageSync(KEY)) } catch (e) { return vocab.emptyState() }
}

function save(state) {
  try { wx.setStorageSync(KEY, state); return true } catch (e) {
    wx.showToast({ title: '手机存储满了，没存上', icon: 'none' })
    return false
  }
}

/** 读、改、存一步做完：store.update(function (s) { return vocab.toggle(s, key, 'fav') }) */
function update(fn) {
  const next = fn(load())
  save(next)
  return next
}

function today() {
  return vocab.dayKey()
}

module.exports = { KEY: KEY, load: load, save: save, update: update, today: today }
