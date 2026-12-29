/**
 * 背单词的全部规则（纯计算，不碰 wx，node 能直接测）。
 *
 * 词书和单词都是自己加的。一个词可以在几本词书里，进度按词算（换词书不会重学）。
 *
 * 状态：
 * {
 *   v: 1,
 *   books: [{ id, name, keys: [词的 key，按加入顺序] }],
 *   cur: 当前词书 id,
 *   plan: { daily: 每天新学几个 },
 *   words: { key: word },
 *   days: { 'YYYY-MM-DD': { learned, reviewed, extra } }
 * }
 * word：{ key, text, phonetic, meaning, example, exampleZh, added,
 *         status: 'new' | 'learning' | 'known',   // known = 熟词，不背了
 *         stage, due, reps, lapses, last, learnedOn, fav, hard }
 *
 * 记忆曲线：学完一个新词，明天第一次复习；之后复习「认识」就按 1 → 2 → 4 → 7 → 15 → 30 → 60 天往后排，
 * 「模糊」退一档明天再来，「忘了」回到第一档明天再来。连续认识 7 次算「已掌握」。
 */
const INTERVALS = [1, 2, 4, 7, 15, 30, 60]
const MASTERED = INTERVALS.length
const DAILY_CHOICES = [5, 10, 15, 20, 30, 50]
const DEFAULT_DAILY = 10

// ---------------- 日期 ----------------
function pad(n) { return (n < 10 ? '0' : '') + n }

function dayKey(date) {
  const d = date || new Date()
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())
}

function addDays(key, n) {
  const p = String(key).split('-').map(Number)
  const d = new Date(p[0], p[1] - 1, p[2])
  d.setDate(d.getDate() + n)
  return dayKey(d)
}

// ---------------- 状态 ----------------
function emptyState() {
  return { v: 1, books: [], cur: '', plan: { daily: DEFAULT_DAILY }, words: {}, days: {} }
}

function normalize(raw) {
  const s = emptyState()
  if (!raw || typeof raw !== 'object') return s
  if (Array.isArray(raw.books)) s.books = raw.books.filter(function (b) { return b && b.id }).map(function (b) {
    return { id: String(b.id), name: String(b.name || '未命名词书'), keys: Array.isArray(b.keys) ? b.keys.slice() : [] }
  })
  if (raw.words && typeof raw.words === 'object') s.words = raw.words
  if (raw.days && typeof raw.days === 'object') s.days = raw.days
  if (raw.plan && DAILY_CHOICES.indexOf(Number(raw.plan.daily)) >= 0) s.plan.daily = Number(raw.plan.daily)
  s.cur = s.books.some(function (b) { return b.id === raw.cur }) ? raw.cur : (s.books[0] ? s.books[0].id : '')
  return s
}

function clone(state) {
  return JSON.parse(JSON.stringify(normalize(state)))
}

/** 词的 key：小写、去掉多余空格和弯引号 */
function keyOf(text) {
  return String(text || '').toLowerCase().replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim()
}

function day(state, today) {
  return Object.assign({ learned: 0, reviewed: 0, extra: 0 }, state.days[today] || {})
}

function bumpDay(state, today, field, n) {
  const d = day(state, today)
  d[field] = (d[field] || 0) + (n === undefined ? 1 : n)
  state.days[today] = d
}

// ---------------- 词书 ----------------
function findBook(state, id) {
  return state.books.filter(function (b) { return b.id === id })[0] || null
}

function currentBook(state) {
  const s = normalize(state)
  return findBook(s, s.cur)
}

function addBook(prev, name, id) {
  const state = clone(prev)
  const book = { id: String(id || ('b' + Date.now().toString(36))), name: String(name || '').trim() || '我的词书', keys: [] }
  state.books.push(book)
  if (!state.cur) state.cur = book.id
  return { state: state, id: book.id }
}

function renameBook(prev, id, name) {
  const state = clone(prev)
  const b = findBook(state, id)
  if (b && String(name || '').trim()) b.name = String(name).trim()
  return state
}

/** 删词书：只在这本书里的词一起删掉（连进度）；别的书里还有的词留着 */
function removeBook(prev, id) {
  const state = clone(prev)
  const book = findBook(state, id)
  if (!book) return state
  state.books = state.books.filter(function (b) { return b.id !== id })
  book.keys.forEach(function (k) {
    if (!state.books.some(function (b) { return b.keys.indexOf(k) >= 0 })) delete state.words[k]
  })
  if (state.cur === id) state.cur = state.books[0] ? state.books[0].id : ''
  return state
}

function setCurrent(prev, id) {
  const state = clone(prev)
  if (findBook(state, id)) state.cur = id
  return state
}

