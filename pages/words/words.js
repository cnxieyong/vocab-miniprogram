/**
 * 背单词：生词本里的词按记忆曲线背。一个词一个词来，每个词走几步：
 *   学新词（mode=new / more）：学习（看词、听音、看原句）→ 英义（看英文选中文）→ 选英（看中文选英文）→ 拼写
 *   复习（mode=review）：英义 → 选英 → 拼写
 * 选择题要凑够别的有意思的词才出，凑不够就跳过；拼写一定有（给中文意思和挖空的原句）。
 * 每个词做完马上存：新词进记忆曲线（明天复习）；复习按错几次打分（0 认识 / 1 模糊 / 2+ 忘了），忘了的这一轮最后再来一次。
 * 右上「熟词」= 早就会了，以后不背。规则都在 utils/words.js。
 */
const store = require('../../utils/fr-store.js')
const voice = require('../../utils/voice.js')
const W = store.W

const NAMES = { study: '学习', meaning: '英义', pick: '选英', spell: '拼写' }
const FLOWS = { new: ['study', 'meaning', 'pick', 'spell'], review: ['meaning', 'pick', 'spell'] }

/** 拼写对不对：不管大小写、重音、空格、连字符；长词差一个字母算「差一点」（还是算错） */
function sq(s) { return W.plain(s).replace(/[^a-z0-9]/g, '') }
function dist(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3
  let prev = []
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = cur
  }
  return prev[b.length]
}

