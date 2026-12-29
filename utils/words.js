/**
 * 跟读版背单词的规则（纯计算，不碰 wx，node 能直接测：node tests/words.test.js）。
 *
 * 生词本里一个词：
 *   { w: 查词用的写法（résumé → resume）, t: 字幕里的原样（résumé）, ph, m, e: 原句, from: 材料名,
 *     at: 加入时间, step: 连续答对几轮, due: 'YYYY-MM-DD' 下次复习, last: 上次背的日子,
 *     learned: 第一次学完的日子（没有 = 还没学）, reps, lapses, known: 熟词不背了, hard: 答错过 }
 *
 * 记忆曲线（艾宾浩斯式，和早先背单词版一样）：
 *   新词学完 → 明天第一次复习；之后每次「全对」就按 1 → 2 → 4 → 7 → 15 → 30 → 60 天往后排，
 *   「错一次」退一档明天再来，「错两次以上」回到第一档明天再来。连续答对 7 轮算「已掌握」。
 */
const INTERVALS = [1, 2, 4, 7, 15, 30, 60]
const MASTERED = INTERVALS.length
const DAILY_CHOICES = [5, 10, 15, 20, 30]
const DEFAULT_DAILY = 10

// ---------------- 单词写法 ----------------
// String.prototype.normalize 老手机可能没有：常见带重音的字母手写一份
const ACCENTS = {
  a: 'àáâãäåāăą', c: 'çćĉċč', e: 'èéêëēĕėęě', i: 'ìíîïĩīĭįı', n: 'ñńņňŉ', o: 'òóôõöøōŏő',
  u: 'ùúûüũūŭůűų', y: 'ýÿŷ', s: 'śŝşš', z: 'źżž', g: 'ĝğġģ', l: 'ĺļľŀł', r: 'ŕŗř', t: 'ţťŧ', d: 'ďđ'
}
const FOLD = {}
Object.keys(ACCENTS).forEach(function (base) { ACCENTS[base].split('').forEach(function (c) { FOLD[c] = base }) })
FOLD['æ'] = 'ae'; FOLD['œ'] = 'oe'; FOLD['ß'] = 'ss'

/** 去掉重音：résumé → resume（先转小写） */
function plain(s) {
  let t = String(s || '').toLowerCase()
  if (t.normalize) t = t.normalize('NFD').replace(/[̀-ͯ]/g, '')
  return t.replace(/[^\x00-\x7f]/g, function (c) { return FOLD[c] !== undefined ? FOLD[c] : c })
}

