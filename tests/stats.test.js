/**
 * 学习统计：加数、计时上限、7 天柱状图、正确率、时间格式、页面计时包装。
 * 用法：node tests/stats.test.js
 */
const stats = require('../utils/stats')

let pass = 0
let fail = 0
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS  ' + name) } else { fail++; console.log('  FAIL  ' + name + (detail === undefined ? '' : '   >> ' + JSON.stringify(detail))) }
}

const T = '2026-11-26'

// 加数
let s = stats.emptyState()
s = stats.bump(s, T, { sec: 300, q: 3, qr: 2 })
s = stats.bump(s, T, { sec: 120, q: 1, qr: 1, nope: 9 })
check('同一天累加', s.days[T].sec === 420 && s.days[T].q === 4 && s.days[T].qr === 3, s.days[T])
check('不认识的字段不存', s.days[T].nope === undefined)
check('bump 不改原来的对象', stats.bump(s, T, { q: 1 }) !== s && s.days[T].q === 4)
check('老数据 / 坏数据也能用', stats.normalize(null).days && stats.normalize('x').days && stats.normalize({ days: { a: 1 } }).days.a === 1)

// 计时
check('不到 2 秒不算（误点）', stats.clampSeconds(1.4) === 0)
check('正常时间照算', stats.clampSeconds(95.6) === 96)
check('一段最多算 20 分钟（手机放着没动）', stats.clampSeconds(3 * 3600) === stats.MAX_SEGMENT)

// 时间格式
check('0 秒', stats.formatTime(0) === '0 分钟')
check('不到 1 分钟', stats.formatTime(40) === '不到 1 分钟')
check('分钟', stats.formatTime(12 * 60 + 5) === '12 分钟')
check('整小时', stats.formatTime(3600) === '1 小时')
check('小时加分', stats.formatTime(3900) === '1 小时 5 分')

// 汇总
s = stats.emptyState()
s = stats.bump(s, '2026-11-20', { sec: 600, nl: 6, sp: 2, sps: 170 })   // 6 天前
s = stats.bump(s, '2026-11-25', { sec: 1200, rv: 5 })
s = stats.bump(s, T, { sec: 300, q: 4, qr: 3 })
s = stats.bump(s, '2026-11-10', { sec: 900 })                                     // 超过 7 天
const sum = stats.summary(s, T)
check('今天分钟数', sum.todayMin === 5 && sum.todayText === '5 分钟', sum.todayText)
check('最近 7 天只算 7 天内的', sum.weekText === '35 分钟', sum.weekText)
check('累计全部', sum.totalText === '50 分钟', sum.totalText)
check('学习天数', sum.activeDays === 4, sum.activeDays)
check('平均每天', sum.avgText === '12 分钟', sum.avgText)
check('7 根柱子，最后一根是今天', sum.week.length === 7 && sum.week[6].isToday && sum.week[6].label === '今天' && sum.week[6].key === T)
check('第一根是 6 天前', sum.week[0].key === '2026-11-20' && sum.week[0].label === '周五', sum.week[0])
check('最高那天 100%，没学的是 0', sum.week[5].h === 100 && sum.week[1].h === 0 && sum.week[6].h === 25, sum.week.map((w) => w.h))
check('学得很少也露个头', stats.summary(stats.bump(stats.bump(stats.emptyState(), T, { sec: 3 }), '2026-11-25', { sec: 3000 }), T).week[6].h === 4)
check('日期写成 11月26日', sum.week[6].date === '11月26日')
check('单词题正确率', sum.wordRate === 75)
check('跟读平均分', sum.speakAvg === 85)
check('没做过的是 null（页面显示 —）', stats.summary(stats.emptyState(), T).wordRate === null && stats.summary(stats.emptyState(), T).speakAvg === null)
check('跨月份也对', stats.summary(stats.emptyState(), '2026-12-02').week[0].key === '2026-11-26')

// 页面计时包装：保留页面自己的生命周期
const calls = []
const def = stats.track({ onShow() { calls.push('show') }, onUnload() { calls.push('unload') }, other() {} })
check('onShow / onHide / onUnload 都包上了', typeof def.onShow === 'function' && typeof def.onHide === 'function' && typeof def.onUnload === 'function')
const store = {}
global.wx = { getStorageSync: (k) => store[k], setStorageSync: (k, v) => { store[k] = v } }
const page = {}
def.onShow.call(page)
check('进页面开始计时，原来的 onShow 照样执行', page.clockAt > 0 && calls[0] === 'show')
page.clockAt = Date.now() - 65 * 1000
def.onHide.call(page)
check('离开页面记进今天', (stats.load().days[require('../utils/vocab').dayKey()] || {}).sec === 65, stats.load())
def.onUnload.call(page)
check('已经停了再关页面不重复算', (stats.load().days[require('../utils/vocab').dayKey()] || {}).sec === 65 && calls[1] === 'unload')

console.log('stats: ' + pass + ' passed, ' + fail + ' failed')
process.exit(fail ? 1 : 0)
