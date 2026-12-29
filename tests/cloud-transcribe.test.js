/*
 * 云函数离线测试：把腾讯云的返回内容换成假的，验证签名格式和字幕解析。
 * 不联网、不花钱、不需要密钥。
 * 用法：node tests/cloud-transcribe.test.js
 */
const path = require('path')
const Module = require('module')

const ROOT = path.resolve(__dirname, '..')
const CF = path.join(ROOT, 'cloudfunctions/transcribe/index.js')

let queue = []
let captured = []

const mockCloud = {
  DYNAMIC_CURRENT_ENV: 'DYNAMIC_CURRENT_ENV',
  init() {},
  getTempFileURL({ fileList }) {
    return Promise.resolve({
      fileList: (fileList || []).map((id) => ({ fileID: id, status: 0, tempFileURL: 'https://example.com/v.mp4' }))
    })
  }
}

const mockHttps = {
  request(options, callback) {
    captured.push(options)
    const body = queue.shift() || '{}'
    const res = {
      on(event, handler) {
        if (event === 'data') handler(body)
        if (event === 'end') handler()
        return res
      }
    }
    process.nextTick(() => callback(res))
    const entry = captured[captured.length - 1]
    return {
      on() {},
      write(chunk) { entry.body = String(chunk) },
      end() {}
    }
  }
}

const origLoad = Module._load
Module._load = function (request) {
  if (request === 'wx-server-sdk') return mockCloud
  if (request === 'https') return mockHttps
  return origLoad.apply(this, arguments)
}

const results = []
function check(name, ok, detail) {
  results.push({ name, ok: !!ok, detail: detail || '' })
  console.log((ok ? '  PASS  ' : '  FAIL  ') + name + (detail ? '   >> ' + detail : ''))
}

function reply(payload) {
  return JSON.stringify({ Response: payload })
}

const transcribe = require(CF)