/** 单词 → 查词 / 生词本用的写法：小写、去重音、去标点。résumé. → resume */
function fold(w) {
  return plain(String(w || '').replace(/[’‘]/g, "'")).replace(/[^a-z'-]/g, '').replace(/^['-]+|['-]+$/g, '')
}

// 拉丁字母（含带重音的）
const LETTER = 'A-Za-zÀ-ÖØ-öø-ɏ'
const SURFACE = new RegExp('^[^' + LETTER + '0-9]*([' + LETTER + "0-9][" + LETTER + "0-9'’-]*[" + LETTER + '0-9]|[' + LETTER + '0-9])')

/** 字幕里的词去掉前后标点，保留原样给人看：“Résumé.” → Résumé */
function surface(w) {
  const m = String(w || '').match(SURFACE)
  return m ? m[1].replace(/[’‘]/g, "'") : ''
}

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
/** 12-20 → 12月20日 */
function md(key) { const p = String(key).split('-'); return +p[1] + '月' + +p[2] + '日' }

// ---------------- 状态 ----------------
/**
 * 旧数据整理成新格式：2.3.x 的生词本只有 { w, ph, m, e, from, at, due, step }，
 * step 0 又没背过的当成新词；背过的（step ≥ 1）进度原样保留（旧间隔 1/2/4/7/15/30 天和新的一样，只是多了 60 天一档）。
 * w 也重新算一遍（旧版 résumé 存成了 rsum）。
 */
function tidy(x, today) {
  if (!x || !x.w) return null
  const y = Object.assign({}, x)
  if (!y.t && y.e) {
    // 旧版把带重音的字母删掉了（résumé 存成 rsum）：从原句里找回原样
    String(y.e).split(/\s+/).some(function (tok) {
      const oldKey = String(tok).toLowerCase().replace(/[’‘]/g, "'").replace(/[^a-z'-]/g, '').replace(/^['-]+|['-]+$/g, '')
      if (oldKey === y.w && fold(tok) !== y.w) { y.t = surface(tok); return true }
      return false
    })
  }
  y.t = y.t || y.w
  const k = fold(y.t) || fold(y.w)
  if (!k) return null
  y.w = k
  y.step = Math.max(0, Math.min(MASTERED, Number(y.step) || 0))
  y.reps = Number(y.reps) || 0
  y.lapses = Number(y.lapses) || 0
  if (!y.learned && (y.step > 0 || y.reps > 0 || y.last)) y.learned = y.last || y.due || today
  if (y.learned && !y.due) y.due = today
  return y
}

function tidyAll(list, today) {
  const seen = {}
  const out = []
  ;(list || []).forEach(function (x) {
    const y = tidy(x, today)
    if (!y || seen[y.w]) return
    seen[y.w] = true
    out.push(y)
  })
  return out
}

function isNew(x) { return !x.known && !x.learned }
function isMastered(x) { return !!x.learned && !x.known && x.step >= MASTERED }
function isLearning(x) { return !!x.learned && !x.known && x.step < MASTERED }

/** 今天该复习的：到期早的、档位低的排前面 */
function dueList(list, today) {
  return (list || []).filter(function (x) { return isLearning(x) && (x.due || today) <= today })
    .sort(function (a, b) {
      if ((a.due || '') !== (b.due || '')) return (a.due || '') < (b.due || '') ? -1 : 1
      return a.step - b.step
    })
}

/** 还没学的新词：先加的先学 */
function newList(list) {
  return (list || []).filter(isNew).sort(function (a, b) { return (a.at || 0) - (b.at || 0) })
}

/** 今天还能学几个新词（每天计划 daily 个，learnedToday 已经学了几个，extra 是「再学一组」加的） */
function newLeftToday(list, daily, learnedToday, extra) {
  const quota = Math.max(0, (daily || DEFAULT_DAILY) + (extra || 0) - (learnedToday || 0))
  return Math.min(quota, newList(list).length)
}

/** 新词学完：明天第一次复习。mistakes > 0 记成「答错过」 */
function learn(x, today, mistakes) {
  const y = Object.assign({}, x)
  y.learned = today
  y.step = 0
  y.due = addDays(today, 1)
  y.last = today
  if (mistakes > 0) y.hard = true
  return y
}

/** 复习打分。mistakes：这一轮错了几次 → 0 认识、1 模糊、2+ 忘了 */
function grade(x, today, mistakes) {
  const y = Object.assign({}, x)
  const again = y.last === today && y.reps > 0 && y.lastG !== undefined
  const g = mistakes <= 0 ? 'know' : mistakes === 1 ? 'vague' : 'forget'
  if (g === 'know') {
    if (!again) {
      const gap = INTERVALS[Math.min(y.step, INTERVALS.length - 1)]
      y.step = y.step + 1
      y.due = y.step >= MASTERED ? addDays(today, 365) : addDays(today, gap)
    }
  } else if (g === 'vague') {
    if (!again) y.step = Math.max(0, y.step - 1)
    y.due = addDays(today, 1)
  } else {
    if (!again) y.lapses += 1
    y.step = 0
    y.due = addDays(today, 1)
    y.hard = true
  }
  if (!again) y.reps += 1
  y.last = today
  y.lastG = g
  return y
}

/** 标成熟词（不背了）/ 取消 */
function setKnown(x, known, today) {
  const y = Object.assign({}, x)
  y.known = !!known
  if (!known && y.learned && !y.due) y.due = today
  return y
}

/** 这个词现在在记忆曲线的哪一步，给人看的字 */
function stageText(x, today) {
  if (x.known) return '熟词'
  if (!x.learned) return '新词，还没背'
  if (x.step >= MASTERED) return '已掌握'
  const due = x.due || today
  return '第 ' + (x.step + 1) + ' 轮 · ' + (due <= today ? '今天复习' : md(due) + '复习')
}

/**
 * 记忆曲线图：
 *   ladder：每一档有几个词（新词、1 天、2 天……60 天、已掌握）
 *   week：今天起 7 天每天要复习几个（今天含过期没复习的）
 */
function curve(list, today) {
  const ladder = [{ k: 'new', t: '新词', n: 0 }]
    .concat(INTERVALS.map(function (d, i) { return { k: 's' + i, t: d + '天', n: 0 } }))
    .concat([{ k: 'done', t: '掌握', n: 0 }])
  const week = []
  for (let i = 0; i < 7; i++) {
    const d = addDays(today, i)
    week.push({ d: d, t: i === 0 ? '今天' : i === 1 ? '明天' : md(d).replace(/^\d+月/, '') , n: 0 })
  }
  const end = week[6].d
  ;(list || []).forEach(function (x) {
    if (x.known) return
    if (isNew(x)) ladder[0].n++
    else if (isMastered(x)) ladder[ladder.length - 1].n++
    else {
      ladder[1 + x.step].n++
      const due = x.due || today
      if (due <= today) week[0].n++
      else if (due <= end) week.find(function (w) { return w.d === due }).n++
    }
  })
  const top = Math.max(1, Math.max.apply(null, ladder.map(function (l) { return l.n })))
  const wtop = Math.max(1, Math.max.apply(null, week.map(function (w) { return w.n })))
  ladder.forEach(function (l) { l.h = l.n ? Math.max(8, Math.round(l.n / top * 100)) : 0 })
  week.forEach(function (w) { w.h = w.n ? Math.max(8, Math.round(w.n / wtop * 100)) : 0 })
  return { ladder: ladder, week: week }
}

/** 首页 / 资料页的数字 */
function summary(list, today, daily, dayLog) {
  const all = list || []
  const d = dayLog || {}
  return {
    total: all.length,
    newN: newList(all).length,
    learning: all.filter(isLearning).length,
    mastered: all.filter(isMastered).length,
    known: all.filter(function (x) { return x.known }).length,
    due: dueList(all, today).length,
    newToday: newLeftToday(all, daily, d.learned, d.extra),
    learnedToday: d.learned || 0,
    reviewedToday: d.reviewed || 0
  }
}

// ---------------- 出题 ----------------
function shuffle(arr, rand) {
  const r = rand || Math.random
  const a = arr.slice()
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1))
    const t = a[i]; a[i] = a[j]; a[j] = t
  }
  return a
}

/** 释义只取第一行，太长截一下 */
function short(m) {
  const first = String(m || '').split(/\n|\\n/)[0].trim()
  return first.length > 22 ? first.slice(0, 22) + '…' : first
}

/** 四选一：正确的 + 最多 3 个别的词（要有意思、意思不重复）。不到 2 个选项返回 [] */
function options(list, x, rand) {
  if (!x || !short(x.m)) return []
  const used = {}
  used[x.w] = true
  used['m:' + short(x.m)] = true
  const pool = []
  shuffle((list || []).filter(function (o) { return o.w !== x.w }), rand).forEach(function (o) {
    if (pool.length >= 3 || !short(o.m)) return
    const k2 = 'm:' + short(o.m)
    if (used[o.w] || used[k2]) return
    used[o.w] = used[k2] = true
    pool.push(o)
  })
  if (!pool.length) return []
  return shuffle([x].concat(pool).map(function (o) {
    return { w: o.w, t: o.t || o.w, m: short(o.m), right: o.w === x.w }
  }), rand)
}

/** 原句挖空：把这个词（不管大小写、重音）换成 ____ */
function cloze(sentence, x) {
  const s = String(sentence || '')
  if (!s || !x) return ''
  let hit = false
  const out = s.split(/(\s+)/).map(function (tok) {
    if (!hit && /\S/.test(tok) && fold(tok) === x.w) {
      hit = true
      const sf = surface(tok)
      const at = tok.indexOf(sf)
      return tok.slice(0, at) + '____' + tok.slice(at + sf.length)
    }
    return tok
  }).join('')
  return hit ? out : ''
}

/** 生词本导出成文字（复制到备忘录 / 发给自己） */
function exportText(list) {
  return (list || []).map(function (x, i) {
    return (i + 1) + '. ' + (x.t || x.w) + (x.ph ? '  /' + String(x.ph).replace(/^\/|\/$/g, '') + '/' : '') +
      (x.m ? '\n   ' + String(x.m).replace(/\\n|\n/g, '；') : '') + (x.e ? '\n   ' + x.e : '')
  }).join('\n')
}

module.exports = {
  INTERVALS: INTERVALS, MASTERED: MASTERED, DAILY_CHOICES: DAILY_CHOICES, DEFAULT_DAILY: DEFAULT_DAILY,
  plain: plain, fold: fold, surface: surface, dayKey: dayKey, addDays: addDays, md: md,
  tidy: tidy, tidyAll: tidyAll, isNew: isNew, isMastered: isMastered, isLearning: isLearning,
  dueList: dueList, newList: newList, newLeftToday: newLeftToday,
  learn: learn, grade: grade, setKnown: setKnown, stageText: stageText, curve: curve, summary: summary,
  shuffle: shuffle, short: short, options: options, cloze: cloze, exportText: exportText
}