Page({
  data: {
    status: getApp().globalData.status,
    mode: 'new', title: '', counter: '', pct: 0,
    steps: [], step: '', w: null,
    opts: [], picked: -1,
    input: '', spellDone: false, spellRight: false, spellClose: false, focus: false,
    result: null
  },

  onLoad(q) {
    const mode = q.mode === 'review' ? 'review' : 'new'
    if (q.mode === 'more' && store.wordSummary().newN) store.bumpWday('extra', store.plan().daily)
    this.mode = mode
    this.flow = FLOWS[mode]
    const list = mode === 'review' ? store.dueWords() : store.newQueue()
    this.queue = list.map(x => ({ w: x.w, retry: false }))
    this.done = 0
    this.right = 0
    this.wrong = []
    this.pos = 0
    this.setData({ mode, title: mode === 'review' ? '复习' : '学新词' })
    if (!this.queue.length) { this.showResult(); return }
    this.startWord()
  },
  onUnload() { this.gone = true; voice.stop() },

  back() { wx.navigateBack() },
  quit() {
    if (this.data.result || !this.done) { wx.navigateBack(); return }
    wx.showModal({
      title: '先背到这里？', content: '已经背完的 ' + this.done + ' 个词都存好了，剩下的下次接着背。',
      confirmText: '退出', cancelText: '接着背',
      success: r => { if (r.confirm) wx.navigateBack() }
    })
  },

  /* ---------- 词和步骤 ---------- */
  startWord() {
    const it = this.queue[this.pos]
    const x = store.word(it.w)
    if (!x || x.known) { this.nextWord(); return }
    this.x = x
    this.mistakes = 0
    this.stepIdx = 0
    this.all = store.words()
    const lines = String(x.m || '').split(/\\n|\n/).map(s => s.trim()).filter(Boolean)
    this.setData({
      w: {
        w: x.w, t: x.t || x.w, ph: String(x.ph || '').replace(/^\/|\/$/g, ''),
        lines: lines.length ? lines : ['（还没有中文意思，可以点「AI 释义」后再加一次）'],
        short: W.short(x.m), e: x.e || '', from: x.from || '',
        cloze: W.cloze(x.e, x) || '', stage: W.stageText(x, store.day()),
        src: !!store.wordSource(x)
      },
      counter: (this.pos + 1) + ' / ' + this.queue.length,
      pct: Math.round(this.pos / this.queue.length * 100)
    })
    this.showStep()
  },
  /** 选择题凑不够选项就跳过 */
  cantDo(k) { return (k === 'meaning' || k === 'pick') && W.options(this.all, this.x).length < 2 },
  showStep() {
    while (this.stepIdx < this.flow.length && this.cantDo(this.flow[this.stepIdx])) this.stepIdx++
    if (this.stepIdx >= this.flow.length) { this.finishWord(); return }
    const k = this.flow[this.stepIdx]
    const patch = {
      step: k,
      steps: this.flow.filter(s => !this.cantDo(s)).map(s => ({ k: s, t: NAMES[s], st: s === k ? 'cur' : (this.flow.indexOf(s) < this.stepIdx ? 'done' : '') })),
      picked: -1
    }
    if (k === 'meaning' || k === 'pick') patch.opts = W.options(this.all, this.x)
    if (k === 'spell') Object.assign(patch, { input: '', spellDone: false, spellRight: false, spellClose: false, focus: true })
    this.setData(patch)
    if (k === 'study' || k === 'meaning') this.say()
  },
  next() {
    this.stepIdx++
    if (this.stepIdx < this.flow.length) this.showStep()
    else this.finishWord()
  },
  finishWord() {
    const it = this.queue[this.pos]
    const m = this.mistakes
    if (!it.retry) {
      this.done++
      if (!m) this.right++
      else this.wrong.push({ t: this.x.t || this.x.w, m: W.short(this.x.m) })
    }
    if (this.mode === 'new' && !this.x.learned) store.learnWord(this.x.w, m)
    else {
      store.gradeWord(this.x.w, m, it.retry)
      // 忘了的：这一轮最后再来一次（不再算分）
      if (m >= 2 && !it.retry) this.queue.push({ w: this.x.w, retry: true })
    }
    this.nextWord()
  },
  nextWord() {
    this.pos++
    if (this.pos < this.queue.length) this.startWord()
    else this.showResult()
  },
  showResult() {
    voice.stop()
    const sm = store.wordSummary()
    this.setData({
      pct: 100, step: '',
      result: {
        empty: !this.queue.length, done: this.done, right: this.right, wrong: this.wrong,
        due: sm.due, newToday: sm.newToday, newN: sm.newN, mode: this.mode
      }
    })
  },
  again(e) {
    const m = e.currentTarget.dataset.m
    wx.redirectTo({ url: '/pages/words/words?mode=' + m })
  },

  /* ---------- 发音 ---------- */
  say() { if (this.x) voice.say(this.x.t || this.x.w) },
  sayE() { if (this.x && this.x.e) voice.say(this.x.e) },
  sayOpt(e) { const o = this.data.opts[+e.currentTarget.dataset.i]; if (o) voice.say(o.t) },

  /** 回到视频里这一句，听原声（看完返回接着背） */
  goSource() {
    const src = store.wordSource(this.x)
    if (!src) { wx.showToast({ title: '找不到原视频了，材料可能删了', icon: 'none' }); return }
    voice.stop()
    store.savePos(src.id, src.i)
    wx.navigateTo({ url: '/pages/player/player?id=' + src.id })
  },

  /* ---------- 熟词：早就会了，以后不背 ---------- */
  known() {
    if (!this.x) return
    wx.showModal({
      title: '标成熟词？', content: '「' + (this.x.t || this.x.w) + '」以后不再出现在背单词里，资料页长按可以取消。',
      confirmText: '标成熟词',
      success: r => {
        if (!r.confirm) return
        store.setKnown(this.x.w, true)
        wx.showToast({ title: '已标成熟词', icon: 'none' })
        this.nextWord()
      }
    })
  },

  /* ---------- 英义 / 选英 ---------- */
  pick(e) {
    if (this.data.picked >= 0) return
    const i = +e.currentTarget.dataset.i
    const o = this.data.opts[i]
    if (!o.right) this.mistakes++
    this.setData({ picked: i })
    if (this.data.step === 'pick') this.say()
    if (o.right) setTimeout(() => { if (!this.gone && this.data.picked === i) this.next() }, 650)
  },

  /* ---------- 拼写 ---------- */
  onInput(e) { this.setData({ input: e.detail.value }) },
  hint() {
    if (this.data.spellDone) return
    const ans = this.x.t || this.x.w
    const typed = this.data.input
    let n = 0
    while (n < typed.length && n < ans.length && W.plain(typed[n]) === W.plain(ans[n])) n++
    this.usedHint = true
    this.setData({ input: ans.slice(0, n + 1), focus: true })
  },
  check() {
    if (this.data.spellDone) { this.next(); return }
    const ans = this.x.t || this.x.w
    const a = sq(this.data.input)
    if (!a) { wx.showToast({ title: '先拼一下，不会可以点「提示」', icon: 'none' }); return }
    const b = sq(ans)
    const right = a === b
    if (!right || this.usedHint) this.mistakes++
    this.usedHint = false
    this.setData({ spellDone: true, spellRight: right, spellClose: !right && b.length >= 5 && dist(a, b) === 1, focus: false })
    this.say()
  },
  noop() {}
})
