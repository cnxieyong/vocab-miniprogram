/**
 * 把一段录音交给云函数 transcribe 的 soe 操作打分。
 * 录音直接塞进参数里（base64）。2026-11-25 实测：背诵整段 28 秒、base64 后 151KB，
 * 直接传 8 秒出分；先传云存储再让云函数去取，在手机热点下时快时卡。
 * 所以只有特别大的录音（base64 超过 1.5MB）才走云存储，云函数取完就删。
 *
 * score({ filePath, refText, mode: 'sentence'|'paragraph' })
 *   → Promise<{ score, accuracy, fluency, completion, words }>
 */
const INLINE_LIMIT = 1536 * 1024 // base64 后的字符数
const TIMEOUT_MS = 30000

function withTimeout(promise, ms, message) {
  return new Promise(function (resolve, reject) {
    const timer = setTimeout(function () { reject(new Error(message)) }, ms)
    promise.then(function (v) { clearTimeout(timer); resolve(v) }, function (e) { clearTimeout(timer); reject(e) })
  })
}

function readBase64(filePath) {
  return wx.getFileSystemManager().readFileSync(filePath, 'base64')
}

function upload(filePath) {
  return new Promise(function (resolve, reject) {
    wx.cloud.uploadFile({
      cloudPath: 'soe-tmp/' + Date.now() + '-' + Math.floor(Math.random() * 1e6) + '.mp3',
      filePath: filePath,
      success: function (res) { resolve(res.fileID) },
      fail: function (err) { reject(new Error((err && err.errMsg) || '录音没传上去')) }
    })
  })
}

function call(data) {
  return new Promise(function (resolve, reject) {
    wx.cloud.callFunction({
      name: 'transcribe',
      data: data,
      success: function (res) {
        const r = res && res.result
        if (r && r.ok) resolve(r)
        else reject(new Error((r && r.error) || '打分失败'))
      },
      fail: function (err) { reject(new Error((err && err.errMsg) || '云函数没调通')) }
    })
  })
}

function score(opts) {
  if (!wx.cloud || !wx.cloud.callFunction) return Promise.reject(new Error('云开发没初始化'))
  const base = { action: 'soe', refText: opts.refText, mode: opts.mode || 'sentence' }
  let b64 = ''
  try {
    b64 = readBase64(opts.filePath)
  } catch (e) {
    return Promise.reject(new Error('录音文件读不出来'))
  }
  const job = b64.length <= INLINE_LIMIT
    ? call(Object.assign({ audio: b64 }, base))
    : upload(opts.filePath).then(function (fileID) { return call(Object.assign({ fileID: fileID }, base)) })
  return withTimeout(job, TIMEOUT_MS, '打分超时了，网络可能不太好')
}

module.exports = { score: score }
