/**
 * 学习统计：每天学了多久、新学几个词、复习几个、答题对了多少、读词得分。只存在手机本机。
 *
 * 存的样子 vb_stats_v1：
 *   { v: 1, days: { '2026-12-03': { sec, nl, rv, q, qr, sp, sps } } }
 *   sec  学习秒数（在学单词、复习、练习页里的时间）
 *   nl   新学了几个词
 *   rv   复习了几个词
 *   q/qr 答了几道题（英义、选英、字母、拼写）/ 答对几道
 *   sp/sps 读词打分次数 / 分数合计（算平均分）
 *
 * 前半部分是纯函数（好测），后半部分读写 wx 缓存。
 */
const vocab = require('./vocab')

const KEY = 'vb_stats_v1'
const FIELDS = ['sec', 'nl', 'rv', 'q', 'qr', 'sp', 'sps']
// 一段计时最多算 20 分钟：手机放着没动的时候别一直算
const MAX_SEGMENT = 20 * 60
const WEEK = ['日', '一', '二', '三', '四', '五', '六']

function emptyState() {
  return { v: 1, days: {} }
}

function normalize(raw) {
  const s = emptyState()
  if (raw && typeof raw === 'object' && raw.days && typeof raw.days === 'object') s.days = raw.days
  return s
}

function emptyDay() {
  const d = {}
  FIELDS.forEach(function (f) { d[f] = 0 })
  return d
}

/** 给某一天加数：bump(state, '2026-11-25', { q: 1, qr: 1 }) */
function bump(prev, day, add) {
  const state = JSON.parse(JSON.stringify(normalize(prev)))
  const d = Object.assign(emptyDay(), state.days[day] || {})
  Object.keys(add || {}).forEach(function (k) {
    if (FIELDS.indexOf(k) < 0) return
    const n = Number(add[k]) || 0
    d[k] = Math.max(0, (Number(d[k]) || 0) + n)
  })
  state.days[day] = d
  return state
}

/** 一段学习时间（秒）：太短（< 2 秒，多半是误点）不算，太长按 20 分钟算 */
function clampSeconds(sec) {
  const s = Math.round(Number(sec) || 0)
  if (s < 2) return 0
  return Math.min(s, MAX_SEGMENT)
}

function addDays(key, n) {
  const p = String(key).split('-').map(Number)
  const d = new Date(p[0], p[1] - 1, p[2])
  d.setDate(d.getDate() + n)
  return vocab.dayKey(d)
}

/** "1 小时 5 分" / "12 分钟" / "不到 1 分钟" / "0 分钟" */
function formatTime(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  if (!s) return '0 分钟'
  if (s < 60) return '不到 1 分钟'
  const m = Math.floor(s / 60)
  if (m < 60) return m + ' 分钟'
  const h = Math.floor(m / 60)
  const r = m % 60
  return h + ' 小时' + (r ? ' ' + r + ' 分' : '')
}

function rate(right, total) {
  return total ? Math.round(right / total * 100) : null
}

/** 汇总给统计页用 */
function summary(prev, today) {
  const state = normalize(prev)
  const keys = Object.keys(state.days)
  const total = emptyDay()
  let activeDays = 0
  keys.forEach(function (k) {
    const d = state.days[k]
    let any = false
    FIELDS.forEach(function (f) {
      const n = Number(d[f]) || 0
      total[f] += n
      if (n) any = true
    })
    if (any) activeDays++
  })
  const week = []
  let weekSec = 0
  for (let i = 6; i >= 0; i--) {
    const key = addDays(today, -i)
    const d = state.days[key] || {}
    const sec = Number(d.sec) || 0
    weekSec += sec
    const p = key.split('-').map(Number)
    const wd = new Date(p[0], p[1] - 1, p[2]).getDay()
    week.push({
      key: key,
      label: i === 0 ? '今天' : '周' + WEEK[wd],
      date: p[1] + '月' + p[2] + '日',
      min: Math.floor(sec / 60),
      sec: sec,
      isToday: i === 0
    })
  }
  const max = Math.max.apply(null, week.map(function (w) { return w.sec }).concat([1]))
  week.forEach(function (w) {
    // 有学就至少露一点头，没学就是 0
    w.h = w.sec ? Math.max(4, Math.round(w.sec / max * 100)) : 0
  })
  const todaySec = Number((state.days[today] || {}).sec) || 0
  return {
    todaySec: todaySec,
    todayText: formatTime(todaySec),
    todayMin: Math.floor(todaySec / 60),
    weekText: formatTime(weekSec),
    totalText: formatTime(total.sec),
    avgText: formatTime(activeDays ? total.sec / activeDays : 0),
    activeDays: activeDays,
    week: week,
    total: total,
    wordRate: rate(total.qr, total.q),
    speakAvg: total.sp ? Math.round(total.sps / total.sp) : null
  }
}

// ---------------- 读写本机缓存 ----------------
function load() {
  try { return normalize(wx.getStorageSync(KEY)) } catch (e) { return emptyState() }
}

function save(state) {
  try { wx.setStorageSync(KEY, state); return true } catch (e) { return false }
}

/** 今天加数：stats.add({ q: 1, qr: 1 }) */
function add(fields) {
  save(bump(load(), vocab.dayKey(), fields))
}

function addTime(sec) {
  const s = clampSeconds(sec)
  if (s) add({ sec: s })
  return s
}

function current() {
  return summary(load(), vocab.dayKey())
}

/**
 * 给页面计时：Page(stats.track({ ... }))。进页面 / 回到前台开始，离开 / 切后台停，记进今天。
 * 不改页面自己的 onShow / onHide / onUnload，只在前面加一步。
 */
function track(def) {
  function start(page) { page.clockAt = Date.now() }
  function stop(page) {
    if (!page.clockAt) return
    addTime((Date.now() - page.clockAt) / 1000)
    page.clockAt = 0
  }
  ;[['onShow', start], ['onHide', stop], ['onUnload', stop]].forEach(function (pair) {
    const orig = def[pair[0]]
    def[pair[0]] = function () {
      pair[1](this)
      if (orig) return orig.apply(this, arguments)
    }
  })
  return def
}

module.exports = {
  KEY: KEY,
  FIELDS: FIELDS,
  MAX_SEGMENT: MAX_SEGMENT,
  emptyState: emptyState,
  normalize: normalize,
  bump: bump,
  clampSeconds: clampSeconds,
  formatTime: formatTime,
  summary: summary,
  load: load,
  add: add,
  addTime: addTime,
  current: current,
  track: track
}
