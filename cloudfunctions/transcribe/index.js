/**
 * 在云端听视频，不在用户电脑上转。
 * 密钥只放在云函数环境变量：TENCENT_SECRET_ID、TENCENT_SECRET_KEY。
 * 可选：TENCENT_REGION（默认 ap-guangzhou）、ASR_ENGINE（默认 16k_zh_en）。
 */

const cloud = require('wx-server-sdk')
const https = require('https')
const crypto = require('crypto')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })

const ASR_HOST = 'asr.tencentcloudapi.com'
const ASR_SERVICE = 'asr'
const ASR_VERSION = '2019-06-14'
const TMT_HOST = 'tmt.tencentcloudapi.com'
const TMT_SERVICE = 'tmt'
const TMT_VERSION = '2018-03-21'

function hmac(key, message) {
  return crypto.createHmac('sha256', key).update(message).digest()
}

function sha256(message) {
  return crypto.createHash('sha256').update(message).digest('hex')
}

function sign({ secretId, secretKey, service, host, action, version, region, payload, timestamp }) {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
  const canonicalHeaders = 'content-type:application/json; charset=utf-8\nhost:' + host + '\n'
  const signedHeaders = 'content-type;host'
  const canonicalRequest = [
    'POST',
    '/',
    '',
    canonicalHeaders,
    signedHeaders,
    sha256(payload)
  ].join('\n')
  const credentialScope = date + '/' + service + '/tc3_request'
  const stringToSign = [
    'TC3-HMAC-SHA256',
    String(timestamp),
    credentialScope,
    sha256(canonicalRequest)
  ].join('\n')
  const secretDate = hmac('TC3' + secretKey, date)
  const secretService = hmac(secretDate, service)
  const secretSigning = hmac(secretService, 'tc3_request')
  const signature = hmac(secretSigning, stringToSign).toString('hex')
  return 'TC3-HMAC-SHA256 Credential=' + secretId + '/' + credentialScope +
    ', SignedHeaders=' + signedHeaders + ', Signature=' + signature
}

function callTencent({ service, host, action, version, payload }) {
  const secretId = process.env.TENCENT_SECRET_ID || ''
  const secretKey = process.env.TENCENT_SECRET_KEY || ''
  if (!secretId || !secretKey) {
    return Promise.reject(new Error('云函数还没有配置腾讯云密钥'))
  }
  const region = process.env.TENCENT_REGION || 'ap-guangzhou'
  const body = JSON.stringify(payload)
  const timestamp = Math.floor(Date.now() / 1000)
  const authorization = sign({
    secretId: secretId,
    secretKey: secretKey,
    service: service,
    host: host,
    action: action,
    version: version,
    region: region,
    payload: body,
    timestamp: timestamp
  })
  return new Promise(function (resolve, reject) {
    const req = https.request({
      host: host,
      method: 'POST',
      path: '/',
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json; charset=utf-8',
        Host: host,
        'X-TC-Action': action,
        'X-TC-Timestamp': String(timestamp),
        'X-TC-Version': version,
        'X-TC-Region': region
      }
    }, function (res) {
      let raw = ''
      res.on('data', function (chunk) { raw += chunk })
      res.on('end', function () {
        let json
        try {
          json = JSON.parse(raw)
        } catch (error) {
          reject(new Error('云端返回了无法识别的内容'))
          return
        }
        if (!json.Response) {
          reject(new Error('云端没有返回结果'))
          return
        }
        if (json.Response.Error) {
          reject(new Error(json.Response.Error.Message || '云端识别失败'))
          return
        }
        resolve(json.Response)
      })
    })
    req.on('error', function () {
      reject(new Error('连不上腾讯云'))
    })
    req.write(body)
    req.end()
  })
}

function seconds(ms) {
  return Math.round((Number(ms) || 0) / 10) / 100
}

