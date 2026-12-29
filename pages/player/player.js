/**
 * 播放页：按 SRT 时间逐句播放视频。
 *
 * 播放一句 = seek 到 t0 前一点 → play → 在 timeupdate 里看到快到 stopAt 时，用定时器卡准时间 pause。
 * timeupdate 大约 250ms 一次，seek 刚发出去时报的可能还是旧时间，所以离目标太远的时间先不理。
 *
 * 工具栏：滚动跟随、AB 复读、视频蒙版、延迟揭晓、跳过空白、编辑导出、重点词汇、字幕显示（设置里可选放哪些）
 * 底部模式：盲听、显示、跟读（录音 + 回放 + 打分）、讲解（AI 对话）、笔记、听写
 */
const store = require('../../utils/fr-store.js')
const srt = require('../../utils/srt.js')
const cloud = require('../../utils/cloud.js')
const voice = require('../../utils/voice.js')
const soe = require('../../utils/soe-client.js')

// 每句提前这么多秒开始放：字幕时间常常卡在第一个词的发音上，解码器刚起步那一下会吃掉开头
const LEAD = 0.25
const FLOW_GAP = 3   // 两句之间空白不超过 3 秒就一路放过去，不跳

const SPEEDS = [0.5, 0.8, 1, 1.25, 1.5]   // video 组件支持的倍速
const TOOL_NAME = {
  follow: '滚动跟随', ab: 'AB 复读', mask: '视频蒙版', delay: '延迟揭晓',
  skip: '跳过空白', edit: '编辑导出', vocab: '重点词汇', disp: '字幕显示'
}
const MODES = [
  { k: 'blind', t: '盲听', i: 'blind' }, { k: 'disp', t: '显示', i: 'eye' }, { k: 'fol', t: '跟读', i: 'mic' },
  { k: 'exp', t: '讲解', i: 'exp' }, { k: 'note', t: '笔记', i: 'note' }, { k: 'dict', t: '听写', i: 'dict' }
]