function setDaily(prev, n) {
  const state = clone(prev)
  if (DAILY_CHOICES.indexOf(Number(n)) >= 0) state.plan.daily = Number(n)
  return state
}

// ---------------- 加词 ----------------
/**
 * 把粘贴的一大段拆成一个个词。每行一个，下面几种都认：
 *   abandon
 *   abandon 放弃
 *   abandon  v. 放弃，抛弃
 *   give up：放弃
 *   look forward to - 期待
 *   abandon, absorb, accuse      （一行好几个词，用逗号隔开，只有英文时）
 * 返回 [{ text, meaning }]，同一段里重复的只留第一个。
 */
function parseLines(text) {
  const out = []
  const seen = {}
  function push(t, m) {
    const word = String(t || '').replace(/^[\s\d.、)）-]+/, '').replace(/[\s:：,，;；\-–—]+$/, '').trim()
    if (!/[A-Za-z]/.test(word) || word.length > 60) return
    const k = keyOf(word)
    if (seen[k]) return
    seen[k] = true
    out.push({ text: word, meaning: String(m || '').replace(/^[\s:：\-–—|]+/, '').trim() })
  }
  String(text || '').split(/\r?\n/).forEach(function (line) {
    // 去掉行首编号：1. / 2、 / 3)
    const l = line.trim().replace(/^\d+\s*[.、)）]\s*/, '')
    if (!l) return
    // 一行全是英文、用逗号隔开：一行好几个词
    if (!/[^\x00-\x7F]/.test(l) && /[,，;；]/.test(l)) {
      l.split(/[,，;；]/).forEach(function (p) { push(p, '') })
      return
    }
    // 开头的英文部分是单词 / 短语，后面的是释义
    const m = l.match(/^([A-Za-z][A-Za-z'’ .\-]*?)(?=\s*(?:[:：\t|]|\s-\s|\s+(?:[a-z]{1,4}\.\s*)?[^\x00-\x7F]|$))(.*)$/)
    if (m) push(m[1], m[2])
    else push(l, '')
  })
  return out
}

/**
 * 往词书里加词。items：[{ text, meaning?, phonetic?, example?, exampleZh? }]
 * 已经在这本书里的跳过；在别的书里有的，直接把它放进这本书（进度不变）。
 * 返回 { state, added: [key], dup: [text] }
 */
function addWords(prev, bookId, items, today) {
  const state = clone(prev)
  const book = findBook(state, bookId)
  const added = []
  const dup = []
  if (!book) return { state: state, added: added, dup: dup }
  ;(items || []).forEach(function (it) {
    const text = String((it && it.text) || '').trim()
    const k = keyOf(text)
    if (!k) return
    if (book.keys.indexOf(k) >= 0) { dup.push(text); return }
    if (!state.words[k]) {
      state.words[k] = {
        key: k, text: text,
        phonetic: String(it.phonetic || ''), meaning: String(it.meaning || ''),
        example: String(it.example || ''), exampleZh: String(it.exampleZh || ''),
        added: today, status: 'new', stage: 0, due: '', reps: 0, lapses: 0, last: '', learnedOn: '',
        fav: false, hard: false
      }
    }
    book.keys.push(k)
    added.push(k)
  })
  return { state: state, added: added, dup: dup }
}

/** 改词的内容（音标、释义、例句）；只改给了的字段 */
function updateWord(prev, key, fields) {
  const state = clone(prev)
  const w = state.words[key]
  if (!w) return state
  ;['phonetic', 'meaning', 'example', 'exampleZh'].forEach(function (f) {
    if (fields && fields[f] !== undefined) w[f] = String(fields[f] || '')
  })
  if (fields && fields.text && keyOf(fields.text) === key) w.text = String(fields.text).trim()
  return state
}

/** 自动查词的结果补进去：只补空着的字段，不覆盖自己写的 */
function fillWords(prev, items) {
  const state = clone(prev)
  ;(items || []).forEach(function (it) {
    const w = state.words[keyOf(it && it.word)]
    if (!w) return
    if (!w.phonetic && it.phonetic) w.phonetic = it.phonetic
    if (!w.meaning && it.meaning) w.meaning = it.meaning
  })
  return state
}

/** 缺音标或释义的词（要去云端查） */
function needLookup(state, keys) {
  const s = normalize(state)
  return (keys || Object.keys(s.words)).filter(function (k) {
    const w = s.words[k]
    return w && (!w.meaning || (!w.phonetic && !isPhrase(w.text)))
  })
}

/** 短语（give up）词典里大多没音标，不算缺 */
function isPhrase(text) {
  return /\s/.test(String(text || '').trim())
}

/** 从词书里删一个词；别的书里没有它了，进度一起删 */
function removeWord(prev, bookId, key) {
  const state = clone(prev)
  const book = findBook(state, bookId)
  if (!book) return state
  book.keys = book.keys.filter(function (k) { return k !== key })
  if (!state.books.some(function (b) { return b.keys.indexOf(key) >= 0 })) delete state.words[key]
  return state
}

// ---------------- 学和复习 ----------------
function bookWords(state, bookId) {
  const s = normalize(state)
  const book = findBook(s, bookId || s.cur)
  if (!book) return []
  return book.keys.map(function (k) { return s.words[k] }).filter(Boolean)
}

/** 今天还要新学几个 */
function newLeft(state, today) {
  const s = normalize(state)
  const d = day(s, today)
  return Math.max(0, s.plan.daily + (d.extra || 0) - d.learned)
}

/** 今天要新学的词（当前词书里还没学的，按加入顺序） */
function newQueue(state, today, limit) {
  const n = limit === undefined ? newLeft(state, today) : limit
  return bookWords(state).filter(function (w) { return w.status === 'new' }).slice(0, n)
}

/** 再学一组：今天的新学目标加一组 */
function moreNew(prev, today) {
  const state = clone(prev)
  bumpDay(state, today, 'extra', state.plan.daily)
  return state
}

function isMastered(w) {
  return w.status === 'learning' && w.stage >= MASTERED
}

/** 今天该复习的（所有词书的词都算，换词书不耽误复习）：先到期的、档位低的排前面 */
function dueQueue(state, today) {
  const s = normalize(state)
  return Object.keys(s.words).map(function (k) { return s.words[k] }).filter(function (w) {
    return w.status === 'learning' && !isMastered(w) && w.due && w.due <= today
  }).sort(function (a, b) {
    if (a.due !== b.due) return a.due < b.due ? -1 : 1
    return a.stage - b.stage
  })
}

/** 一个新词学完了。mistakes：这一轮错了几次，错过的进生词本 */
function finishLearn(prev, key, today, mistakes) {
  const state = clone(prev)
  const w = state.words[key]
  if (!w || w.status !== 'new') return state
  w.status = 'learning'
  w.stage = 0
  w.due = addDays(today, 1)
  w.learnedOn = today
  w.last = today
  if (mistakes > 0) w.hard = true
  bumpDay(state, today, 'learned')
  return state
}

/**
 * 复习打分。g：know | vague | forget。
 * 同一天第二次打分（本轮补考）只改到期日，不重复升档。
 */
function grade(prev, key, g, today) {
  const state = clone(prev)
  const w = state.words[key]
  if (!w || w.status !== 'learning') return state
  const again = w.last === today && w.reps > 0 && w.lastGrade !== undefined
  if (g === 'know') {
    if (!again) {
      const gap = INTERVALS[Math.min(w.stage, INTERVALS.length - 1)]
      w.stage += 1
      w.due = w.stage >= MASTERED ? addDays(today, 365) : addDays(today, gap)
    }
  } else if (g === 'vague') {
    if (!again) w.stage = Math.max(0, w.stage - 1)
    w.due = addDays(today, 1)
  } else {
    if (!again) w.lapses += 1
    w.stage = 0
    w.due = addDays(today, 1)
    w.hard = true
  }
  if (!again) {
    w.reps += 1
    bumpDay(state, today, 'reviewed')
  }
  w.last = today
  w.lastGrade = g
  return state
}

/** 标成熟词：不背了。再点一次取消，回到没学 / 学习中 */
function setKnown(prev, key, known) {
  const state = clone(prev)
  const w = state.words[key]
  if (!w) return state
  if (known) {
    w.status = 'known'
  } else if (w.status === 'known') {
    w.status = w.learnedOn ? 'learning' : 'new'
    if (w.status === 'learning' && !w.due) w.due = w.learnedOn
  }
  return state
}

function toggle(prev, key, field) {
  const state = clone(prev)
  const w = state.words[key]
  if (w && (field === 'fav' || field === 'hard')) w[field] = !w[field]
  return state
}

/** 收藏 / 生词 / 熟词 / 已学 / 已掌握 的词表 */
function list(state, type) {
  const s = normalize(state)
  const all = Object.keys(s.words).map(function (k) { return s.words[k] })
  const pick = {
    fav: function (w) { return w.fav },
    hard: function (w) { return w.hard && w.status !== 'known' },
    known: function (w) { return w.status === 'known' },
    learned: function (w) { return w.status === 'learning' },
    mastered: isMastered
  }[type]
  return pick ? all.filter(pick) : []
}

/** 首页的数字 */
function progress(state, today) {
  const s = normalize(state)
  const words = bookWords(s)
  const d = day(s, today)
  const learned = words.filter(function (w) { return w.status === 'learning' }).length
  const known = words.filter(function (w) { return w.status === 'known' }).length
  const left = words.filter(function (w) { return w.status === 'new' }).length
  const needNew = Math.min(newLeft(s, today), left)
  return {
    total: words.length,
    learned: learned,
    known: known,
    left: left,
    mastered: words.filter(isMastered).length,
    percent: words.length ? Math.round((learned + known) / words.length * 100) : 0,
    newToday: d.learned,
    reviewedToday: d.reviewed,
    needNew: needNew,
    needReview: dueQueue(s, today).length,
    daysLeft: left ? Math.ceil(left / s.plan.daily) : 0,
    daily: s.plan.daily,
    fav: list(s, 'fav').length,
    hard: list(s, 'hard').length,
    knownAll: list(s, 'known').length
  }
}

// ---------------- 出题 ----------------
function shuffle(arr, rand) {
  const r = rand || Math.random
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    const t = a[i]
    a[i] = a[j]
    a[j] = t
  }
  return a
}