function parseResultText(text) {
  const lines = String(text || '').split(/\r?\n/)
  const sentences = []
  const pattern = /\[(\d+):(\d+(?:\.\d+)?),(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/
  lines.forEach(function (line) {
    const matched = line.match(pattern)
    if (!matched) return
    const start = Number(matched[1]) * 60 + Number(matched[2])
    const end = Number(matched[3]) * 60 + Number(matched[4])
    const english = String(matched[5] || '').trim()
    if (!english) return
    sentences.push({ start: start, end: end, english: english })
  })
  return sentences
}

function fromDetails(details) {
  return (details || []).map(function (item) {
    return {
      start: seconds(item.StartMs),
      end: seconds(item.EndMs),
      english: String(item.FinalSentence || item.WrittenText || '').trim()
    }
  }).filter(function (item) {
    return item.english
  })
}

function tidy(raw) {
  const sorted = raw.filter(function (item) {
    return item.english
  }).sort(function (a, b) {
    return a.start - b.start
  })
  const sentences = []
  sorted.forEach(function (item) {
    let start = Math.max(0, Number(item.start) || 0)
    let end = Number(item.end) || 0
    if (end <= start) end = start + 0.4
    // 只在真的重叠时收一下。ASR 常给出「上一句结束 == 下一句开始」的连续时间戳，
    // 那是正常的，不能被当成重叠去砍，否则每句都会短一点点，字幕就跟声音差开了。
    const previous = sentences[sentences.length - 1]
    if (previous && previous.end > start) {
      previous.end = Math.round(Math.max(previous.start + 0.2, start) * 100) / 100
    }
    sentences.push({
      id: sentences.length + 1,
      start: Math.round(start * 100) / 100,
      end: Math.round(end * 100) / 100,
      english: item.english,
      chinese: '',
      words: []
    })
  })
  return sentences
}

async function translateLines(sentences) {
  if (!sentences.length) return false
  const joined = sentences.map(function (item) { return item.english }).join('\n')
  if (joined.length > 5000) return false
  try {
    const response = await callTencent({
      service: TMT_SERVICE,
      host: TMT_HOST,
      action: 'TextTranslate',
      version: TMT_VERSION,
      payload: {
        SourceText: joined,
        Source: 'auto',
        Target: 'zh',
        ProjectId: 0
      }
    })
    const lines = String(response.TargetText || '').split('\n')
    if (lines.length !== sentences.length) return false
    sentences.forEach(function (item, index) {
      item.chinese = lines[index].trim()
    })
    return true
  } catch (error) {
    return false
  }
}

async function createTask(fileID) {
  const urlRes = await cloud.getTempFileURL({ fileList: [fileID] })
  const file = urlRes.fileList && urlRes.fileList[0]
  if (!file || file.status !== 0 || !file.tempFileURL) {
    throw new Error('视频还不能给云端读取')
  }
  const response = await callTencent({
    service: ASR_SERVICE,
    host: ASR_HOST,
    action: 'CreateRecTask',
    version: ASR_VERSION,
    payload: {
      EngineModelType: process.env.ASR_ENGINE || '16k_zh_en',
      ChannelNum: 1,
      ResTextFormat: 3,
      SentenceMaxLength: 80,
      SourceType: 0,
      Url: file.tempFileURL,
      SpeakerDiarization: 0,
      ConvertNumMode: 1
    }
  })
  const taskId = response.Data && response.Data.TaskId
  if (!taskId) throw new Error('云端没有收下这个识别任务')
  return { ok: true, status: 'waiting', taskId: taskId }
}

async function queryTask(taskId) {
  const response = await callTencent({
    service: ASR_SERVICE,
    host: ASR_HOST,
    action: 'DescribeTaskStatus',
    version: ASR_VERSION,
    payload: { TaskId: Number(taskId) }
  })
  const data = response.Data || {}
  const status = Number(data.Status)
  if (status === 0 || status === 1) {
    return { ok: true, status: status === 0 ? 'waiting' : 'doing', taskId: taskId }
  }
  if (status === 3) {
    return { ok: false, status: 'failed', error: data.ErrorMsg || '识别失败' }
  }
  if (status !== 2) {
    return { ok: true, status: 'doing', taskId: taskId }
  }
  let raw = fromDetails(data.ResultDetail)
  if (!raw.length) raw = parseResultText(data.Result)
  const sentences = tidy(raw)
  if (!sentences.length) {
    return { ok: false, status: 'failed', error: '没有听出带时间的句子' }
  }
  const translated = await translateLines(sentences)
  return {
    ok: true,
    status: 'done',
    taskId: taskId,
    translated: translated,
    sentences: sentences
  }
}

/**
 * 跟读打分：腾讯云口语评测（新版）。
 * 录音短的直接放在 event.audio（base64），长的先传云存储、给 event.fileID，取完就删。
 * 密钥用这个云函数已经配好的 TENCENT_SECRET_ID / TENCENT_SECRET_KEY；
 * SOE_APPID 是腾讯云账号的 APPID（不是密钥），也要配在云函数的环境变量里。
 */
const MAX_AUDIO = 3 * 1024 * 1024

async function scoreSpeech(event) {
  const secretId = (process.env.TENCENT_SECRET_ID || '').trim()
  const secretKey = (process.env.TENCENT_SECRET_KEY || '').trim()
  if (!secretId || !secretKey) return { ok: false, error: '云函数还没有配置腾讯云密钥' }
  const appId = (process.env.SOE_APPID || '').trim()
  if (!appId) return { ok: false, error: '云函数还没有配置 SOE_APPID' }
  const refText = String(event.refText || '').trim()
  if (!refText) return { ok: false, error: '没有参考句子' }

  let audio = null
  if (event.audio) {
    audio = Buffer.from(String(event.audio), 'base64')
  } else if (event.fileID) {
    const res = await cloud.downloadFile({ fileID: event.fileID })
    audio = res.fileContent
    cloud.deleteFile({ fileList: [event.fileID] }).catch(function () {})
  }
  if (!audio || !audio.length) return { ok: false, error: '没收到录音' }
  if (audio.length > MAX_AUDIO) return { ok: false, error: '录音太长了' }

  const soe = require('./soe')
  const r = await soe.evaluate({
    secretId: secretId,
    secretKey: secretKey,
    appId: appId,
    audio: audio,
    refText: refText,
    mode: event.mode === 'paragraph' || event.mode === 'word' ? event.mode : 'sentence',
    format: 'mp3'
  })
  return Object.assign({ ok: true }, r)
}

/**
 * 查词：自己往词书里加词时，自动补音标和中文意思。
 * 先查 dict.json.gz（ECDICT 里常见的 4.5 万个词和短语），查不到的用机器翻译补个中文意思（没有音标）。
 * event.words: ['dress', 'give up', ...]（最多 200 个）→ { ok, items: [{ word, phonetic, meaning, found }] }
 */
let DICT = null
function dict() {
  if (!DICT) {
    const zlib = require('zlib')
    const fs = require('fs')
    const path = require('path')
    DICT = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'dict.json.gz'))).toString('utf8'))
  }
  return DICT
}

