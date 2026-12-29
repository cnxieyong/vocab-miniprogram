/**
 * 跟读版的本地存储（wx.setStorageSync）。键都以 fr_ 开头，和背单词版的 vb_ 不冲突。
 *   fr_lessons        材料列表（只放标题、视频路径、句数，不放字幕）
 *   fr_lines_<id>     这份材料的字幕（单个键上限 1MB，分开放）
 *   fr_pos            每份材料上次学到第几句
 *   fr_done           每份材料练过哪些句子
 *   fr_days           学过的日期
 *   fr_set            播放设置
 *   fr_words          生词本（含记忆曲线进度，规则在 utils/words.js）
 *   fr_wplan          背单词计划 { daily: 每天新学几个 }
 *   fr_wdays          背单词每天的数 { 'YYYY-MM-DD': { learned, reviewed, extra } }
 *   fr_notes          笔记  { '<材料id>:<句号>': { q, t, at, title } }
 *   fr_dict           查过的词（离线缓存）
 *   fr_scores         跟读最近一次的分数 { '<材料id>:<句号>': { s, en, title, at } }，低于 70 分的算难句
 *   fr_trt            哪些材料已经自动翻译过一次
 */
const W = require('./words.js')
const P = 'fr_'

function get(k, d) {
  try {
    const v = wx.getStorageSync(P + k)
    return v === '' || v === undefined || v === null ? d : v
  } catch (e) { return d }
}
function set(k, v) {
  try { wx.setStorageSync(P + k, v); return true } catch (e) { return false }
}