/** 释义只取第一行，太长截一下，选项里好看 */
function shortMeaning(meaning) {
  const first = String(meaning || '').split('\n')[0].trim()
  return first.length > 24 ? first.slice(0, 24) + '…' : first
}

/**
 * 四选一的选项：正确的 + 三个干扰。干扰优先从同一本词书里挑，不够再从所有词里挑。
 * 返回 [{ key, text, meaning, right }]，最少 2 个（词太少就少几个选项）
 */
function options(state, key, rand) {
  const s = normalize(state)
  const w = s.words[key]
  if (!w) return []
  const used = {}
  used[keyOf(w.text)] = true
  used['m:' + shortMeaning(w.meaning)] = true
  const pool = []
  function take(list) {
    shuffle(list, rand).forEach(function (o) {
      if (pool.length >= 3 || !o || !o.meaning) return
      const k1 = keyOf(o.text)
      const k2 = 'm:' + shortMeaning(o.meaning)
      if (used[k1] || used[k2]) return
      used[k1] = used[k2] = true
      pool.push(o)
    })
  }
  take(bookWords(s).filter(function (o) { return o.key !== key }))
  if (pool.length < 3) take(Object.keys(s.words).map(function (k) { return s.words[k] }))
  const opts = [w].concat(pool).map(function (o) {
    return { key: o.key, text: o.text, meaning: shortMeaning(o.meaning), right: o.key === key }
  })
  return shuffle(opts, rand)
}