function baseForms(w) {
  const out = [w]
  if (/ies$/.test(w)) out.push(w.slice(0, -3) + 'y')
  if (/es$/.test(w)) out.push(w.slice(0, -2))
  if (/s$/.test(w)) out.push(w.slice(0, -1))
  if (/ied$/.test(w)) out.push(w.slice(0, -3) + 'y')
  if (/ed$/.test(w)) { out.push(w.slice(0, -2)); out.push(w.slice(0, -1)) }
  if (/ing$/.test(w)) { out.push(w.slice(0, -3)); out.push(w.slice(0, -3) + 'e') }
  return out
}

async function lookup(event) {
  const words = (Array.isArray(event.words) ? event.words : []).slice(0, 200)
    .map(function (w) { return String(w || '').trim() }).filter(Boolean)
  const table = dict()
  const items = words.map(function (word) {
    const key = word.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, ' ')
    const forms = baseForms(key)
    for (let i = 0; i < forms.length; i++) {
      const hit = table[forms[i]]
      if (hit) {
        let ph = hit[0]
        // 短语没给音标：用每个词的音标拼起来
        if (!ph && key.indexOf(' ') > 0) {
          const parts = key.split(' ').map(function (p) { return (table[p] || [''])[0] })
          if (parts.every(Boolean)) ph = parts.join(' ')
        }
        return { word: word, phonetic: ph ? '/' + ph + '/' : '', meaning: hit[1], found: true }
      }
    }
    return { word: word, phonetic: '', meaning: '', found: false }
  })
  const missing = items.filter(function (it) { return !it.found })
  if (missing.length && process.env.TENCENT_SECRET_ID) {
    try {
      const r = await callTencent({
        service: TMT_SERVICE, host: TMT_HOST, action: 'TextTranslate', version: TMT_VERSION,
        payload: { SourceText: missing.map(function (it) { return it.word }).join('\n'), Source: 'en', Target: 'zh', ProjectId: 0 }
      })
      const lines = String(r.TargetText || '').split('\n')
      if (lines.length === missing.length) missing.forEach(function (it, i) { it.meaning = lines[i].trim() })
    } catch (e) {}
  }
  return { ok: true, items: items }
}

/**
 * 读单词 / 例句：腾讯云语音合成，英文男声 / 女声，返回 mp3 的 base64。手机收到后存本地，下次不再请求。
 * event: { text, voice: 'male' | 'female' }
 */
// 大模型音色：501008 WeJames 外语男声、501009 WeWinny 外语女声（24k，比老的 101050 / 101051 清楚；老的只支持 16k）
const TTS_VOICES = { male: 501008, female: 501009 }
/** 有道词典的美式读音（单词是真人录音）。腾讯云语音合成没开通时用它 */
function youdaoVoice(text) {
  return new Promise(function (resolve, reject) {
    const url = 'https://dict.youdao.com/dictvoice?type=2&audio=' + encodeURIComponent(text)
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 8000 }, function (res) {
      if (res.statusCode !== 200) { res.resume(); reject(new Error('有道读音 ' + res.statusCode)); return }
      const chunks = []
      res.on('data', function (c) { chunks.push(c) })
      res.on('end', function () {
        const buf = Buffer.concat(chunks)
        if (buf.length < 500) reject(new Error('有道读音是空的'))
        else resolve(buf.toString('base64'))
      })
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('有道读音超时')) })
  })
}

