/**
 * 模拟器里把背单词走一遍：建词书 → 批量粘贴加词 → 云端自动补音标和意思 → 读音（云端合成）
 * → 学新词（学习、读词、英义、选英、字母、拼写）→ 复习 → 单词本。
 *
 * 用法：
 *   1) cli.bat auto --project <项目> --auto-port 9420
 *   2) NODE_PATH=<装了 miniprogram-automator 的 node_modules> node tools/e2e-vocab.js
 * 会清空模拟器里的背单词数据。截图放在系统临时目录 wq-shots（放项目里会触发重新编译）。
 */
const path = require('path')
const os = require('os')
const fs = require('fs')
const automator = require('miniprogram-automator')

const SHOTS = path.join(os.tmpdir(), 'wq-shots')
try { fs.mkdirSync(SHOTS, { recursive: true }) } catch (e) {}

let pass = 0
let fail = 0
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS  ' + name) } else { fail++; console.log('  FAIL  ' + name + (detail === undefined ? '' : '   >> ' + JSON.stringify(detail))) }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function shot(mp, name) {
  try { await mp.screenshot({ path: path.join(SHOTS, name + '.png') }) } catch (e) {}
}

/** 页面上调方法（automator 的 callMethod 在这版工具里坏了，用 evaluate） */
async function call(mp, method, arg) {
  return mp.evaluate(function (m, a) {
    const ps = getCurrentPages()
    const pg = ps[ps.length - 1]
    pg[m](a)
    return true
  }, method, arg === undefined ? {} : arg)
}

async function data(mp) {
  return mp.evaluate(function () {
    const ps = getCurrentPages()
    return ps[ps.length - 1].data
  })
}

async function waitPage(mp, route, ms) {
  const end = Date.now() + (ms || 10000)
  while (Date.now() < end) {
    const r = await mp.evaluate(function () { const ps = getCurrentPages(); return ps.length ? ps[ps.length - 1].route : '' })
    if (r === route) return true
    await sleep(300)
  }
  throw new Error((ms || 10000) / 1000 + ' 秒没进到 ' + route)
}

async function waitFor(mp, fn, ms) {
  const end = Date.now() + (ms || 15000)
  let d = null
  while (Date.now() < end) {
    d = await data(mp)
    if (fn(d)) return d
    await sleep(400)
  }
  return d
}

const ev = (ds) => ({ currentTarget: { dataset: ds }, detail: {} })