/** 字母题：把词里的字母打乱（空格、撇号、连字符不出，原位置留着） */
function letterTiles(text, rand) {
  const letters = String(text || '').split('').filter(function (c) { return /[A-Za-z]/.test(c) })
  let tiles = shuffle(letters.map(function (c, i) { return { c: c.toLowerCase(), i: i } }), rand)
  // 别正好打乱成原样
  if (letters.length > 2 && tiles.every(function (t, i) { return t.i === i })) tiles = tiles.slice(1).concat(tiles.slice(0, 1))
  return tiles.map(function (t, k) { return { id: k, c: t.c } })
}

/** 字母题的格子：每个字母一个空位，空格 / 连字符原样显示 */
function letterSlots(text) {
  return String(text || '').split('').map(function (c) {
    return /[A-Za-z]/.test(c) ? { blank: true } : { blank: false, c: c }
  })
}

module.exports = {
  INTERVALS: INTERVALS, MASTERED: MASTERED, DAILY_CHOICES: DAILY_CHOICES,
  dayKey: dayKey, addDays: addDays,
  emptyState: emptyState, normalize: normalize, keyOf: keyOf,
  currentBook: currentBook, findBook: findBook, addBook: addBook, renameBook: renameBook, removeBook: removeBook, setCurrent: setCurrent, setDaily: setDaily,
  parseLines: parseLines, addWords: addWords, updateWord: updateWord, fillWords: fillWords, needLookup: needLookup, removeWord: removeWord,
  bookWords: bookWords, newLeft: newLeft, newQueue: newQueue, moreNew: moreNew, dueQueue: dueQueue,
  finishLearn: finishLearn, grade: grade, setKnown: setKnown, toggle: toggle, list: list, isMastered: isMastered,
  progress: progress, options: options, shortMeaning: shortMeaning, letterTiles: letterTiles, letterSlots: letterSlots, shuffle: shuffle
}
