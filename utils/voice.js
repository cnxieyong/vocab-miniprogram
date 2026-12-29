/**
 * 读单词 / 例句（美式英语，腾讯云语音合成，男声 / 女声可选）。
 * 第一次读某个词要联网合成，合成好的 mp3 存在手机里，之后直接播，不再联网。
 */
const cloud = require('./cloud')

const VOICES = [{ id: 'male', name: '男声' }, { id: 'female', name: '女声' }]
const VOICE_KEY = 'vb_voice'
const CACHE_KEY = 'vb_tts3' // 3: 换成腾讯大模型音色（更清楚），旧缓存作废
const DIR = wx.env.USER_DATA_PATH + '/tts3'
// 清掉旧缓存（有道读音）
;['tts', 'tts2'].forEach(function (d) {
  try { wx.getFileSystemManager().rmdirSync(wx.env.USER_DATA_PATH + '/' + d, true) } catch (e) {}
})
try { wx.removeStorageSync('vb_tts'); wx.removeStorageSync('vb_tts2') } catch (e) {}

let cache = null
let ctx = null
let playing = ''

function voice() {
  let v = ''
  try { v = wx.getStorageSync(VOICE_KEY) } catch (e) {}
  return v === 'female' ? 'female' : 'male'
}

function setVoice(id) {
  try { wx.setStorageSync(VOICE_KEY, id === 'female' ? 'female' : 'male') } catch (e) {}
}

function cacheMap() {
  if (!cache) {
    try { cache = wx.getStorageSync(CACHE_KEY) || {} } catch (e) { cache = {} }
  }
  return cache
}

function slug(text) {
  let h = 0
  const s = String(text)
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '-' + h.toString(36)
}

function fileFor(text, v) {
  const fs = wx.getFileSystemManager()
  const id = v + ':' + text
  const path = cacheMap()[id]
  if (path) {
    try { fs.accessSync(path); return Promise.resolve(path) } catch (e) {}
  }
  return cloud.tts(text, v).then(function (b64) {
    try { fs.mkdirSync(DIR, true) } catch (e) {}
    const file = DIR + '/' + v + '-' + slug(text) + '.mp3'
    fs.writeFileSync(file, b64, 'base64')
    cacheMap()[id] = file
    try { wx.setStorageSync(CACHE_KEY, cacheMap()) } catch (e) {}
    return file
  })
}

function audio() {
  if (!ctx) {
    // 苹果手机开了静音键也要出声（ctx.obeyMuteSwitch 这个老写法苹果已经不认了）
    try { wx.setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: false }) } catch (e) {}
    ctx = wx.createInnerAudioContext()
    ctx.onError(function () {
      // 存下来的读音文件坏了：删掉，下次重新合成
      const bad = playing
      playing = ''
      if (bad) {
        const m = cacheMap()
        Object.keys(m).forEach(function (k) { if (k.slice(k.indexOf(':') + 1) === bad) delete m[k] })
        try { wx.setStorageSync(CACHE_KEY, m) } catch (e) {}
      }
    })
    ctx.onEnded(function () { playing = '' })
    ctx.onStop(function () { playing = '' })
  }
  return ctx
}

/** 读出来。返回 Promise<boolean>：没读出来（没网、合成失败）是 false */
function say(text) {
  const t = String(text || '').trim()
  if (!t) return Promise.resolve(false)
  const v = voice()
  playing = t
  return fileFor(t, v).then(function (path) {
    if (playing !== t) return true // 等合成的时候已经点了别的
    const a = audio()
    a.stop()
    a.src = path
    a.play()
    return true
  }).catch(function () {
    playing = ''
    return false
  })
}

/** 先合成好放着（进学习页时把这一组词都准备好，点的时候不用等） */
function prepare(texts) {
  const v = voice()
  return (texts || []).reduce(function (p, t) {
    return p.then(function () { return fileFor(t, v).catch(function () {}) })
  }, Promise.resolve())
}

function stop() {
  playing = ''
  if (ctx) ctx.stop()
}

module.exports = { VOICES: VOICES, voice: voice, setVoice: setVoice, say: say, prepare: prepare, stop: stop }