async function main() {
  const mp = await automator.connect({ wsEndpoint: 'ws://127.0.0.1:9420' })
  await mp.evaluate(function () { wx.clearStorageSync(); return true })

  // ---------------- 首页：空的 ----------------
  await mp.reLaunch('/pages/home/home')
  await waitPage(mp, 'pages/home/home')
  await sleep(500)
  let d = await data(mp)
  check('首页一开始没有词书', !d.hasBooks && d.p.total === 0)
  await shot(mp, 'v01-首页-空')

  // ---------------- 建词书 + 批量加词 ----------------
  const bookId = await mp.evaluate(function () {
    const st = { v: 1, books: [{ id: 'e2e', name: '测试词书', keys: [] }], cur: 'e2e', plan: { daily: 5 }, words: {}, days: {} }
    wx.setStorageSync('vb_v1', st)
    return 'e2e'
  })
  await mp.navigateTo('/pages/book/book?id=' + bookId)
  await waitPage(mp, 'pages/book/book')
  await sleep(500)
  const paste = ['abandon', 'absorb 吸收', 'give up：放弃', 'look forward to - 期待', 'dress', 'accuse', 'brilliant'].join('\n')
  await mp.evaluate(function (text) {
    const ps = getCurrentPages()
    const pg = ps[ps.length - 1]
    pg.setData({ adding: true, addTab: 'many' })
    pg.onMany({ detail: { value: text } })
    return true
  }, paste)
  d = await data(mp)
  check('粘贴认出 7 个词', d.manyCount === 7, d.manyCount)
  await shot(mp, 'v02-批量粘贴')
  await call(mp, 'saveMany')
  d = await waitFor(mp, (x) => x.count === 7 && !x.looking, 40000)
  check('加进词书 7 个', d.count === 7, d.count)
  const ab = d.words.filter((w) => w.key === 'abandon')[0]
  check('云端自动补上音标和意思', ab && /\//.test(ab.phonetic) && /放弃/.test(ab.meaning), ab)
  const ab2 = d.words.filter((w) => w.key === 'absorb')[0]
  check('自己写的意思不被覆盖', ab2 && ab2.meaning === '吸收', ab2)
  check('没有查不到的词', d.missing === 0, d.lookError || d.missing)
  await shot(mp, 'v03-词书')

  // ---------------- 云端读音 ----------------
  const tts = await mp.evaluate(function () {
    return new Promise(function (resolve) {
      wx.cloud.callFunction({ name: 'transcribe', data: { action: 'tts', text: 'abandon', voice: 'male' } })
        .then(function (r) { resolve({ ok: r.result.ok, len: (r.result.audio || '').length, error: r.result.error }) })
        .catch(function (e) { resolve({ ok: false, error: e.errMsg || String(e) }) })
    })
  })
  check('云端能合成单词读音', tts.ok && tts.len > 1000, tts)

  // ---------------- 首页 ----------------
  await mp.reLaunch('/pages/home/home')
  await waitPage(mp, 'pages/home/home')
  await sleep(400)
  d = await data(mp)
  check('首页：每天 5 个，需新学 5', d.p.needNew === 5 && d.p.total === 7 && d.p.daysLeft === 2, d.p)
  await shot(mp, 'v04-首页')

  // ---------------- 学新词 ----------------
  await mp.navigateTo('/pages/learn/learn?mode=new')
  await waitPage(mp, 'pages/learn/learn')
  await sleep(600)
  d = await data(mp)
  check('第一个词：学习', d.step === 'study' && d.w.text === 'abandon' && d.counter === '1/5', { step: d.step, w: d.w && d.w.text, c: d.counter })
  check('步骤：学习 读词 图义 选图 英义 选英 字母 拼写', d.steps.map((s) => s.name).join(' ') === '学习 读词 图义 选图 英义 选英 字母 拼写', d.steps.map((s) => s.name).join(' '))
  check('单词按音节拆成块（a|ban|don）', d.w.sylls && d.w.sylls.map((c) => c.text).join('|') === 'a|ban|don', d.w.sylls)
  check('音标换成常见写法', d.w.phonetic && d.w.phonetic.indexOf('ә') < 0, d.w.phonetic)
  await shot(mp, 'v05-学习')

  let words = 0
  let wrongOnce = false
  let picsSeen = 0
  let picGridShot = false
  for (let guard = 0; guard < 80; guard++) {
    d = await data(mp)
    if (d.result) break
    if (d.step === 'study') {
      if (d.w && d.w.text === 'dress') {
        check('单音节词 dress 不拆方块', d.w.sylls && d.w.sylls.length === 1, d.w.sylls)
        await shot(mp, 'v05b-单音节dress')
      }
      await call(mp, 'nextStep')
    } else if (d.step === 'read') {
      if (words === 0) await shot(mp, 'v06-读词')
      await call(mp, 'nextStep')
    } else if (d.step === 'picm') {
      // 等图画好（最多 60 秒），截个图
      for (let k = 0; k < 60 && !(await data(mp)).w.pic && (await data(mp)).w.picState !== 'none'; k++) await sleep(1000)
      const cur = await data(mp)
      if (words === 0) check('图义：第一个词画出了图', !!cur.w.pic, cur.w.picState)
      if (cur.w.pic) picsSeen++
      if (words === 0) { await sleep(1000); await shot(mp, 'v06b-图义') }
      await call(mp, 'pick', ev({ i: cur.opts.findIndex((o) => o.right) }))
      await sleep(150)
      await call(mp, 'afterPick')
    } else if (d.step === 'pics') {
      check('选图：4 张图', d.picOpts.length === 4 && d.picOpts.filter((o) => o.right).length === 1, d.picOpts.length)
      if (!picGridShot) { await shot(mp, 'v06c-选图'); }
      await call(mp, 'pickPic', ev({ i: d.picOpts.findIndex((o) => o.right) }))
      await sleep(800)
      if (!picGridShot) { await shot(mp, 'v06d-选图-选对'); picGridShot = true }
      await call(mp, 'afterPickPic')
    } else if (d.step === 'meaning' || d.step === 'pick') {
      if (words === 0) await shot(mp, d.step === 'meaning' ? 'v07-英义' : 'v08-选英')
      // 第二个词的英义故意答错一次，看会不会进生词本
      let i = d.opts.findIndex((o) => o.right)
      if (words === 1 && d.step === 'meaning' && !wrongOnce && d.opts.length > 1) { i = d.opts.findIndex((o) => !o.right); wrongOnce = true }
      await call(mp, 'pick', ev({ i: i }))
      await sleep(150)
      if (words === 0 && d.step === 'meaning') await shot(mp, 'v07b-英义-答对')
      await call(mp, 'afterPick')
    } else if (d.step === 'letters') {
      if (words === 0) await shot(mp, 'v09-字母')
      const answer = d.w.text.toLowerCase().replace(/[^a-z]/g, '').split('')
      const used = {}
      for (const c of answer) {
        const cur = await data(mp)
        const t = cur.tiles.filter((x) => !x.used && x.c === c && !used[x.id])[0]
        used[t.id] = true
        await call(mp, 'tapTile', ev({ id: t.id }))
      }
      await sleep(150)
      const after = await data(mp)
      if (words === 0) {
        check('字母拼对了', after.lettersDone && after.lettersRight)
        await shot(mp, 'v09b-字母-拼对')
      }
      await call(mp, 'nextStep')
    } else if (d.step === 'spell') {
      if (words === 0) await shot(mp, 'v10-拼写')
      await mp.evaluate(function (w) { const ps = getCurrentPages(); ps[ps.length - 1].setData({ input: w.toUpperCase() }); return true }, d.w.text)
      await call(mp, 'submitSpell')
      await sleep(150)
      const after = await data(mp)
      if (words === 0) {
        check('拼写对了（大小写不管）', after.spellDone && after.spellRight)
        await shot(mp, 'v10b-拼写-拼对')
      }
      await call(mp, 'submitSpell')
      words++
    }
    await sleep(200)
  }
  d = await data(mp)
  check('5 个新词学完', d.result && d.result.done === 5 && d.result.right === 4, d.result)
  check('答错的词出现在结果里', d.result && d.result.wrong.length === 1, d.result && d.result.wrong)
  await shot(mp, 'v11-学完')

  const st = await mp.evaluate(function () { return wx.getStorageSync('vb_v1') })
  const learned = Object.keys(st.words).filter((k) => st.words[k].status === 'learning')
  check('存进了 5 个学习中的词', learned.length === 5, learned)
  check('答错的词进了生词本', Object.keys(st.words).filter((k) => st.words[k].hard).length === 1)

  // ---------------- 熟词 ----------------
  await mp.redirectTo('/pages/learn/learn?mode=new')
  await waitPage(mp, 'pages/learn/learn')
  await sleep(500)
  d = await data(mp)
  if (d.result && d.result.empty) {
    // 今天 5 个学完了：再学一组
    await mp.evaluate(function () { const s = wx.getStorageSync('vb_v1'); const t = new Date(); const k = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); s.days[k].extra = 5; wx.setStorageSync('vb_v1', s); return true })
    await mp.redirectTo('/pages/learn/learn?mode=new')
    await waitPage(mp, 'pages/learn/learn')
    await sleep(500)
    d = await data(mp)
  }
  const knownWord = d.w && d.w.text
  await call(mp, 'markKnown')
  await sleep(300)
  const st2 = await mp.evaluate(function () { return wx.getStorageSync('vb_v1') })
  check('点「熟」：标成熟词，跳到下一个', st2.words[knownWord.toLowerCase()].status === 'known', knownWord)

  // ---------------- 复习 ----------------
  await mp.evaluate(function () {
    const s = wx.getStorageSync('vb_v1')
    Object.keys(s.words).forEach(function (k) { if (s.words[k].status === 'learning') s.words[k].due = '2000-01-01' })
    wx.setStorageSync('vb_v1', s)
    return true
  })
  await mp.reLaunch('/pages/home/home')
  await waitPage(mp, 'pages/home/home')
  await sleep(400)
  d = await data(mp)
  check('首页：需复习 5', d.p.needReview === 5, d.p)
  await mp.navigateTo('/pages/learn/learn?mode=review')
  await waitPage(mp, 'pages/learn/learn')
  await sleep(500)
  d = await data(mp)
  check('复习的步骤：英义 选英 拼写', d.steps.map((s) => s.name).join(' ') === '英义 选英 拼写')
  for (let guard = 0; guard < 40; guard++) {
    d = await data(mp)
    if (d.result) break
    if (d.step === 'meaning' || d.step === 'pick') {
      await call(mp, 'pick', ev({ i: d.opts.findIndex((o) => o.right) }))
      await call(mp, 'afterPick')
    } else if (d.step === 'spell') {
      await mp.evaluate(function (w) { const ps = getCurrentPages(); ps[ps.length - 1].setData({ input: w }); return true }, d.w.text)
      await call(mp, 'submitSpell')
      await call(mp, 'submitSpell')
    }
    await sleep(200)
  }
  d = await data(mp)
  check('5 个复习完，全对', d.result && d.result.done === 5 && d.result.right === 5, d.result)
  await shot(mp, 'v12-复习完')
  const st3 = await mp.evaluate(function () { return wx.getStorageSync('vb_v1') })
  check('复习全对：都升了一档', Object.keys(st3.words).filter((k) => st3.words[k].status === 'learning').every((k) => st3.words[k].stage === 1))

  // ---------------- 单词本 ----------------
  await mp.navigateTo('/pages/list/list?type=hard')
  await waitPage(mp, 'pages/list/list')
  await sleep(400)
  d = await data(mp)
  check('生词本里有答错的那个词', d.words.length === 1, d.words.map((w) => w.text))
  await shot(mp, 'v13-生词本')

  await mp.reLaunch('/pages/me/me')
  await waitPage(mp, 'pages/me/me')
  await sleep(400)
  d = await data(mp)
  check('我的：7 个词、已学 5', d.sum.words === 7 && d.sum.learned === 5, d.sum)
  await shot(mp, 'v14-我的')

  await mp.reLaunch('/pages/home/home')
  await waitPage(mp, 'pages/home/home')
  await sleep(400)
  await shot(mp, 'v15-首页-学完以后')

  console.log(pass + ' passed, ' + fail + ' failed · 截图在 ' + SHOTS)
  mp.disconnect()
  process.exit(fail ? 1 : 0)
}

main().catch(function (e) {
  console.log('出错： ' + (e && e.message))
  process.exit(1)
})