async function tts(event) {
  const text = String(event.text || '').trim().slice(0, 300)
  if (!text) return { ok: false, error: '没有要读的内容' }
  try {
    return await tencentVoice(event, text)
  } catch (e) {
    // 诊断：{ action: 'tts', probe: true } 只试腾讯云，把它的原话带回来
    if (event.probe) return { ok: false, error: e.message, voiceType: event.voiceType }
    try {
      return { ok: true, audio: await youdaoVoice(text), source: 'youdao' }
    } catch (e2) {
      return { ok: false, error: '没合成出声音：' + e.message + '；' + e2.message }
    }
  }
}

async function tencentVoice(event, text) {
  const voiceType = Number(event.voiceType) || TTS_VOICES[event.voice] || TTS_VOICES.male
  const r = await callTencent({
    service: 'tts', host: 'tts.tencentcloudapi.com', action: 'TextToVoice', version: '2019-08-23',
    payload: {
      Text: text,
      SessionId: String(Date.now()) + Math.floor(Math.random() * 1e6),
      VoiceType: voiceType,
      PrimaryLanguage: 2,
      Codec: 'mp3',
      SampleRate: Number(event.sampleRate) || (voiceType >= 500000 ? 24000 : 16000),
      Speed: Number(event.speed) || 0
    }
  })
  if (!r.Audio) throw new Error('腾讯云没合成出声音')
  return { ok: true, audio: r.Audio, source: 'tencent' }
}

// ---------------- 单词配图 ----------------
/**
 * 给一个单词画一张卡通图，存进云存储，返回 fileID（手机直接用 cloud:// 显示，不用再画）。
 * event: { text: 'dress', meaning: 'n. 连衣裙，女装' }
 * 只用腾讯混元生图（看得懂中文意思）。没开通 / 出错就返回 ok:false，手机上就不显示图、跳过图义和选图。
 */
function shortZh(meaning, n) {
  // 中文意思：去掉词性，取前 n 个
  return String(meaning || '').split('\n').map(function (l) { return l.replace(/^[a-z]+\.\s*/i, '') }).join('；')
    .split(/[;；，,]/).map(function (x) { return x.trim() }).filter(Boolean).slice(0, n).join('，')
}

const PIC_STYLE = '3D 卡通插画，皮克斯风格，色彩明亮，主体居中、又大又清楚，背景简洁。'
const PIC_NO_TEXT = '画面里不要出现任何文字、字母和数字。'

/** 第一行意思的词性：n / v / adj / adv / 其他 */
function firstPos(meaning) {
  const m = String(meaning || '').trim().match(/^([a-z]+)\./i)
  const p = m ? m[1].toLowerCase() : ''
  if (p === 'n') return 'n'
  if (/^(v|vt|vi)$/.test(p)) return 'v'
  if (/^(adj|a)$/.test(p)) return 'adj'
  if (p === 'adv' || p === 'ad') return 'adv'
  return ''
}

/**
 * 不用文字模型时：按词性给画图模型下具体指令。
 * 只用最常用的第一个意思（两个意思混着画最容易画歪）。
 */
function picPrompt(text, meaning) {
  const zh = shortZh(String(meaning || '').split('\n')[0], 1) || shortZh(meaning, 1) || text
  const phrase = /\s/.test(text.trim())
  const pos = phrase ? 'phrase' : firstPos(meaning)
  const how = {
    n: '只画「' + zh + '」这个东西本身：一个，放在画面正中间，占画面一大半，背景干净简单，一看就认得出。',
    v: '画一个人正在「' + zh + '」：动作做到一半的那一瞬间，动作要大、要典型，旁边的东西能说明他在干什么。',
    adj: '画一个人或东西明显「' + zh.replace(/的$/, '') + '」的样子：用最典型的生活场景把这个特点演出来，表情和细节要夸张，必要时旁边放一个不' + zh.replace(/的$/, '') + '的做对比。',
    adv: '画一个人「' + zh + '」地做一件事的场景，让这种方式一眼就看得出来。',
    phrase: '短语「' + text + '」的意思是「' + zh + '」：按整句意思画一个人正在这样做的典型场景，不要按单个英文单词的字面意思画。'
  }[pos] || ('用一个具体的日常生活场景表现「' + zh + '」：有人或东西正在这样，动作和表情要明显。')
  return PIC_STYLE + how + '（英文单词：' + text + '）' + PIC_NO_TEXT
}

