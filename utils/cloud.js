/**
 * 调云函数 transcribe：查词（lookup）、读音（tts）。打分在 utils/soe-client.js。
 */
const TIMEOUT_MS = 20000

function call(data, timeout) {
  return new Promise(function (resolve, reject) {
    if (!wx.cloud || !wx.cloud.callFunction) {
      reject(new Error('云开发没初始化'))
      return
    }
    const timer = setTimeout(function () { reject(new Error('网络太慢，没等到回复')) }, timeout || TIMEOUT_MS)
    wx.cloud.callFunction({
      name: 'transcribe',
      data: data,
      success: function (res) {
        clearTimeout(timer)
        const r = res && res.result
        if (r && r.ok) resolve(r)
        else reject(new Error((r && r.error) || '云函数出错了'))
      },
      fail: function (err) {
        clearTimeout(timer)
        reject(new Error((err && err.errMsg) || '云函数没调通'))
      }
    })
  })
}

/** 查音标和释义：words 最多 200 个一次，多了分批。返回 Promise<[{ word, phonetic, meaning }]> */
function lookup(words) {
  const list = (words || []).slice()
  const batches = []
  while (list.length) batches.push(list.splice(0, 200))
  return batches.reduce(function (p, batch) {
    return p.then(function (acc) {
      return call({ action: 'lookup', words: batch }, 30000).then(function (r) { return acc.concat(r.items || []) })
    })
  }, Promise.resolve([]))
}

function tts(text, voice) {
  return call({ action: 'tts', text: text, voice: voice }).then(function (r) { return r.audio })
}

/** 整句翻译：texts[] → zh[] */
function translate(texts) {
  return call({ action: 'translate', texts: texts }, 60000).then(function (r) { return r.zh || [] })
}

/** AI 对话：messages [{role:'user'|'assistant', content}]，system: 'line' | 'word' */
function chat(messages, system) {
  return new Promise(function (resolve, reject) {
    if (!wx.cloud || !wx.cloud.callFunction) { reject(new Error('云开发没初始化')); return }
    const timer = setTimeout(function () { reject(new Error('AI 想太久了，再试一次')) }, 60000)
    wx.cloud.callFunction({
      name: 'transcribe',
      data: { action: 'chat', messages: messages, system: system || 'line' },
      success: function (res) {
        clearTimeout(timer)
        const r = res && res.result
        if (r && r.ok) resolve(r.text)
        else { const e = new Error((r && r.error) || 'AI 出错了'); e.code = r && r.code; reject(e) }
      },
      fail: function (err) { clearTimeout(timer); reject(new Error((err && err.errMsg) || '云函数没调通')) }
    })
  })
}

module.exports = { call: call, lookup: lookup, tts: tts, translate: translate, chat: chat }
