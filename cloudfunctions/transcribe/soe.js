/**
 * 腾讯云 口语评测（新版，WebSocket）—— 录音识别模式：整段音频一次发完，拿回分数。
 * 文档：https://cloud.tencent.com/document/product/1774/107497
 *
 *   地址   wss://soe.cloud.tencent.com/soe/api/<appid>?<参数>&signature=...
 *   签名   除 signature 外的参数按字典序拼成「host/path?k=v&...」（拼的时候不做 urlencode），
 *          HMAC-SHA1(SecretKey) → Base64 → urlencode 后放进 signature
 *   流程   握手消息 code=0 → 发整段音频（上限 60 秒）→ 发 {"type":"end"} → 收到 final=1 → 断开
 *
 * 2026-11-25 用 SecretId/Key + APPID 实测：读对 96 分；最后一个词读错 82 分，那个词 0 分。
 */
const crypto = require('crypto')
const WebSocket = require('ws')
const { parseResult } = require('./soe-parse')

const HOST = 'soe.cloud.tencent.com'
const FORMATS = { pcm: 0, wav: 1, mp3: 2 }

function uuid() {
  return crypto.randomBytes(16).toString('hex').replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')
}

function buildUrl(opts) {
  const now = Math.floor(Date.now() / 1000)
  const params = {
    secretid: opts.secretId,
    timestamp: now,
    expired: now + 3600,
    nonce: Math.floor(Math.random() * 1e9) + 1,
    server_engine_type: '16k_en',
    voice_id: uuid(),
    voice_format: FORMATS[opts.format || 'mp3'],
    ref_text: opts.refText,
    // 0 单词，1 句子，2 段落
    eval_mode: opts.mode === 'paragraph' ? 2 : (opts.mode === 'word' ? 0 : 1),
    // 1.0 最宽松（小朋友）… 4.0 最严格（成人）。上班族练口语取中间偏严
    score_coeff: opts.scoreCoeff || 3.0,
    rec_mode: 1,
    text_mode: 0
  }
  const keys = Object.keys(params).sort()
  const path = '/soe/api/' + opts.appId
  const raw = HOST + path + '?' + keys.map(function (k) { return k + '=' + params[k] }).join('&')
  const signature = crypto.createHmac('sha1', opts.secretKey).update(raw).digest('base64')
  const query = keys.map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]) }).join('&')
  return 'wss://' + HOST + path + '?' + query + '&signature=' + encodeURIComponent(signature)
}

const KNOWN = {
  4003: '口语评测服务没开通',
  4004: '口语评测次数用完了（资源包耗尽）',
  4014: '录音太长了（最多 60 秒）',
  4105: '没听到声音，录音可能是空的',
  4102: '参考文本是空的'
}

function evaluate(opts) {
  return new Promise(function (resolve, reject) {
    const ws = new WebSocket(buildUrl(opts))
    let last = null
    let sent = false
    let finished = false
    const done = function (err, val) {
      if (finished) return
      finished = true
      clearTimeout(timer)
      try { ws.close() } catch (e) {}
      if (err) reject(err)
      else resolve(val)
    }
    const timer = setTimeout(function () {
      try { ws.terminate() } catch (e) {}
      done(new Error('口语评测超时（25 秒）'))
    }, 25000)
    ws.on('message', function (data) {
      let msg
      try { msg = JSON.parse(data.toString()) } catch (e) { return }
      if (msg.code !== 0) {
        const err = new Error((KNOWN[msg.code] || '口语评测报错') + '（' + msg.code + '：' + msg.message + '）')
        err.code = msg.code
        return done(err)
      }
      if (!sent) {
        sent = true
        ws.send(opts.audio)
        ws.send(JSON.stringify({ type: 'end' }))
      }
      if (msg.result) last = msg.result
      if (msg.final === 1) {
        if (!last) return done(new Error('口语评测没有返回结果'))
        done(null, parseResult(last))
      }
    })
    ws.on('error', function (e) { done(new Error('连不上口语评测：' + e.message)) })
    ws.on('close', function (code) {
      if (!finished) done(new Error('口语评测连接断开（' + code + '）'))
    })
  })
}

module.exports = { evaluate: evaluate, buildUrl: buildUrl }
