/**
 * 用一对腾讯云密钥去调 SCF 接口，验证密钥是否有效、能否看到云函数。
 *
 * ⚠️ 实测结论（2026-09-26）：**这条路的「写入」对本项目用不了**。
 *   微信云开发的环境（cloud1-xxx）挂在**微信账号**下；除非在控制台做过
 *   「关联腾讯云账号」，否则腾讯云接口看不到它 ——
 *   `ListNamespaces` 在 ap-shanghai/ap-guangzhou/ap-beijing 都只返回 default 且 0 个函数。
 *   所以环境变量**只能在微信开发者工具的云开发控制台里填**。
 *
 * 但「验证密钥」这个用途是好用的：
 *   拿它跑一次就知道这对 SecretId/SecretKey 能不能用、是不是同一对
 *   （报 AuthFailure/签名错误 = 配错或不是一对；报 ResourceNotFound = 至少通过了鉴权）。
 *
 * 密钥只从环境变量读，绝不落到磁盘上。
 * 用法：
 *   $env:TC_ID="..."; $env:TC_KEY="..."
 *   node tools/set-cloud-env.js namespaces   # 列出各地区的命名空间（验证密钥 + 看有没有云函数）
 *   node tools/set-cloud-env.js list         # 尝试列函数
 */
const crypto = require('crypto')
const https = require('https')

const SECRET_ID = process.env.TC_ID || ''
const SECRET_KEY = process.env.TC_KEY || ''
const ENV_ID = process.env.TC_ENV || ''
const REGION = process.env.TC_REGION || 'ap-shanghai'
const FUNCTION_NAME = 'transcribe'

if (!SECRET_ID || !SECRET_KEY) {
  console.error('缺 TC_ID / TC_KEY 环境变量')
  process.exit(1)
}

function hmac(key, text) {
  return crypto.createHmac('sha256', key).update(text, 'utf8').digest()
}

function sha256Hex(text) {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex')
}

function signRequest({ service, host, action, version, payload, region }) {
  const body = JSON.stringify(payload)
  const timestamp = Math.floor(Date.now() / 1000)
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10)
  const contentType = 'application/json; charset=utf-8'

  const canonicalHeaders = 'content-type:' + contentType + '\n' +
    'host:' + host + '\n' + 'x-tc-action:' + action.toLowerCase() + '\n'
  const signedHeaders = 'content-type;host;x-tc-action'
  const canonicalRequest = ['POST', '/', '', canonicalHeaders, signedHeaders, sha256Hex(body)].join('\n')
  const scope = date + '/' + service + '/tc3_request'
  const stringToSign = ['TC3-HMAC-SHA256', timestamp, scope, sha256Hex(canonicalRequest)].join('\n')

  const secretDate = hmac('TC3' + SECRET_KEY, date)
  const secretService = hmac(secretDate, service)
  const secretSigning = hmac(secretService, 'tc3_request')
  const signature = crypto.createHmac('sha256', secretSigning).update(stringToSign, 'utf8').digest('hex')

  return {
    body: body,
    headers: {
      Authorization: 'TC3-HMAC-SHA256 Credential=' + SECRET_ID + '/' + scope +
        ', SignedHeaders=' + signedHeaders + ', Signature=' + signature,
      'Content-Type': contentType,
      Host: host,
      'X-TC-Action': action,
      'X-TC-Timestamp': String(timestamp),
      'X-TC-Version': version,
      'X-TC-Region': region
    }
  }
}

function callTencent({ service, host, action, version, payload, region }) {
  const signed = signRequest({ service, host, action, version, payload, region })
  return new Promise(function (resolve) {
    const req = https.request({ host: host, method: 'POST', path: '/', headers: signed.headers },
      function (res) {
        let text = ''
        res.on('data', (chunk) => { text += chunk })
        res.on('end', function () {
          try { resolve(JSON.parse(text)) } catch (error) { resolve({ raw: text }) }
        })
      })
    req.on('error', (error) => resolve({ error: error.message }))
    req.write(signed.body)
    req.end()
  })
}

async function call(action, payload) {
  return callTencent({
    service: 'scf', host: 'scf.tencentcloudapi.com',
    action: action, version: '2018-04-16', payload: payload, region: REGION
  })
}

function brief(res) {
  const r = (res && res.Response) || {}
  if (r.Error) return 'ERROR ' + r.Error.Code + ': ' + r.Error.Message
  return 'OK (RequestId ' + (r.RequestId || '?') + ')'
}