async function main() {
  console.log('========== 云函数 transcribe ==========')

  // --- 没配密钥 ---
  delete process.env.TENCENT_SECRET_ID
  delete process.env.TENCENT_SECRET_KEY
  let out = await transcribe.main({ action: 'create', fileID: 'cloud://a.mp4' })
  check('没配密钥时给出明确提示（不是静默失败）',
    out.ok === false && /密钥/.test(out.error || ''), out.error || '')

  process.env.TENCENT_SECRET_ID = 'AKIDtesttesttesttesttesttesttest'
  process.env.TENCENT_SECRET_KEY = 'secretkeytesttesttesttesttesttest'

  // --- 参数校验 ---
  out = await transcribe.main({ action: 'create' })
  check('缺少 fileID 时拒绝', out.ok === false && /视频/.test(out.error || ''), out.error || '')

  out = await transcribe.main({ action: 'query' })
  check('缺少 taskId 时拒绝', out.ok === false && /任务/.test(out.error || ''), out.error || '')

  out = await transcribe.main({ action: '乱来' })
  check('未知 action 时拒绝', out.ok === false && /不认识/.test(out.error || ''), out.error || '')

  // --- 建任务 ---
  captured = []
  queue = [reply({ RequestId: 'r1', Data: { TaskId: 1234567 } })]
  out = await transcribe.main({ action: 'create', fileID: 'cloud://a.mp4' })
  check('建任务返回 taskId', out.ok === true && out.taskId === 1234567, JSON.stringify(out))

  const head = captured[0] || {}
  const auth = head.headers && head.headers.Authorization
  check('走的是 asr 接口',
    /asr\.tencentcloudapi\.com/.test((head.headers && head.headers.Host) || ''), (head.headers && head.headers.Host) || '')
  check('签名头格式正确（TC3-HMAC-SHA256 + 日期/服务/签名）',
    typeof auth === 'string' &&
    /^TC3-HMAC-SHA256 Credential=AKIDtesttesttesttesttesttesttest\/\d{4}-\d{2}-\d{2}\/asr\/tc3_request, SignedHeaders=content-type;host, Signature=[0-9a-f]{64}$/.test(auth),
    (auth || '').slice(0, 120))
  check('带上了 X-TC-Action / Version / Timestamp',
    !!(head.headers['X-TC-Action'] && head.headers['X-TC-Version'] && head.headers['X-TC-Timestamp']),
    [head.headers['X-TC-Action'], head.headers['X-TC-Version'], head.headers['X-TC-Timestamp']].join(' / '))
  check('引擎默认 16k_zh_en（中英混说）', /16k_zh_en/.test(captured[0].body || ''),
    (captured[0].body || '').slice(0, 90))
  check('识别结果要求带时间戳（ResTextFormat=3）',
    /"ResTextFormat":\s*3/.test(captured[0].body || ''), (captured[0].body || '').slice(0, 120))

  // --- 任务进行中 ---
  queue = [reply({ RequestId: 'r2', Data: { Status: 1 } })]
  out = await transcribe.main({ action: 'query', taskId: 1234567 })
  check('识别中返回 doing', out.ok === true && out.status === 'doing', JSON.stringify(out))

  queue = [reply({ RequestId: 'r3', Data: { Status: 0 } })]
  out = await transcribe.main({ action: 'query', taskId: 1234567 })
  check('排队中返回 waiting', out.ok === true && out.status === 'waiting', JSON.stringify(out))

  // --- 识别失败 ---
  queue = [reply({ RequestId: 'r4', Data: { Status: 3, ErrorMsg: '音频格式不支持' } })]
  out = await transcribe.main({ action: 'query', taskId: 1234567 })
  check('识别失败时把原因带出来', out.ok === false && /音频格式/.test(out.error || ''), out.error || '')

  // --- 识别成功：ResultDetail（毫秒时间戳） ---
  queue = [
    reply({
      RequestId: 'r5',
      Data: {
        Status: 2,
        ResultDetail: [
          { StartMs: 0, EndMs: 2500, FinalSentence: 'Yes we can.' },
          { StartMs: 2500, EndMs: 6000, FinalSentence: 'Yes we can change.' }
        ]
      }
    }),
    reply({ RequestId: 'r6', Error: { Code: 'FailedOperation', Message: '翻译超限' } })
  ]
  out = await transcribe.main({ action: 'query', taskId: 1234567 })
  check('识别成功返回 done', out.ok === true && out.status === 'done', JSON.stringify(out).slice(0, 120))
  if (out.ok && out.sentences) {
    check('毫秒正确换算成秒',
      out.sentences[0].start === 0 && out.sentences[0].end === 2.5,
      JSON.stringify(out.sentences[0]))
    check('句子内容取出', out.sentences[1] && out.sentences[1].english === 'Yes we can change.',
      out.sentences[1] && out.sentences[1].english)
    check('每句都带 id / start / end（学习页要用）',
      out.sentences.every((s) => s.id && typeof s.start === 'number' && typeof s.end === 'number'),
      JSON.stringify(out.sentences[0]))
    check('翻译失败不影响出字幕（降级为只有英文）',
      out.translated === false && out.sentences[0].chinese === '', 'translated=' + out.translated)
  }

  // --- 识别成功：只有文本 Result（[分:秒,分:秒] 格式） ---
  queue = [
    reply({
      RequestId: 'r7',
      Data: {
        Status: 2,
        Result: '[0:0.000,0:3.500]  Hello, Rockets fans.\n[0:3.500,0:7.000]  Welcome to the game.\n'
      }
    })
  ]
  out = await transcribe.main({ action: 'query', taskId: 1234567 })
  check('无 ResultDetail 时能从文本解析出字幕',
    out.ok === true && out.sentences && out.sentences.length === 2,
    JSON.stringify((out.sentences || []).map((s) => [s.start, s.end, s.english])))
  if (out.ok && out.sentences && out.sentences.length === 2) {
    check('文本格式的时间换算正确（3.5 秒）', out.sentences[0].end === 3.5, String(out.sentences[0].end))
  }

  // --- 空结果 ---
  queue = [reply({ RequestId: 'r8', Data: { Status: 2, ResultDetail: [] } })]
  out = await transcribe.main({ action: 'query', taskId: 1234567 })
  check('没听出内容时给出人话提示', out.ok === false && /听出/.test(out.error || ''), out.error || '')

  // --- 腾讯云报错 ---
  queue = [reply({ RequestId: 'r9', Error: { Code: 'AuthFailure', Message: '签名错误' } })]
  out = await transcribe.main({ action: 'create', fileID: 'cloud://a.mp4' })
  check('腾讯云返回错误时把原文带出来', out.ok === false && /签名错误/.test(out.error || ''), out.error || '')

  // --- 返回不是 JSON ---
  queue = ['<html>502</html>']
  out = await transcribe.main({ action: 'create', fileID: 'cloud://a.mp4' })
  check('云端返回非 JSON 时不崩', out.ok === false, out.error || '')

  // --- 视频临时链接拿不到 ---
  const savedGet = mockCloud.getTempFileURL
  mockCloud.getTempFileURL = () => Promise.resolve({ fileList: [{ status: -1 }] })
  out = await transcribe.main({ action: 'create', fileID: 'cloud://bad.mp4' })
  check('视频读不到时给出提示', out.ok === false && /视频/.test(out.error || ''), out.error || '')
  mockCloud.getTempFileURL = savedGet

  const passed = results.filter((r) => r.ok).length
  console.log('\n========== 结果 ==========')
  console.log('通过 ' + passed + ' / ' + results.length)
  const failed = results.filter((r) => !r.ok)
  if (failed.length) {
    console.log('\n未通过：')
    failed.forEach((f) => console.log('  - ' + f.name + (f.detail ? '  >> ' + f.detail : '')))
    process.exit(1)
  }
  console.log('全部通过')
}

main().catch((error) => {
  console.error('测试自身出错：', error)
  process.exit(1)
})