/**
 * 先让混元文字模型（hunyuan-lite 免费）当「美术指导」，把词义写成一个具体画面，
 * 画图模型照着具体画面画，比让它自己猜场景准得多。
 */
// 2026-12-10 实测：混元 ChatCompletions 的模型（lite/standard/turbo/turbos/t1/pro）全部下线，要去 TokenHub 另开。
// 先空着（不白等 5 次报错），直接用按词性写的提示词；以后开了 TokenHub 再把模型填回来。
const SCENE_MODELS = []
let sceneModel = ''

async function picScene(text, meaning, example) {
  const ask = '你是英语单词卡的配图美术指导。\n单词：' + text + '\n中文意思：' + (shortZh(meaning, 4) || '（你自己判断）') +
    (example ? '\n例句：' + example : '') +
    '\n\n请写一句中文画面描述（50 字以内），交给画图 AI 画一张卡通图。要求：\n' +
    '1. 只画最常用的那个意思，只有一个场景、一个焦点；\n' +
    '2. 看图的人不看任何文字，也能马上猜出这个词的意思；\n' +
    '3. 具体写清：谁、在哪里、正在做什么、什么表情或结果；\n' +
    '4. 形容词、副词、情绪、抽象概念，用最典型的生活场景把它演出来（可以用对比）；\n' +
    '5. 短语按整体意思画，不要按单个词的字面意思画；\n' +
    '6. 画面里不能有文字、字母、数字、标志牌。\n只输出画面描述本身，不要解释。'
  // hunyuan-lite（免费）2026 年已下线；挨个试还在的模型，记住能用的那个
  const order = sceneModel ? [sceneModel] : SCENE_MODELS
  const errors = []
  let r = null
  for (const m of order) {
    try {
      r = await callTencent({ service: 'hunyuan', host: 'hunyuan.tencentcloudapi.com', action: 'ChatCompletions', version: '2023-09-01',
        payload: { Model: m, Messages: [{ Role: 'user', Content: ask }], Temperature: 0.3 } })
      sceneModel = m
      break
    } catch (e) {
      errors.push(m + '：' + String(e.message).slice(0, 60))
    }
  }
  if (!r) throw new Error(errors.join('；'))
  const c = r.Choices && r.Choices[0] && r.Choices[0].Message && r.Choices[0].Message.Content
  const scene = String(c || '').replace(/^[「“"]|[」”"]$/g, '').replace(/\s+/g, ' ').trim()
  if (scene.length < 6) throw new Error('没写出画面')
  return scene.slice(0, 120)
}

async function picPromptSmart(text, meaning, example) {
  try {
    const scene = await picScene(text, meaning, example)
    return { prompt: PIC_STYLE + '画面：' + scene + PIC_NO_TEXT, scene: scene }
  } catch (e) {
    return { prompt: picPrompt(text, meaning), scene: '', sceneError: e.message }
  }
}

function download(url, timeout) {
  return new Promise(function (resolve, reject) {
    https.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: timeout || 40000 }, function (res) {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        download(res.headers.location, timeout).then(resolve, reject)
        return
      }
      if (res.statusCode !== 200) { res.resume(); reject(new Error('下载图片 ' + res.statusCode)); return }
      const chunks = []
      res.on('data', function (c) { chunks.push(c) })
      res.on('end', function () {
        const buf = Buffer.concat(chunks)
        if (buf.length < 2000) reject(new Error('图片是空的'))
        else resolve(buf)
      })
    }).on('error', reject).on('timeout', function () { this.destroy(new Error('下载图片超时')) })
  })
}

const PIC_NEG = '文字，字母，水印，恐怖，血腥'