/** 单词 → 查词用的写法：小写、去重音、去标点（résumé. → resume） */
const norm = store.W.fold
/** 音标去掉两头的斜杠 */
function bare(ph) { return String(ph || '').replace(/^\/+|\/+$/g, '') }
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
}
/** 笔记的简单格式：**加粗**、# 标题、- 列表 → rich-text 用的 HTML */
function md(t) {
  return esc(t).split('\n').map(s =>
    /^#{1,6} /.test(s) ? '<b style="font-size:17px">' + s.replace(/^#+ /, '') + '</b>'
      : /^\s*[-*] /.test(s) ? '• ' + s.replace(/^\s*[-*] /, '') : s
  ).join('<br/>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
}

Page({
  data: {
    status: getApp().globalData.status,
    title: '', src: '',
    lines: [], cur: 0, kIdx: -1,
    playing: false, blind: false, peek: {}, hold: {}, muted: false,
    word: null,
    exp: { log: [], q: '', busy: false, err: '' }, trBusy: false,
    spd: 1, spdTxt: '1.0×',
    set: store.settings(),
    tools: [], ton: {}, modes: MODES, qaAll: [],
    into: '', seekMax: 1, seekV: 0, tNow: '00:00', tAll: '00:00',
    sheet: '', sub: '',
    // AB 复读
    ab: { on: false, a: -1, b: -1 }, abLoop: true, abTxt: '',
    // 跟读
    mode: '', fHint: '', rec: false, mine: {}, sc: null, scoring: false,
    // 笔记
    note: { q: '', t: '', view: false, html: '' }, noted: {},
    // 听写
    dict: { items: [], ans: '', first: false },
    // 编辑导出
    ed: { v: 'bi', q: '', list: [], edit: -1, en: '', zh: '', noZh: false },
    // 重点词汇
    kwm: {}, vlist: []
  },

  onLoad(q) {
    this.id = q.id
    const meta = store.lesson(this.id)
    if (!meta) {
      wx.showToast({ title: '找不到这份材料', icon: 'none' })
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    store.touch(this.id)
    const raw = store.lines(this.id)
    this.L = raw
    this.dur = meta.dur || (raw.length ? raw[raw.length - 1].t1 + 1 : 1)
    this.pid = 0
    this.tg = null      // 正在播的那一句
    this.rep = 0
    this.mineFiles = {} // 跟读录音：句号 → 临时文件
    this.scores = {}    // 跟读打分：句号 → 点评
    this.chats = {}     // AI 讲解：句号 → 对话
    const cur = Math.min(store.pos(this.id), Math.max(0, raw.length - 1))
    const set = store.settings()
    this.setData({
      set,
      title: meta.title,
      src: meta.src,
      lines: raw.map((l, i) => this.lineView(l, i)),
      seekMax: Math.ceil(this.dur * 10),
      tAll: srt.mmss(this.dur)
    })
    this.refreshTools()
    this.refreshNotes()
    this.refreshKw()
    this.ctx = wx.createVideoContext('v', this)
    this.setCur(cur)
    this.initRecorder()
    // 字幕只有英文：自动翻一次中文（用云函数里已经在用的腾讯翻译）
    const tried = store.get('trt', {})
    if (!tried[this.id] && this.L.length && !this.L.some(l => l.zh)) {
      tried[this.id] = 1
      store.set('trt', tried)
      this.trAll(null, true)
    }
    // 视频文件被清掉了（比如清理过微信存储）：一进来就说，不要等点播放才没反应
    try { wx.getFileSystemManager().accessSync(meta.src) } catch (e) {
      this.missing = true
      wx.showModal({ title: '视频文件找不到了', content: '可能清理过微信存储。字幕和进度还在，回首页长按删掉这份，再重新导入同一个视频就行。', showCancel: false })
    }
  },

  lineView(l, i) {
    const ws = l.en.split(/\s+/).filter(Boolean)
    return { meta: (i + 1) + ' - ' + srt.mmss(l.t0), en: l.en, ws, ks: ws.map(norm), zh: l.zh }
  },

  onShow() { wx.setKeepScreenOn({ keepScreenOn: true }) },
  onHide() { this.stopAll(); this.stopRec() },
  onUnload() {
    this.dead = true
    this.stopAll(); this.stopRec()
    if (this.au) { try { this.au.destroy() } catch (e) {} }
    voice.stop()
    wx.setKeepScreenOn({ keepScreenOn: false })
  },

  noop() {},
  back() { wx.navigateBack() },

  /* ---------- 当前句 ---------- */
  setCur(i, scroll = true) {
    const n = this.L.length
    if (!n) return
    const cur = Math.max(0, Math.min(n - 1, i))
    store.savePos(this.id, cur)
    const d = { cur, kIdx: -1, seekV: Math.round(this.L[cur].t0 * 10), tNow: srt.mmss(this.L[cur].t0) }
    if (this.scores) d.sc = this.scores[cur] || null
    // scroll-into-view 会把目标放到顶上，所以对准上一句，让当前句落在第二行
    if (scroll && this.data.set.follow) d.into = 'ln' + Math.max(0, cur - 1)
    this.setData(d)
  },

  /* ---------- 播放核心 ---------- */
  playOne(i, end) {
    const l = this.L[i]
    if (!l) return
    if (this.missing) { wx.showToast({ title: '视频文件找不到了，请重新导入', icon: 'none' }); return }
    clearTimeout(this.tm)
    if (this.au) this.au.stop()
    const nx = this.L[i + 1]
    // 接着上一句一路往下放（视频没停）：下一句就在前面不远，就不跳、不暂停，直接接上。
    // 手机上每次 seek 都要重新从关键帧解码，这就是「每句卡一下」的原因。
    const vt = this.vt
    const flow = this.flowing && vt != null && l.t0 - vt >= -0.3 && l.t0 - vt <= FLOW_GAP
    const g = {
      my: ++this.pid, i,
      t0: l.t0, t1: l.t1, from: flow ? Math.min(vt, l.t0) : Math.max(0, l.t0 - LEAD),
      stopAt: this.data.set.skip || !nx ? l.t1 : nx.t0,
      at: Date.now(), ok: Date.now(), kicks: 0, timer: null, flow
    }
    this.tg = g
    this.tgEnd = end
    if (!flow) {
      this.ctx.seek(g.from)
      this.ctx.play()
    }
    // 只在不是 1 倍速时设语速：每句都设一遍，有的安卓手机开头会「咔」一下
    if (this.data.spd !== 1) this.ctx.playbackRate(this.data.spd)
    const d = {}
    if (!this.data.playing) d.playing = true
    if (this.data.set.delay) d['hold.' + i] = true   // 延迟揭晓：先模糊
    if (Object.keys(d).length) this.setData(d)
    this.watch()
  },

  /* 看门狗：上一句的 pause 有时比这一句的 play 晚生效，视频就停住了。
     1.2 秒没收到有效进度就重新 seek + play，连续 4 次不行再放弃。 */
  watch() {
    if (this.dog) return
    this.dog = setInterval(() => {
      const g = this.tg
      if (!g) { clearInterval(this.dog); this.dog = null; return }
      if (Date.now() - g.ok < 1200) return
      g.ok = Date.now()
      if (++g.kicks > 4) {
        this.stopAll()
        wx.showToast({ title: '视频卡住了，再点一次播放', icon: 'none' })
        return
      }
      // 第一次重试回到句首前一点；再卡就跳过卡住的地方往后一点
      let to = g.from
      if (g.kicks > 1 && g.raw != null && g.raw >= g.from - 3 && g.raw < g.stopAt) to = Math.max(g.from, g.raw + 0.4)
      this.ctx.seek(to)
      this.ctx.play()
    }, 400)
  },

  onTime(e) {
    const t = e.detail.currentTime
    this.vt = t
    const g = this.tg
    if (!g) return
    // 时间往前走了 0.1 秒以上才算没卡（有时卡住时时间在原地来回抖）
    g.raw = t
    if (g.okT == null || t > g.okT + 0.1) { g.okT = t; g.ok = Date.now() }
    // 不再用静音遮前奏：频繁切 muted 会让视频回跳、原地打转，还会吞掉第一个词
    if (t < g.from - 0.4 || t > g.stopAt + 1) return   // 前奏，或 seek 还没生效报的旧位置
    if (g.last == null || t > g.last) g.last = t
    const d = {}
    const v = Math.round(t * 10)
    if (Math.abs(v - this.data.seekV) >= 3) { d.seekV = v; d.tNow = srt.mmss(t) }
    const nw = this.data.lines[g.i].ws.length
    if (this.data.set.karaoke && nw && g.t1 > g.t0 && t >= g.t0) {
      const k = Math.max(0, Math.min(nw - 1, Math.floor((t - g.t0) / (g.t1 - g.t0) * nw)))
      if (k !== this.data.kIdx && t <= g.t1) d.kIdx = k
    }
    if (Object.keys(d).length) this.setData(d)
    const left = g.stopAt - t
    if (left <= 0.05) { this.finish(g); return }
    // 最后半秒用定时器卡点，比等下一次 timeupdate 准
    if (!g.timer && left < 0.5) {
      g.timer = setTimeout(() => this.finish(g), Math.max(0, left / this.data.spd * 1000 - 30))
    }
  },

  onEnded() { if (this.tg) this.finish(this.tg) },

  onPause() {
    // 来电、切后台等外部原因停下：当这一句没播完，回到暂停状态
    const g = this.tg
    if (!g) return
    // 这一句还没真正放出声（跳转后在加载），或刚开播 0.6 秒内（上一句迟到的 pause）：
    // 都不算外部打断，接着播；真卡住了由看门狗兜底
    if (g.last == null || Date.now() - g.at < 600) { this.ctx.play(); return }
    clearTimeout(g.timer)
    this.tg = null
    this.pid++
    this.setData({ playing: false, kIdx: -1, hold: {} })
  },

  onPlay() { if (this.data.spd !== 1) this.ctx.playbackRate(this.data.spd) },

  onMeta(e) {
    const d = e.detail.duration
    if (d && d > this.dur) {
      this.dur = d
      this.setData({ seekMax: Math.ceil(d * 10), tAll: srt.mmss(d) })
    }
  },

  onErr() {
    this.stopAll()
    wx.showModal({ title: '视频放不了', content: '视频文件可能被清理了，或者格式手机不支持（建议 MP4/H.264）。回首页删掉后重新导入试试。', showCancel: false })
  },

  finish(g) {
    // 用编号比，不用对象比：防止过期的定时器结束了新的一句
    const cur = this.tg
    if (!cur || !g || g.my !== cur.my) return
    clearTimeout(cur.timer)
    this.tg = null
    const end = this.tgEnd
    this.tgEnd = null
    store.mark(this.id, cur.i)
    this.setData({ kIdx: -1, muted: false })
    const my = this.pid
    if (!this.data.set.delay && end) {
      // 先不暂停：如果接下来是顺着放下一句，playOne 会直接接上；没有接着放才暂停
      this.vt = Math.max(this.vt || 0, cur.stopAt)
      this.flowing = true
      try { end() } finally { this.flowing = false }
      if (!this.tg) this.ctx.pause()   // 没有接着放（停下、等录音、隔一会儿再复读）才暂停
      return
    }
    this.ctx.pause()
    if (this.data.set.delay) {
      // 延迟揭晓：播完再等几秒才显示，然后接着往下
      this.tm = setTimeout(() => {
        if (my !== this.pid) return
        this.setData({ ['hold.' + cur.i]: false })
        if (end) end()
      }, this.data.set.dl * 1000)
    } else if (end) end()
  },

  after(i) {
    const s = this.data.set
    if (this.data.mode === 'fol') { this.afterFol(i); return }
    const ab = this.data.ab
    if (ab.on && ab.a >= 0 && ab.b >= 0) {
      const lo = Math.min(ab.a, ab.b), hi = Math.max(ab.a, ab.b)
      if (i >= lo && i < hi) { this.go(i + 1); return }
      if (this.data.abLoop) { this.tm = setTimeout(() => this.go(lo), 700); return }
      this.stopAll(); return
    }
    if (s.loopOne) {
      this.rep++
      if (s.rep === 0 || this.rep < s.rep) {
        this.tm = setTimeout(() => this.playOne(i, () => this.after(i)), 600)
        return
      }
      this.rep = 0
    }
    if (i < this.L.length - 1) this.go(i + 1)
    else if (s.loopAll) this.go(0)
    else this.stopAll()
  },

  go(i) {
    this.setCur(i)
    this.rep = 0
    const cur = this.data.cur
    this.playOne(cur, () => this.after(cur))
  },

  stopAll() {
    this.pid++
    clearTimeout(this.tm)
    if (this.tg) clearTimeout(this.tg.timer)
    this.tg = null
    if (this.dog) { clearInterval(this.dog); this.dog = null }
    if (this.ctx) this.ctx.pause()
    const d = this.data
    if (d.playing || d.kIdx >= 0 || d.muted || Object.keys(d.hold).length) this.setData({ playing: false, kIdx: -1, muted: false, hold: {} })
  },

  /** 只放当前这一句，放完停下（听写、编辑里的「播放」用） */
  playOnly(i) {
    this.stopAll()
    this.playOne(i, () => this.setData({ playing: false }))
  },

  /* ---------- 控制台 ---------- */
  toggle() {
    if (this.missing) { wx.showToast({ title: '视频文件找不到了，请重新导入', icon: 'none' }); return }
    if (this.data.playing) this.stopAll(); else this.go(this.data.cur)
  },
  prev() { this.go(this.data.cur - 1) },
  next() { this.go(this.data.cur + 1) },

  loopOne() {
    const s = Object.assign({}, this.data.set, { loopOne: !this.data.set.loopOne })
    this.rep = 0
    this.saveSet(s)
    wx.showToast({ title: s.loopOne ? '本句复读 ' + (s.rep === 0 ? '无限' : s.rep + ' 遍') + '，次数在设置里改' : '已关闭单句复读', icon: 'none' })
  },

  speed() {
    const spd = SPEEDS[(SPEEDS.indexOf(this.data.spd) + 1) % SPEEDS.length]
    this.setData({ spd, spdTxt: (spd === 1 ? '1.0' : String(spd)) + '×' })
    this.ctx.playbackRate(spd)
  },

  toCur() {
    const into = 'ln' + Math.max(0, this.data.cur - 1)
    this.setData({ into: '' }, () => this.setData({ into }))
  },

  seeking(e) { this.setData({ tNow: srt.mmss(e.detail.value / 10) }) },
  seekTo(e) {
    const t = e.detail.value / 10
    let i = this.L.findIndex(l => l.t1 >= t)
    if (i < 0) i = this.L.length - 1
    this.stopAll()
    this.setCur(i)
    this.ctx.seek(t)
    this.setData({ seekV: e.detail.value, tNow: srt.mmss(t) })
  },

  /* ---------- 点单词：查意思、听发音、加生词本 ---------- */
  tapWord(e) {
    const i = +e.currentTarget.dataset.i
    const j = +e.currentTarget.dataset.j
    const { blind, peek, cur, hold, ab } = this.data
    // 不是当前句、盲听还没偷看、延迟揭晓还没显示、在选 AB：当成点句子
    if (i !== cur || (blind && !peek[i]) || hold[i] || ab.on) { this.tapLine(e); return }
    const w = this.data.lines[i].ks[j]
    if (!w) return
    this.openWord(w, store.W.surface(this.data.lines[i].ws[j]))
  },
  /** w 查词用（resume），t 给人看（résumé） */
  openWord(w, t) {
    this.stopAll()
    const known = store.dictGet(w)
    this.setData({
      word: { w, t: t || w, ph: known ? bare(known.ph) : '', m: known ? known.m : '', loading: !known, has: store.hasWord(w), stage: this.wordStage(w) }
    })
    voice.say(t || w)
    if (!known) {
      cloud.lookup([w]).then(items => {
        const it = (items || [])[0] || {}
        // 云端给的音标带斜杠（/ˈrez.ə.meɪ/），页面上自己加，这里去掉
        const d = { ph: bare(it.phonetic), m: it.meaning || '' }
        if (d.m) store.dictSet(w, d)
        if (this.data.word && this.data.word.w === w) {
          this.setData({ 'word.ph': d.ph, 'word.m': d.m || '词典里没查到', 'word.loading': false })
        }
      }).catch(() => {
        if (this.data.word && this.data.word.w === w) this.setData({ 'word.m': '没查到（网络不好？）', 'word.loading': false })
      })
    }
  },
  /** 已在生词本：背到哪一步了 */
  wordStage(w) { const x = store.word(w); return x ? store.W.stageText(x, store.day()) : '' },
  sayWord() {
    const wd = this.data.word
    if (!wd) return
    voice.say(wd.t || wd.w).then(ok => { if (!ok) wx.showToast({ title: '发音没加载出来，检查一下网络', icon: 'none' }) })
  },
  addWord() {
    const wd = this.data.word
    if (!wd || wd.has) return
    const m = wd.loading || /没查到/.test(wd.m) ? '' : wd.m
    store.addWord({ w: wd.w, t: wd.t || wd.w, ph: wd.ph, m, e: this.L[this.data.cur].en, from: this.data.title, lid: this.id, li: this.data.cur })
    this.setData({ 'word.has': true, 'word.stage': this.wordStage(wd.w) })
    this.refreshKw()
    wx.showToast({ title: '已加入生词本', icon: 'none' })
  },
  closeWord() { voice.stop(); this.setData({ word: null }) },

  /* ---------- 点句子 ---------- */
  tapLine(e) {
    const i = +e.currentTarget.dataset.i
    const { blind, peek, cur, ab, mode } = this.data
    if (ab.on) { this.pickAB(i); return }
    if (blind && !peek[i] && i === cur) {
      this.setData({ ['peek.' + i]: true })
      return
    }
    if (mode === 'fol') {
      this.stopAll(); this.stopRec(true); this.setCur(i)
      this.setData({ fHint: '先听原声，再点麦克风跟读' })
      return
    }
    this.go(i)
  },

  /* ---------- 底部模式 ---------- */
  mode(e) {
    const k = e.currentTarget.dataset.k
    if (k === 'blind') {
      const blind = !this.data.blind
      this.setData({ blind, peek: {} })
      wx.showToast({ title: blind ? '盲听：字幕遮住了，点当前句可以偷看' : '字幕已显示', icon: 'none' })
      return
    }
    if (k === 'disp') { this.setData({ sheet: 'disp' }); return }
    if (k === 'fol') { this.enterFol(); return }
    if (k === 'exp') { this.openExp(); return }
    if (k === 'note') { this.openNote(); return }
    if (k === 'dict') { this.openDict(); return }
  },

  /* ---------- 工具栏 ---------- */
  refreshTools() {
    const s = this.data.set
    const ab = this.data.ab
    this.setData({
      tools: s.qa.filter(k => TOOL_NAME[k]).map(k => ({ k, t: TOOL_NAME[k] })),
      ton: { follow: s.follow, skip: s.skip, mask: s.mask, delay: s.delay, ab: ab.on },
      qaAll: Object.keys(TOOL_NAME).map(k => ({ k, t: TOOL_NAME[k], on: s.qa.indexOf(k) >= 0 }))
    })
  },
  tool(e) {
    const k = e.currentTarget.dataset.k
    if (k === 'follow' || k === 'skip') {
      const s = Object.assign({}, this.data.set, { [k]: !this.data.set[k] })
      this.saveSet(s)
      const msg = k === 'follow'
        ? (s.follow ? '字幕会跟着播放滚动' : '已关闭滚动跟随')
        : (s.skip ? '只播字幕范围内的声音' : '会播放句子之间的空白')
      wx.showToast({ title: msg, icon: 'none' })
      return
    }
    if (k === 'mask') { if (!this.data.set.mask) this.saveSet(Object.assign({}, this.data.set, { mask: true })); this.setData({ sheet: 'mask' }); return }
    if (k === 'delay') { this.setData({ sheet: 'delay' }); return }
    if (k === 'disp') { this.setData({ sheet: 'disp' }); return }
    if (k === 'ab') { this.toggleAB(); return }
    if (k === 'edit') { this.openEdit(); return }
    if (k === 'vocab') { this.openVocab(); return }
  },

  /* ---------- AB 复读 ---------- */
  toggleAB() {
    const on = !this.data.ab.on
    this.stopAll()
    this.setData({ ab: { on, a: -1, b: -1 }, abTxt: '点选字幕设置 A' })
    this.refreshTools()
  },
  pickAB(i) {
    const ab = this.data.ab
    if (ab.a < 0 || ab.b >= 0) {
      this.setData({ ab: { on: true, a: i, b: -1 }, abTxt: 'A = 第 ' + (i + 1) + ' 句，再点 B' })
    } else {
      this.setData({ 'ab.b': i, abTxt: '第 ' + (Math.min(ab.a, i) + 1) + ' – ' + (Math.max(ab.a, i) + 1) + ' 句' })
    }
  },
  abLoopSw(e) { this.setData({ abLoop: e.detail.value }) },
  abPlay() {
    const ab = this.data.ab
    if (ab.a < 0 || ab.b < 0) { wx.showToast({ title: '先点两句字幕，分别作为 A 和 B', icon: 'none' }); return }
    this.go(Math.min(ab.a, ab.b))
  },
  abCancel() { this.stopAll(); this.setData({ ab: { on: false, a: -1, b: -1 } }); this.refreshTools() },

  /* ---------- 视频蒙版 / 延迟揭晓 / 字幕显示 ---------- */
  slideSet(e) {
    const k = e.currentTarget.dataset.k
    this.saveSet(Object.assign({}, this.data.set, { [k]: e.detail.value }))
  },
  maskReset() { this.saveSet(Object.assign({}, this.data.set, { mPos: 100, mH: 20, glass: false })) },

  /* ---------- 跟读：录音 + 回放 ---------- */
  initRecorder() {
    const rm = wx.getRecorderManager()
    this.rm = rm
    rm.onStart(() => {
      this.setData({ rec: true, fHint: this.recMs ? '轮到你了，跟着读……' : '录音中……读完再点一下麦克风' })
      // 自动模式：录音真正开始后才开始计时
      if (this.recMs) { clearTimeout(this.recT); this.recT = setTimeout(() => this.stopRec(), this.recMs) }
    })
    rm.onStop(res => {
      const i = this.recFor
      this.setData({ rec: false })
      if (this.recCancel || i == null || !res.tempFilePath) { this.recCancel = false; return }
      this.mineFiles[i] = res.tempFilePath
      store.mark(this.id, i)
      this.setData({ ['mine.' + i]: true, fHint: '录好了，正在打分……可以先点耳机听自己的' })
      this.scoreMine(i, res.tempFilePath)
      if (this.data.set.folAuto && this.data.mode === 'fol' && this.autoNext) {
        const n = this.autoNext; this.autoNext = null
        this.playMine(() => { this.tm = setTimeout(n, 500) })
      }
    })
    rm.onError(err => {
      this.setData({ rec: false })
      const m = (err && err.errMsg) || ''
      if (/auth|deny|permission/i.test(m)) this.askMic()
      else this.setData({ fHint: '录音没成功：' + m.slice(0, 30) })
    })
  },
  /** 发音打分 + 点评（腾讯云口语评测，走云函数 transcribe 的 soe） */
  scoreMine(i, path) {
    const l = this.L[i]
    // 先去掉重音（résumé → resume），不然评测参考文本里会变成 r sum
    const ref = store.W.plain(l.en).replace(/[’‘]/g, "'").replace(/[^A-Za-z0-9' -]/g, ' ').replace(/\s+/g, ' ').trim()
    const tok = this.scoreTok = Date.now()
    this.setData({ scoring: true, sc: null })
    soe.score({ filePath: path, refText: ref, mode: 'sentence' }).then(r => {
      if (this.scoreTok !== tok || this.dead) return
      const sc = this.review(i, r)
      this.scores[i] = sc
      store.saveScore(this.id, i, sc.score, l.en, this.data.title)
      this.setData({ scoring: false, sc: this.data.cur === i ? sc : this.data.sc, fHint: '' })
    }).catch(err => {
      if (this.scoreTok !== tok || this.dead) return
      this.setData({ scoring: false, fHint: '这次没打上分（' + String(err.message || err).slice(0, 24) + '），可以点耳机听自己的' })
    })
  },
  review(i, r) {
    // 把评测结果里的词按顺序对回字幕里的词
    const ws = this.L[i].en.split(/\s+/).filter(Boolean)
    const got = (r.words || []).filter(w => w.tag !== 1)
    let p = 0
    const bad = [], miss = []
    const words = ws.map(w => {
      const k = norm(w)
      if (!k) return { w, c: '' }
      let f = -1
      for (let j = p; j < got.length; j++) if (norm(got[j].word) === k) { f = j; break }
      if (f < 0) return { w, c: '' }
      p = f + 1
      const g = got[f]
      if (g.tag === 2) { miss.push(k); return { w, c: 'r', k } }
      const n = Math.round(g.score || 0)
      if (n < 60 || g.tag === 3) { bad.push(k); return { w, c: 'r', k } }
      return { w, c: n < 80 ? 'o' : 'g', k }
    })
    const score = Math.round(r.score || 0)
    const tips = []
    tips.push(score >= 85 && !bad.length && !miss.length ? '读得很好，很接近原声。' : score >= 60 ? '还可以，再听一遍原声，注意标红的词。' : '再听一遍原声，放慢一点，一个词一个词跟着读。')
    if (bad.length) tips.push('这几个词没读准：' + bad.slice(0, 6).join('、') + '。点红色的词听标准发音。')
    if (miss.length) tips.push('漏读了：' + miss.slice(0, 6).join('、') + '。')
    if (r.fluency < 70) tips.push('读得有点断，试着连起来一口气读完。')
    else if (score >= 60 && r.fluency >= 90 && !miss.length) tips.push('读得很流利。')
    if (!miss.length && r.completion < 90) tips.push('有些词没读出来，注意把整句读完。')
    return { i, score, lv: score >= 85 ? 'g' : score >= 60 ? 'o' : 'r', acc: r.accuracy, flu: r.fluency, com: r.completion, words, tips }
  },
  scoreWord(e) { const k = e.currentTarget.dataset.k; if (k) voice.say(k) },
  askMic() {
    wx.showModal({
      title: '需要麦克风',
      content: '跟读要录你的声音。去设置里打开「麦克风」？',
      confirmText: '去打开',
      success: r => { if (r.confirm) wx.openSetting() }
    })
  },
  enterFol() {
    this.stopAll()
    this.setData({
      mode: 'fol',
      fHint: this.data.set.folAuto ? '自动模式：放一句，自动录你跟读的一遍，再放你的录音' : '先听原声，再点麦克风跟读'
    })
  },
  exitFol() { this.stopAll(); this.stopRec(true); this.setData({ mode: '' }) },
  folMode() {
    const s = Object.assign({}, this.data.set, { folAuto: !this.data.set.folAuto })
    this.saveSet(s)
    this.stopAll(); this.stopRec(true)
    this.setData({ fHint: s.folAuto ? '自动模式：放一句，自动录你跟读的一遍，再放你的录音' : '先听原声，再点麦克风跟读' })
  },
  folPlay() {
    this.stopRec(true)
    const i = this.data.cur
    this.stopAll()
    this.playOne(i, () => this.after(i))
  },
  folPrev() { this.stopAll(); this.stopRec(true); this.setCur(this.data.cur - 1); this.setData({ fHint: '先听原声，再点麦克风跟读' }) },
  folNext() { this.stopAll(); this.stopRec(true); this.setCur(this.data.cur + 1); this.setData({ fHint: '先听原声，再点麦克风跟读' }) },
  afterFol(i) {
    this.setData({ playing: false })
    if (!this.data.set.folAuto) { this.setData({ fHint: '现在点麦克风，跟着读一遍' }); return }
    // 自动：录一遍（时长按原句的 1.6 倍 + 1 秒），录完放自己的，再进下一句
    const l = this.L[i]
    const ms = Math.max(2000, Math.round(((l.t1 - l.t0) * 1.6 / this.data.spd + 1) * 1000))
    this.autoNext = () => {
      if (this.data.mode !== 'fol') return
      if (i < this.L.length - 1) { this.setCur(i + 1); this.folPlay() } else this.setData({ fHint: '全部跟读完了' })
    }
    this.startRec(i, ms)
  },
  mic() {
    if (this.data.rec) { this.stopRec(); return }
    this.stopAll()
    this.autoNext = null
    this.startRec(this.data.cur, 0)
  },
  startRec(i, ms) {
    if (this.au) this.au.stop()
    this.recFor = i
    this.recMs = ms || 0
    this.recCancel = false
    wx.authorize({
      scope: 'scope.record',
      success: () => {
        this.rm.start({ duration: 60000, format: 'mp3', sampleRate: 16000, numberOfChannels: 1, encodeBitRate: 48000 })
      },
      fail: () => this.askMic()
    })
  },
  /** 停录音；cancel = 不要这段（换句、退出时） */
  stopRec(cancel) {
    if (!this.data.rec) return
    if (cancel) { this.recCancel = true; this.autoNext = null }
    clearTimeout(this.recT)
    try { this.rm.stop() } catch (e) {}
  },
  // 每次回放都新建一个播放器：旧的 stop() 在一些手机上会误报错误（明明在放，却弹「放不出来」）
  playMine(done) {
    const f = this.mineFiles[this.data.cur]
    if (!f) { if (!this.data.rec) wx.showToast({ title: '这句还没录', icon: 'none' }); return }
    this.stopAll()
    if (this.au) { try { this.au.destroy() } catch (e) {} this.au = null }
    try { wx.setInnerAudioOption({ obeyMuteSwitch: false, mixWithOther: false }) } catch (e) {}
    const a = wx.createInnerAudioContext()
    this.au = a
    let started = false
    const end = typeof done === 'function' ? done : null
    a.onPlay(() => { started = true })
    a.onEnded(() => { if (this.au === a && end) end() })
    a.onError(() => {
      if (this.au !== a) return
      if (!started) { wx.showToast({ title: '录音放不出来，再录一次试试', icon: 'none' }); if (end) end() }
    })
    a.src = f
    a.play()
  },

  /* ---------- 笔记 ---------- */
  refreshNotes() {
    const all = store.notes()
    const noted = {}
    Object.keys(all).forEach(k => { const p = k.split(':'); if (p[0] === this.id) noted[+p[1]] = true })
    this.setData({ noted })
  },
  openNote() {
    this.stopAll()
    const i = this.data.cur
    const n = store.note(this.id, i)
    this.setData({ sheet: 'note', note: { q: this.L[i].en, t: n ? n.t : '', view: false, html: '' } })
  },
  noteInput(e) { this.setData({ 'note.t': e.detail.value }) },
  notePreview() {
    const view = !this.data.note.view
    this.setData({ 'note.view': view, 'note.html': view ? (md(this.data.note.t) || '<span style="color:#6c6e74">还没写内容</span>') : '' })
  },
  noteSave() {
    const i = this.data.cur
    store.saveNote(this.id, i, this.L[i].en, this.data.note.t.trim(), this.data.title)
    this.refreshNotes()
    this.setData({ sheet: '' })
    wx.showToast({ title: this.data.note.t.trim() ? '笔记已保存' : '笔记已删掉', icon: 'none' })
  },

  /* ---------- 听写 ---------- */
  openDict() {
    this.stopAll()
    this.buildDict()
    this.setData({ sheet: 'dict' })
    setTimeout(() => this.playOnly(this.data.cur), 300)
  },
  buildDict() {
    const l = this.L[this.data.cur]
    const items = l.en.split(/\s+/).filter(Boolean).map(w => {
      // 带重音的字母（résumé）也算单词里的字母
      const m = w.match(/^([^A-Za-z0-9\u00C0-\u024F]*)([A-Za-z0-9\u00C0-\u024F’'-]+)([^A-Za-z0-9\u00C0-\u024F]*)$/)
      if (!m) return { pre: w, a: '', suf: '' }
      return { pre: m[1], a: m[2], suf: m[3], v: '', c: '', w: Math.max(2.4, m[2].length * 0.72) }
    })
    this.setData({ 'dict.items': items, 'dict.ans': '' })
  },
  dictInput(e) { this.setData({ ['dict.items[' + e.currentTarget.dataset.k + '].v']: e.detail.value }) },
  dictFirst() { this.setData({ 'dict.first': !this.data.dict.first }) },
  dictHelp() {
    const items = this.data.dict.items
    const k = items.findIndex(x => x.a && norm(x.v) !== norm(x.a))
    if (k >= 0) this.setData({ ['dict.items[' + k + '].v']: items[k].a, ['dict.items[' + k + '].c']: 'g' })
  },
  dictCheck() {
    let ok = 0, n = 0
    const d = {}
    this.data.dict.items.forEach((x, k) => {
      if (!x.a) return
      n++
      const g = norm(x.v) === norm(x.a)
      if (g) ok++
      d['dict.items[' + k + '].c'] = g ? 'g' : 'r'
    })
    d['dict.ans'] = '对了 ' + ok + ' / ' + n + ' 个词　原文：' + this.L[this.data.cur].en
    this.setData(d)
    if (ok === n) store.mark(this.id, this.data.cur)
  },
  dictShow() { this.setData({ 'dict.ans': '原文：' + this.L[this.data.cur].en }) },
  dictPlay() { this.playOnly(this.data.cur) },
  dictPrev() { this.stopAll(); this.setCur(this.data.cur - 1, false); this.buildDict(); setTimeout(() => this.playOnly(this.data.cur), 200) },
  dictNext() { this.stopAll(); this.setCur(this.data.cur + 1, false); this.buildDict(); setTimeout(() => this.playOnly(this.data.cur), 200) },

    /* ---------- AI 讲解（对话） ---------- */
  openExp() {
    this.stopAll()
    this.setData({ sheet: 'exp', exp: { log: this.expView(this.data.cur), q: '', busy: false, err: '' } })
  },
  expView(i) { return (this.chats[i] || []).map(m => ({ me: m.role === 'user', html: m.role === 'user' ? esc(m.show || m.content) : md(m.content) })) },
  expStart() {
    const l = this.L[this.data.cur]
    this.expSend('请讲解这句：' + l.en + (l.zh ? '\n（字幕译文：' + l.zh + '）' : ''), '讲解这句话')
  },
  expInput(e) { this.setData({ 'exp.q': e.detail.value }) },
  expAsk() {
    const q = this.data.exp.q.trim()
    if (!q) return
    const i = this.data.cur
    // 第一次就追问：把句子带上，AI 才知道在问哪句
    const content = (this.chats[i] || []).length ? q : '句子：' + this.L[i].en + '\n我的问题：' + q
    this.expSend(content, q)
  },
  expSend(content, show) {
    if (this.data.exp.busy) return
    const i = this.data.cur
    const log = (this.chats[i] = this.chats[i] || [])
    log.push({ role: 'user', content, show })
    this.setData({ exp: { log: this.expView(i), q: '', busy: true, err: '' }, expInto: 'expEnd' })
    cloud.chat(log.map(m => ({ role: m.role, content: m.content })), 'line').then(text => {
      log.push({ role: 'assistant', content: text })
      if (this.data.cur === i && this.data.sheet === 'exp') this.setData({ 'exp.log': this.expView(i), 'exp.busy': false, expInto: 'expEnd' })
    }).catch(err => {
      log.pop()
      if (this.data.cur === i) this.setData({ 'exp.log': this.expView(i), 'exp.busy': false, 'exp.q': show === '讲解这句话' ? '' : show, 'exp.err': this.aiErr(err) })
    })
  },
  expClear() { this.chats[this.data.cur] = []; this.setData({ 'exp.log': [], 'exp.err': '' }) },
  aiErr(err) {
    return err && err.code === 'nokey' ? 'AI 还没开通：要先在云开发控制台给云函数 transcribe 填 AI_KEY（TokenHub 的 API Key）' : '没讲出来：' + String((err && err.message) || err).slice(0, 60)
  },

  /* ---------- 点单词：AI 释义 ---------- */
  wordAi() {
    const wd = this.data.word
    if (!wd || wd.aiBusy) return
    const w = wd.w
    this.setData({ 'word.aiBusy': true, 'word.ai': '' })
    cloud.chat([{ role: 'user', content: '单词：' + (wd.t || w) + '\n句子：' + this.L[this.data.cur].en }], 'word').then(t => {
      if (this.data.word && this.data.word.w === w) this.setData({ 'word.aiBusy': false, 'word.ai': md(t) })
    }).catch(err => {
      if (this.data.word && this.data.word.w === w) this.setData({ 'word.aiBusy': false, 'word.ai': esc(this.aiErr(err)) })
    })
  },

  /* ---------- 翻译没有译文的句子 ---------- */
  /** auto = 打开一份完全没有译文的材料时自动翻一次（每份材料只自动一次，失败不弹窗） */
  trAll(e, auto) {
    if (this.data.trBusy) return
    const idx = []
    this.L.forEach((l, i) => { if (!l.zh) idx.push(i) })
    if (!idx.length) { if (!auto) wx.showToast({ title: '每句都有译文了', icon: 'none' }); return }
    this.setData({ trBusy: true })
    cloud.translate(idx.map(i => this.L[i].en)).then(zh => {
      const d = { trBusy: false }
      idx.forEach((i, k) => {
        if (!zh[k]) return
        this.L[i] = Object.assign({}, this.L[i], { zh: zh[k] })
        d['lines[' + i + ']'] = this.lineView(this.L[i], i)
      })
      store.saveLines(this.id, this.L)
      this.setData(d)
      if (this.data.sub === 'edit') this.renderEd()
      if (this.dead) return
      wx.showToast({ title: '翻译好了 ' + idx.filter((i, k) => zh[k]).length + ' 句', icon: 'none' })
    }).catch(err => {
      this.setData({ trBusy: false })
      if (auto) { wx.showToast({ title: '译文没翻出来，可以点「暂无译文」再试', icon: 'none' }); return }
      wx.showModal({ title: '没翻译出来', content: String(err.message || err), showCancel: false })
    })
  },

  /* ---------- 编辑导出 ---------- */
  openEdit() { this.stopAll(); this.setData({ sub: 'edit' }); this.renderEd() },
  renderEd() {
    const q = this.data.ed.q.trim().toLowerCase()
    const list = this.L.map((l, i) => ({ i, en: l.en, zh: l.zh || '', meta: (i + 1) + ' - ' + srt.mmss(l.t0) }))
      .filter(x => !q || x.en.toLowerCase().indexOf(q) >= 0 || x.zh.indexOf(q) >= 0)
    this.setData({ 'ed.list': list, 'ed.noZh': this.L.some(l => !l.zh) })
  },
  edSeg(e) { this.setData({ 'ed.v': e.currentTarget.dataset.v }) },
  edSearch(e) { this.setData({ 'ed.q': e.detail.value }); this.renderEd() },
  lineTxt(l) { const v = this.data.ed.v; return v === 'en' ? l.en : v === 'zh' ? (l.zh || '') : l.en + '\n' + (l.zh || '') },
  edPlay(e) { const i = +e.currentTarget.dataset.i; this.setCur(i, false); this.playOnly(i) },
  edCopy(e) {
    wx.setClipboardData({ data: this.lineTxt(this.L[+e.currentTarget.dataset.i]) })
  },
  edEdit(e) {
    const i = +e.currentTarget.dataset.i
    this.setData({ 'ed.edit': i, 'ed.en': this.L[i].en, 'ed.zh': this.L[i].zh || '' })
  },
  edEn(e) { this.setData({ 'ed.en': e.detail.value }) },
  edZh(e) { this.setData({ 'ed.zh': e.detail.value }) },
  edCancel() { this.setData({ 'ed.edit': -1 }) },
  edSave() {
    const i = this.data.ed.edit
    const en = this.data.ed.en.trim() || this.L[i].en
    this.L[i] = Object.assign({}, this.L[i], { en, zh: this.data.ed.zh.trim() })
    store.saveLines(this.id, this.L)
    this.setData({ ['lines[' + i + ']']: this.lineView(this.L[i], i), 'ed.edit': -1 })
    this.renderEd()
    wx.showToast({ title: '已保存', icon: 'none' })
  },
  edExport() {
    const t = this.L.map((l, i) => (i + 1) + '. ' + this.lineTxt(l)).join('\n\n')
    wx.setClipboardData({ data: t, success: () => wx.showToast({ title: '全文已复制，可以粘贴到备忘录', icon: 'none' }) })
  },
  closeSub() { this.setData({ sub: '' }) },

  /* ---------- 重点词汇：生词本里、这一课出现过的词，字幕里着色 ---------- */
  refreshKw() {
    const kwm = {}
    store.words().forEach(x => { kwm[x.w] = true })
    this.setData({ kwm })
  },
  openVocab() {
    this.stopAll()
    this.refreshKw()
    const seen = {}
    const inLesson = {}
    this.data.lines.forEach(l => l.ks.forEach(k => { if (k) inLesson[k] = true }))
    const vlist = store.words().filter(x => inLesson[x.w] && !seen[x.w] && (seen[x.w] = true))
    this.setData({ sub: 'vocab', vlist })
  },
  vocabSay(e) { voice.say(e.currentTarget.dataset.w) },
  vocabRemove(e) {
    const w = e.currentTarget.dataset.w
    store.removeWord(w)
    this.refreshKw()
    this.setData({ vlist: this.data.vlist.filter(x => x.w !== w) })
    wx.showToast({ title: '已移出生词本', icon: 'none' })
  },

  /* ---------- 设置 ---------- */
  openSet() { this.setData({ sheet: 'set' }) },
  closeSheet() {
    const was = this.data.sheet
    this.setData({ sheet: '' })
    if (was === 'dict' || was === 'exp') this.stopAll()
  },
  saveSet(s) { this.setData({ set: s }); store.saveSettings(s); this.refreshTools() },
  swSet(e) {
    const k = e.currentTarget.dataset.k
    this.saveSet(Object.assign({}, this.data.set, { [k]: e.detail.value }))
  },
  repMinus() {
    const r = this.data.set.rep
    this.saveSet(Object.assign({}, this.data.set, { rep: r <= 0 ? 5 : r - 1 }))
  },
  repPlus() {
    const r = this.data.set.rep
    this.saveSet(Object.assign({}, this.data.set, { rep: r >= 5 ? 0 : r + 1 }))
  },
  folDefault() { this.saveSet(Object.assign({}, this.data.set, { folAuto: !this.data.set.folAuto })) },
  qaToggle(e) {
    const k = e.currentTarget.dataset.k
    const qa = this.data.set.qa.slice()
    const at = qa.indexOf(k)
    if (at >= 0) qa.splice(at, 1); else qa.push(k)
    this.saveSet(Object.assign({}, this.data.set, { qa }))
  },
  qaReset() { this.saveSet(Object.assign({}, this.data.set, { qa: store.QA.slice(), lbl: true })) }
})