function day(n) {
  const d = new Date()
  if (n) d.setDate(d.getDate() + n)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

const QA = ['follow', 'ab', 'mask', 'delay', 'skip', 'edit', 'vocab', 'disp']
const DEF_SET = {
  rep: 3, loopOne: false, loopAll: false, skip: true, follow: true, lbl: true,
  // 字幕显示
  meta: true, karaoke: true, en: true, zh: true, cap: true,
  // 视频蒙版：位置 0=顶 100=底，高度 %
  mask: false, glass: false, mPos: 100, mH: 20,
  // 延迟揭晓：播完后等几秒才显示
  delay: false, dl: 1.5,
  folAuto: false, kw: true, qa: QA
}

module.exports = {
  get, set, day, QA, DEF_SET, W,

  settings() {
    const s = Object.assign({}, DEF_SET, get('set', {}))
    if (!Array.isArray(s.qa)) s.qa = QA.slice()
    return s
  },
  saveSettings(s) { set('set', s) },

  lessons() { return get('lessons', []) },
  lesson(id) { return this.lessons().find(l => l.id === id) || null },
  lines(id) { return get('lines_' + id, []) },

  /** 新材料放最前面；存不下（手机空间满）返回 false */
  addLesson(meta, lines) {
    if (!set('lines_' + meta.id, lines)) return false
    const all = this.lessons().filter(l => l.id !== meta.id)
    all.unshift(meta)
    return set('lessons', all)
  },

  /** 打开过的材料挪到最前面，首页大卡片显示它 */
  touch(id) {
    const all = this.lessons()
    const i = all.findIndex(l => l.id === id)
    if (i > 0) { all.unshift(all.splice(i, 1)[0]); set('lessons', all) }
  },

  removeLesson(id) {
    const l = this.lesson(id)
    if (l) {
      const fs = wx.getFileSystemManager();
      [l.src, l.cover].forEach(p => { if (p) { try { fs.unlinkSync(p) } catch (e) {} } })
    }
    try { wx.removeStorageSync(P + 'lines_' + id) } catch (e) {}
    set('lessons', this.lessons().filter(x => x.id !== id))
    const pos = get('pos', {}); delete pos[id]; set('pos', pos)
    const done = get('done', {}); delete done[id]; set('done', done)
    const sc = get('scores', {}); Object.keys(sc).forEach(k => { if (k.split(':')[0] === id) delete sc[k] }); set('scores', sc)
  },

  /* ---------- 生词本 + 背单词（规则在 utils/words.js） ---------- */
  words() {
    const raw = get('words', [])
    const list = W.tidyAll(raw, day())
    // 旧格式（2.3.x）第一次读到就整理一遍存回去
    if (!get('wv', 0)) { set('words', list); set('wv', 2) }
    return list
  },
  saveWords(list) { set('words', list) },
  /** w 是查词用的写法（fold 过的） */
  hasWord(w) { return this.words().some(x => x.w === w) },
  word(w) { return this.words().find(x => x.w === w) || null },
  addWord(x) {
    const all = this.words().filter(y => y.w !== x.w)
    all.unshift(Object.assign({ at: Date.now(), step: 0, reps: 0, lapses: 0 }, x))
    set('words', all)
  },
  removeWord(w) { set('words', this.words().filter(x => x.w !== w)) },
  /** 改一个词：fn(旧词) → 新词 */
  updateWord(w, fn) {
    const all = this.words()
    const i = all.findIndex(x => x.w === w)
    if (i < 0) return null
    all[i] = fn(all[i])
    set('words', all)
    return all[i]
  },
  dueWords() { return W.dueList(this.words(), day()) },

  plan() { return Object.assign({ daily: W.DEFAULT_DAILY }, get('wplan', {})) },
  savePlan(p) { set('wplan', Object.assign(this.plan(), p)) },
  wday(d) { return Object.assign({ learned: 0, reviewed: 0, extra: 0 }, get('wdays', {})[d || day()] || {}) },
  bumpWday(field, n) {
    const all = get('wdays', {})
    const t = day()
    const d = Object.assign({ learned: 0, reviewed: 0, extra: 0 }, all[t] || {})
    d[field] = (d[field] || 0) + (n === undefined ? 1 : n)
    all[t] = d
    // 只留最近 120 天
    Object.keys(all).sort().slice(0, -120).forEach(k => { delete all[k] })
    set('wdays', all)
    this.markDay()
  },
  /** 今天背单词的数字 */
  wordSummary() { return W.summary(this.words(), day(), this.plan().daily, this.wday()) },
  /** 新学：今天还能学的新词 */
  newQueue() {
    const sm = this.wordSummary()
    return W.newList(this.words()).slice(0, sm.newToday)
  },
  /** 新学完一个词 */
  learnWord(w, mistakes) {
    const x = this.updateWord(w, y => W.learn(y, day(), mistakes))
    if (x) this.bumpWday('learned')
    return x
  },
  /** 复习打分：mistakes 0 认识、1 模糊、2+ 忘了；retry = 同一轮补考，不再计数 */
  gradeWord(w, mistakes, retry) {
    const x = this.updateWord(w, y => W.grade(y, day(), mistakes))
    if (x && !retry) this.bumpWday('reviewed')
    return x
  },
  setKnown(w, known) { return this.updateWord(w, y => W.setKnown(y, known, day())) },
  /** 旧接口：认识 / 不认识 */
  rate(w, ok) { return this.gradeWord(w, ok ? 0 : 2) },

  /** 连续学习天数（到今天或昨天为止） */
  streak() {
    const days = get('days', [])
    if (!days.length) return 0
    const has = {}
    days.forEach(d => { has[d] = true })
    let d = has[day()] ? day() : day(-1)
    let n = 0
    while (has[d]) { n++; d = W.addDays(d, -1) }
    return n
  },
  markDay() {
    const days = get('days', [])
    const t = day()
    if (days.indexOf(t) < 0) { days.push(t); set('days', days) }
  },

  /**
   * 生词出自哪份材料的哪一句：新加的词记着 lid / li；旧词按材料名和原句找。找不到返回 null
   */
  wordSource(x) {
    if (!x) return null
    if (x.lid && this.lesson(x.lid)) return { id: x.lid, i: x.li || 0 }
    if (!x.e) return null
    const ls = this.lessons().filter(l => !x.from || l.title === x.from)
    for (const l of ls) {
      const i = this.lines(l.id).findIndex(y => y.en === x.e)
      if (i >= 0) return { id: l.id, i }
    }
    return null
  },

  /* ---------- 难句：跟读打分低于 70 分的句子 ---------- */
  HARD: 70,
  saveScore(id, i, s, en, title) {
    const all = get('scores', {})
    all[id + ':' + i] = { s, en, title: title || '', at: Date.now() }
    set('scores', all)
  },
  hardLines() {
    const all = get('scores', {})
    return Object.keys(all).filter(k => all[k].s < this.HARD && this.lesson(k.split(':')[0]))
      .map(k => Object.assign({ k }, all[k])).sort((a, b) => a.s - b.s || b.at - a.at)
  },
  removeScore(k) { const all = get('scores', {}); delete all[k]; set('scores', all) },

  /* ---------- 笔记 ---------- */
  notes() { return get('notes', {}) },
  note(id, i) { return this.notes()[id + ':' + i] || null },
  saveNote(id, i, q, t, title) {
    const all = this.notes()
    const k = id + ':' + i
    if (t) all[k] = { q, t, at: Date.now(), title: title || '' }
    else delete all[k]
    set('notes', all)
  },

  /** 改字幕（编辑导出里改原文 / 译文） */
  saveLines(id, lines) { return set('lines_' + id, lines) },

  /** 统计 */
  stats() {
    const done = get('done', {})
    return {
      days: get('days', []).length,
      lines: Object.keys(done).reduce((a, k) => a + done[k].length, 0),
      words: this.words().length,
      notes: Object.keys(this.notes()).length,
      streak: this.streak(),
      hard: this.hardLines().length,
      mastered: this.words().filter(W.isMastered).length
    }
  },
  /** 清空学习记录（生词本和材料不动） */
  resetRecords() { set('done', {}); set('days', []); set('notes', {}); set('scores', {}) },

  /* 查过的词存一份，下次点同一个词不用联网 */
  dictGet(w) { return get('dict', {})[w] || null },
  dictSet(w, d) { const m = get('dict', {}); m[w] = d; set('dict', m) },

  pos(id) { return get('pos', {})[id] || 0 },
  savePos(id, i) { const p = get('pos', {}); p[id] = i; set('pos', p) },

  /** 记一句「练过了」，顺便记今天学过 */
  mark(id, i) {
    const done = get('done', {})
    const a = done[id] || (done[id] = [])
    if (a.indexOf(i) < 0) { a.push(i); set('done', done) }
    this.markDay()
  },

  /** 练过的百分比 */
  prog(l) {
    const n = (get('done', {})[l.id] || []).length
    return l.n ? Math.min(100, Math.round(n / l.n * 100)) : 0
  }
}