// 腾讯云有好几个画图接口，额度各算各的：挨个试，哪个有额度用哪个
const PIC_APIS = {
  // 混元大模型里的「文生图轻量版」
  'hunyuan-lite': async function (prompt) {
    const r = await callTencent({ service: 'hunyuan', host: 'hunyuan.tencentcloudapi.com', action: 'TextToImageLite', version: '2023-09-01',
      payload: { Prompt: prompt, NegativePrompt: PIC_NEG, Resolution: '1024:768', LogoAdd: 0, RspImgType: 'url' } })
    if (!r.ResultImage) throw new Error('没画出来')
    return r.ResultImage
  },
  // 混元生图（提交任务再查结果）
  'hunyuan-job': async function (prompt) {
    const sub = await callTencent({ service: 'hunyuan', host: 'hunyuan.tencentcloudapi.com', action: 'SubmitHunyuanImageJob', version: '2023-09-01',
      payload: { Prompt: prompt, NegativePrompt: PIC_NEG, Resolution: '1024:768', LogoAdd: 0, Revise: 0 } })
    for (let k = 0; k < 25; k++) {
      await new Promise(function (r) { setTimeout(r, 2000) })
      const q = await callTencent({ service: 'hunyuan', host: 'hunyuan.tencentcloudapi.com', action: 'QueryHunyuanImageJob', version: '2023-09-01',
        payload: { JobId: sub.JobId } })
      if (q.JobStatusCode === '5' && q.ResultImage && q.ResultImage[0]) return q.ResultImage[0]
      if (q.JobStatusCode === '4') throw new Error(q.JobErrorMsg || '画图失败')
    }
    throw new Error('画图超时')
  },
  // 智能创作（AI 绘画）的文生图轻量版
  aiart: async function (prompt) {
    const r = await callTencent({ service: 'aiart', host: 'aiart.tencentcloudapi.com', action: 'TextToImageLite', version: '2022-12-29',
      payload: { Prompt: prompt, NegativePrompt: PIC_NEG, Resolution: '1024:768', LogoAdd: 0, RspImgType: 'url' } })
    if (!r.ResultImage) throw new Error('没画出来')
    return r.ResultImage
  }
}
const PIC_ORDER = ['hunyuan-lite', 'aiart', 'hunyuan-job']
let picApi = ''   // 上次画成功的接口，同一个云函数实例里优先用它

async function tencentPicture(prompt, only) {
  const order = only ? [only] : (picApi ? [picApi].concat(PIC_ORDER.filter(function (x) { return x !== picApi })) : PIC_ORDER)
  const errors = []
  for (const name of order) {
    try {
      const url = await PIC_APIS[name](prompt)
      picApi = name
      return { buf: await download(url), api: name }
    } catch (e) {
      errors.push(name + '：' + e.message)
    }
  }
  throw new Error(errors.join('；'))
}

/** 压小：裁掉底边（腾讯图右下角的「AI生成」字样），缩成 640x480 的 JPG（1MB → 几十 KB，热点上也快） */
async function shrinkPicture(buf) {
  try {
    const Jimp = require('jimp')
    const img = await Jimp.read(buf)
    const w = img.bitmap.width
    const h = img.bitmap.height
    img.crop(0, 0, w, Math.round(h * 0.92)).cover(640, 480).quality(78)
    return await img.getBufferAsync(Jimp.MIME_JPEG)
  } catch (e) {
    return buf
  }
}

function picPath(text) {
  const t = String(text).toLowerCase()
  let h = 0
  for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0
  return 'pics/' + t.replace(/[^a-z0-9]+/g, '-').slice(0, 40) + '-' + h.toString(36) + '-' + Date.now().toString(36) + '.jpg'
}

async function picture(event) {
  const text = String(event.text || '').trim().slice(0, 60)
  if (!text) return { ok: false, error: '没有单词' }
  let buf = null
  let source = ''
  const p = await picPromptSmart(text, event.meaning, event.example)
  if (event.dry) return { ok: true, prompt: p.prompt, scene: p.scene, sceneError: p.sceneError, model: sceneModel }   // 只看提示词，不画
  try {
    const got = await tencentPicture(p.prompt, event.api)
    buf = await shrinkPicture(got.buf)
    source = got.api
  } catch (e) {
    // 免费网站（pollinations）画不懂抽象词、还经常限流，画错的图比没图更糟，所以不再用
    return { ok: false, error: '没画出图：' + e.message }
  }
  const up = await cloud.uploadFile({ cloudPath: picPath(text), fileContent: buf })
  return { ok: true, fileID: up.fileID, source: source, size: buf.length, scene: p.scene }
}

/* ---------------- 跟读：整句翻译（腾讯机器翻译）---------------- */
async function translate(event) {
  try {
    return await tmtTranslate(event)
  } catch (e) {
    const used = /free amount|used up|余额|欠费|ResourceInsufficient/i.test(String(e.message))
    if (aiKey()) {
      try { return await aiTranslate(event) } catch (e2) {
        return { ok: false, error: (used ? '腾讯翻译本月免费额度用完了；' : '腾讯翻译出错；') + 'AI 翻译也没成功：' + String(e2.message).slice(0, 80) }
      }
    }
    return { ok: false, error: used ? '腾讯翻译本月的免费额度用完了（下个月 1 号恢复）。在云函数里填好 AI_KEY 后，会自动改用 AI 翻译。' : '翻译出错：' + String(e.message).slice(0, 80) }
  }
}