async function listNamespaces(region) {
  const res = await callTencent({
    service: 'scf', host: 'scf.tencentcloudapi.com',
    action: 'ListNamespaces', version: '2018-04-16', payload: {}, region: region
  })
  const r = (res && res.Response) || {}
  if (r.Error) return { region: region, error: r.Error.Code + ': ' + r.Error.Message }
  return { region: region, names: (r.Namespaces || []).map((n) => n.Name + '(' + (n.FunctionsCount || 0) + '个函数)') }
}

async function main() {
  const mode = process.argv[2] || 'list'
  console.log('环境 ' + ENV_ID + '，地区 ' + REGION)

  // 探一次腾讯云 ASR：密钥对了不代表服务开通了。
  // 用一个假 TaskId 去查，看返回的错误码判断服务状态。
  if (mode === 'asr') {
    const res = await callTencent({
      service: 'asr', host: 'asr.tencentcloudapi.com',
      action: 'DescribeTaskStatus', version: '2019-06-14',
      payload: { TaskId: 1 }, region: REGION
    })
    const r = (res && res.Response) || {}
    if (r.Error) {
      const code = r.Error.Code || ''
      const msg = r.Error.Message || ''
      console.log('ASR 接口返回错误：' + code + ' — ' + msg)
      if (/AuthFailure|Unauthorized/i.test(code)) {
        console.log('=> 密钥没有 ASR 权限，或子账号未授权')
      } else if (/未开通|NotOpen|not.*open/i.test(msg + code)) {
        console.log('=> 录音文件识别服务还没开通')
      } else if (/InvalidParameter|ResourceNotFound|NotFound/i.test(code)) {
        console.log('=> 服务可用、鉴权通过（只是这个 TaskId 不存在，属正常）')
      } else {
        console.log('=> 需要人工判断')
      }
    } else {
      console.log('ASR 接口正常返回：' + JSON.stringify(r).slice(0, 200))
    }
    process.exit(0)
  }

  if (mode === 'namespaces') {
    for (const region of ['ap-shanghai', 'ap-guangzhou', 'ap-beijing']) {
      const info = await listNamespaces(region)
      if (info.error) console.log('  ' + info.region + ' → ' + info.error)
      else console.log('  ' + info.region + ' → ' + (info.names.join('，') || '(没有命名空间)'))
    }
    process.exit(0)
  }

  // 不同 CloudBase 版本，SCF 里的命名空间写法不一样，几种都试一遍
  const namespaces = [ENV_ID, ENV_ID.replace(/-/g, ''), ENV_ID + '-default', '']
  let found = null
  for (const ns of namespaces) {
    const payload = { Limit: 100 }
    if (ns) payload.Namespace = ns
    const res = await call('ListFunctions', payload)
    const r = (res && res.Response) || {}
    if (r.Error) {
      console.log('  命名空间 "' + (ns || '(默认)') + '" → ' + brief(res))
      continue
    }
    const names = (r.Functions || []).map((f) => f.FunctionName)
    console.log('  命名空间 "' + (ns || '(默认)') + '" → 找到 ' + names.length + ' 个函数：' + names.join(', '))
    if (names.indexOf(FUNCTION_NAME) >= 0) {
      found = { namespace: ns, names: names }
      break
    }
  }

  if (!found) {
    console.log('\n没找到 ' + FUNCTION_NAME + '。把上面的输出发我。')
    process.exit(1)
  }
  console.log('\n定位到：命名空间 "' + (found.namespace || '(默认)') + '"')

  if (mode === 'list') {
    console.log('（只列不改。要写入请跑 set）')
    process.exit(0)
  }

  const payload = {
    FunctionName: FUNCTION_NAME,
    Environment: {
      Variables: [
        { Key: 'TENCENT_SECRET_ID', Value: process.env.TC_NEW_ID || '' },
        { Key: 'TENCENT_SECRET_KEY', Value: process.env.TC_NEW_KEY || '' }
      ]
    }
  }
  if (found.namespace) payload.Namespace = found.namespace

  const res = await call('UpdateFunctionConfiguration', payload)
  const r = (res && res.Response) || {}
  console.log('\n写入结果：' + brief(res))
  if (r.Error) {
    console.log(JSON.stringify(r.Error, null, 2))
    process.exit(1)
  }
  const vars = ((r.Environment || {}).Variables || []).map(function (v) {
    return v.Key + ' = ' + (v.Value ? '已设置(' + v.Value.length + ' 字符)' : '(空)')
  })
  console.log('现在函数上的变量：' + (vars.join('，') || '(无)'))
  process.exit(0)
}

main()