/** 用 AI 翻译：一次最多 40 句，按编号一行一句 */
async function aiTranslate(event) {
  const texts = (event.texts || []).map(function (t) { return String(t || '').replace(/\s+/g, ' ').trim() }).slice(0, 400)
  const out = new Array(texts.length).fill('')
  for (let i = 0; i < texts.length; i += 40) {
    const part = texts.slice(i, i + 40)
    const r = await chat({ system: 'translate', messages: [{ role: 'user', content: part.map(function (t, k) { return (k + 1) + '. ' + t }).join('\n') }] })
    if (!r.ok) throw new Error(r.error)
    String(r.text).split('\n').forEach(function (line) {
      const m = /^\s*(\d+)[.、．:]\s*(.+)$/.exec(line)
      if (m && +m[1] >= 1 && +m[1] <= part.length) out[i + +m[1] - 1] = m[2].trim()
    })
  }
  return { ok: true, zh: out, by: 'ai' }
}

async function tmtTranslate(event) {
  const texts = (event.texts || []).map(function (t) { return String(t || '').replace(/\s+/g, ' ').trim() }).slice(0, 400)
  if (!texts.length) return { ok: true, zh: [] }
  if (!process.env.TENCENT_SECRET_ID) throw new Error('云函数还没有配置腾讯云密钥')
  const out = new Array(texts.length).fill('')
  let i = 0
  while (i < texts.length) {
    const batch = []
    let len = 0
    while (i + batch.length < texts.length && batch.length < 60 && len + texts[i + batch.length].length < 4500) {
      len += texts[i + batch.length].length + 1
      batch.push(texts[i + batch.length])
    }
    if (!batch.length) batch.push(texts[i].slice(0, 4500))
    const r = await callTencent({
      service: TMT_SERVICE, host: TMT_HOST, action: 'TextTranslate', version: TMT_VERSION,
      payload: { SourceText: batch.join('\n'), Source: 'en', Target: 'zh', ProjectId: 0 }
    })
    let lines = String(r.TargetText || '').split('\n')
    if (lines.length !== batch.length) {
      // 行数对不上就一句一句翻
      lines = []
      for (const t of batch) {
        const one = await callTencent({ service: TMT_SERVICE, host: TMT_HOST, action: 'TextTranslate', version: TMT_VERSION,
          payload: { SourceText: t, Source: 'en', Target: 'zh', ProjectId: 0 } })
        lines.push(String(one.TargetText || '').replace(/\n/g, ' '))
      }
    }
    lines.forEach(function (z, k) { out[i + k] = z.trim() })
    i += batch.length
  }
  return { ok: true, zh: out }
}

/* ---------------- 跟读：AI 讲解（腾讯云 TokenHub，兼容 OpenAI 协议）----------------
 * 环境变量：AI_KEY（必填，TokenHub 控制台创建的 API Key）
 *          AI_BASE（可选，默认 https://tokenhub.tencentmaas.com/v1）
 *          AI_MODEL（可选，默认 hy4-flash；也可以换成别家兼容 OpenAI 的地址和模型）
 */
const AI_SYSTEM = '你是耐心的英语老师，学生是中国上班族，英语大约高中水平，正在看英文视频逐句跟读。' +
  '用简体中文回答，口语化、简短，不要客套话。讲解一句话时按这个顺序：\n' +
  '1. 整句意思（一句话）\n2. 重点词和短语（3 个以内，每个给音标或读法提示、意思）\n' +
  '3. 语法或口语用法里值得注意的一点\n4. 发音提示（连读、弱读、重音，1–2 条）\n5. 仿写一句日常或职场里能用的例句（附中文）。\n' +
  '用 Markdown 小标题和列表，总共不超过 300 字。学生追问时直接回答追问。'

function postJson(url, body, headers, timeout) {
  return new Promise(function (resolve, reject) {
    const u = new URL(url)
    const data = JSON.stringify(body)
    const req = https.request({
      hostname: u.hostname, path: u.pathname + u.search, method: 'POST', timeout: timeout || 45000,
      headers: Object.assign({ 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }, headers)
    }, function (res) {
      const chunks = []
      res.on('data', function (c) { chunks.push(c) })
      res.on('end', function () {
        const text = Buffer.concat(chunks).toString('utf8')
        let j = null
        try { j = JSON.parse(text) } catch (e) {}
        if (res.statusCode >= 400) {
          const m = (j && j.error && (j.error.message || j.error.code)) || text.slice(0, 120)
          const err = new Error('AI 接口 ' + res.statusCode + '：' + m)
          err.status = res.statusCode
          reject(err)
        } else if (!j) reject(new Error('AI 接口回的不是 JSON'))
        else resolve(j)
      })
    })
    req.on('error', reject)
    req.on('timeout', function () { req.destroy(new Error('AI 接口超时')) })
    req.write(data)
    req.end()
  })
}

// 密钥优先读环境变量；没有就读同目录的 ai-secret.json（只随云函数部署，不进小程序包、不进 git）
function aiKey() {
  const k = (process.env.AI_KEY || process.env.TOKENHUB_KEY || '').trim()
  if (k) return k
  try { return String(require('./ai-secret.json').AI_KEY || '').trim() } catch (e) { return '' }
}

async function chat(event) {
  const key = aiKey()
  if (!key) return { ok: false, code: 'nokey', error: 'AI 还没开通：云函数里还没填 AI_KEY' }
  const base = (process.env.AI_BASE || 'https://tokenhub.tencentmaas.com/v1').trim().replace(/\/+$/, '')
  const want = (process.env.AI_MODEL || '').trim()
  const models = want ? [want] : ['hy4-flash', 'hy3', 'hy4']
  const msgs = (event.messages || []).slice(-12).map(function (m) {
    return { role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 2000) }
  }).filter(function (m) { return m.content })
  if (!msgs.length) return { ok: false, error: '没有问题' }
  const sys = event.system === 'translate'
    ? '把用户给的每一行英文字幕翻译成自然、口语化的简体中文字幕。逐行输出，保留行首编号，行数和原文一样，不要解释、不要多余内容。'
    : event.system === 'word'
    ? '你是英语老师，学生是中国上班族。用简体中文、口语化地讲一个英语单词在给定句子里的意思：这里的意思、常见搭配 2 个、一个简单例句（附中文）。不超过 120 字，用列表。'
    : AI_SYSTEM
  const errors = []
  for (const m of models) {
    try {
      // 混元 hy4 / hy3 默认先「思考」再回答，慢而且会把字数用光；reasoning_effort: none 直接回答（实测 1–2 秒）
      const body = { model: m, messages: [{ role: 'system', content: sys }].concat(msgs), temperature: 0.4, max_tokens: 1500, reasoning_effort: 'none' }
      let j
      try {
        j = await postJson(base + '/chat/completions', body, { Authorization: 'Bearer ' + key })
      } catch (e) {
        if (e.status !== 400) throw e
        delete body.reasoning_effort   // 别家接口不认这个参数就去掉再试
        j = await postJson(base + '/chat/completions', body, { Authorization: 'Bearer ' + key })
      }
      const c = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content
      if (!c) throw new Error('AI 没回内容')
      return { ok: true, text: String(c).trim(), model: m }
    } catch (e) {
      errors.push(m + '：' + String(e.message).slice(0, 80))
      if (e.status === 401 || e.status === 403) break
    }
  }
  return { ok: false, error: errors.join('；') }
}

exports.main = async function (event) {
  try {
    const action = event && event.action
    if (action === 'lookup') return await lookup(event)
    if (action === 'tts') return await tts(event)
    if (action === 'translate') return await translate(event)
    if (action === 'chat') return await chat(event)
    if (action === 'picture') return await picture(event)
    if (action === 'soe') {
      return await scoreSpeech(event)
    }
    if (action === 'create') {
      if (!event.fileID) return { ok: false, error: '没有视频' }
      return await createTask(event.fileID)
    }
    if (action === 'query') {
      if (!event.taskId) return { ok: false, error: '没有任务编号' }
      return await queryTask(event.taskId)
    }
    // 自检：只回答"配没配"，不吐任何密钥内容。
    // 这样用户填完环境变量可以立刻确认，不用真的传一次视频才知道。
    if (action === 'check') {
      const id = process.env.TENCENT_SECRET_ID || ''
      const key = process.env.TENCENT_SECRET_KEY || ''
      return {
        ok: true,
        configured: !!(id && key),
        hasId: !!id,
        hasKey: !!key,
        hasAiKey: !!aiKey(),
        idHead: id ? id.slice(0, 8) + '…' : '',
        idLooksRight: /^AKID/.test(id),
        // 常见的手滑：前后带了空格或换行
        idHasSpace: id !== id.trim(),
        keyHasSpace: key !== key.trim(),
        keyLength: key.length,
        region: process.env.TENCENT_REGION || 'ap-guangzhou',
        engine: process.env.ASR_ENGINE || '16k_zh_en'
      }
    }
    return { ok: false, error: '不认识的操作' }
  } catch (error) {
    return { ok: false, status: 'failed', error: error.message || '识别失败' }
  }
}
