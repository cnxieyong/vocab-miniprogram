/**
 * 跟读版背单词：单词写法（résumé）、记忆曲线、出题、旧数据迁移。
 * 用法：node tests/words.test.js
 */
const v = require('../utils/words')

let pass = 0
let fail = 0
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS  ' + name) } else { fail++; console.log('  FAIL  ' + name + (detail === undefined ? '' : '   >> ' + JSON.stringify(detail))) }
}
function seq(n) { let x = n; return function () { x = (x * 9301 + 49297) % 233280; return x / 233280 } }

const D = '2026-12-16'

// ---------------- 单词写法 ----------------
check('résumé. 查词用 resume', v.fold('résumé.') === 'resume', v.fold('résumé.'))
check('Résumé 原样显示去掉标点', v.surface('“Résumé.”') === 'Résumé', v.surface('“Résumé.”'))
check('café / naïve / façade', v.fold('café') === 'cafe' && v.fold('naïve,') === 'naive' && v.fold('Façade') === 'facade')
check('弯引号缩写', v.fold('don’t') === "don't" && v.surface('don’t,') === "don't")
check('连字符词保留', v.fold('well-known.') === 'well-known')
check('纯标点返回空', v.fold('—') === '' && v.surface('...') === '')
check('普通词不变', v.fold('Update') === 'update' && v.surface('mine.') === 'mine')

// ---------------- 旧数据迁移 ----------------
const old = [
  { w: 'rsum', ph: '', m: '', e: 'Update your résumé.', at: 1, due: D, step: 0 },
  { w: 'apple', m: 'n. 苹果', at: 2, due: '2026-12-20', step: 3 },
  { w: 'apple', m: '重复', at: 3 },
  { w: '', m: '坏的' }
]
let list = v.tidyAll(old, D)
check('坏数据和重复的去掉', list.length === 2, list)
check('旧版存成 rsum 的词从原句找回 résumé', list[0].w === 'resume' && list[0].t === 'résumé', list[0])
check('原句里也找不回就保持原样', v.tidy({ w: 'rsum' }, D).w === 'rsum')
check('step 0 没背过 = 新词', v.isNew(list[0]))
check('背过的旧进度保留', list[1].learned && list[1].step === 3 && list[1].due === '2026-12-20')
check('带原样 t 的重新算 w', v.tidy({ w: 'rsum', t: 'résumé' }, D).w === 'resume')

// ---------------- 记忆曲线 ----------------
let x = { w: 'resume', t: 'résumé', m: 'n. 简历', at: 1, step: 0, reps: 0, lapses: 0 }
check('新加的词是新词', v.isNew(x) && v.stageText(x, D) === '新词，还没背')
x = v.learn(x, D, 0)
check('学完明天复习', x.learned === D && x.due === '2026-12-17' && x.step === 0)
check('学完当天不用复习', v.dueList([x], D).length === 0 && v.dueList([x], '2026-12-17').length === 1)
let t = '2026-12-17'
x = v.grade(x, t, 0)
check('全对：第 1 档，间隔 1 天', x.step === 1 && x.due === '2026-12-18', x)
t = '2026-12-18'; x = v.grade(x, t, 0)
check('再全对：间隔 2 天', x.step === 2 && x.due === '2026-12-20', x)
const same = v.grade(x, t, 0)
check('同一天再答一次不重复升档', same.step === 2 && same.due === '2026-12-20', same)
t = '2026-12-20'; x = v.grade(x, t, 1)
check('错一次：退一档，明天再来', x.step === 1 && x.due === '2026-12-21', x)
t = '2026-12-21'; x = v.grade(x, t, 3)
check('错两次以上：回到第一档，记成答错过', x.step === 0 && x.due === '2026-12-22' && x.lapses === 1 && x.hard, x)
let y = Object.assign({}, x)
let day = '2026-12-22'
for (let k = 0; k < 7; k++) { y = v.grade(y, day, 0); day = y.due }
check('连续 7 轮全对 = 已掌握', v.isMastered(y) && v.stageText(y, D) === '已掌握', y)
check('已掌握不再出现在复习里', v.dueList([y], '2030-01-01').length === 0)
check('熟词不背', v.dueList([v.setKnown(x, true, D)], '2030-01-01').length === 0 && v.newList([v.setKnown({ w: 'a' }, true, D)]).length === 0)

// ---------------- 每天新学几个 ----------------
const many = []
for (let i = 0; i < 25; i++) many.push({ w: 'w' + i, m: '意思' + i, at: i })
check('每天 10 个，今天学了 3 个还剩 7 个', v.newLeftToday(many, 10, 3, 0) === 7)
check('再学一组', v.newLeftToday(many, 10, 10, 10) === 10)
check('新词不够就是剩下的', v.newLeftToday(many.slice(0, 4), 10, 0, 0) === 4)
check('先加的先学', v.newList(many)[0].w === 'w0')

// ---------------- 图 / 数字 ----------------
const mixed = [
  { w: 'a', at: 1 },
  v.learn({ w: 'b', step: 0, reps: 0, lapses: 0 }, '2026-12-15', 0),
  Object.assign(v.learn({ w: 'c', step: 0, reps: 0, lapses: 0 }, D, 0), { step: 2, due: '2026-12-19' }),
  Object.assign(v.learn({ w: 'd', step: 0, reps: 0, lapses: 0 }, D, 0), { step: 7 })
]
const c = v.curve(mixed, D)
check('曲线：新词 1、第 1 档 1、第 3 档 1、掌握 1', c.ladder[0].n === 1 && c.ladder[1].n === 1 && c.ladder[3].n === 1 && c.ladder[8].n === 1, c.ladder)
check('未来 7 天：今天 1、12-19 1', c.week[0].n === 1 && c.week[3].n === 1 && c.week[0].t === '今天', c.week)
const sm = v.summary(mixed, D, 10, { learned: 2 })
check('首页数字', sm.total === 4 && sm.newN === 1 && sm.due === 1 && sm.mastered === 1 && sm.newToday === 1, sm)

// ---------------- 出题 ----------------
const pool = [
  { w: 'resume', t: 'résumé', m: 'n. 简历；摘要' },
  { w: 'apple', m: 'n. 苹果' },
  { w: 'pear', m: 'n. 梨' },
  { w: 'pear2', m: 'n. 梨' },
  { w: 'kiwi', m: '' },
  { w: 'plum', m: 'n. 李子' }
]
const opts = v.options(pool, pool[0], seq(3))
check('四选一：4 个选项、只有一个对', opts.length === 4 && opts.filter(o => o.right).length === 1, opts)
check('选项意思不重复、没有空意思', new Set(opts.map(o => o.m)).size === 4)
check('选项显示原样', opts.find(o => o.right).t === 'résumé')
check('没意思的词出不了选择题', v.options(pool, pool[4]).length === 0)
check('只有自己一个词出不了选择题', v.options([pool[0]], pool[0]).length === 0)
check('原句挖空（带重音也认）', v.cloze('Update your résumé.', pool[0]) === 'Update your ____.', v.cloze('Update your résumé.', pool[0]))
check('原句里没有这个词就不挖', v.cloze('Hello there', pool[0]) === '')
check('导出文字', v.exportText([{ t: 'résumé', ph: '/ˈrezəmeɪ/', m: 'n. 简历\\n摘要', e: 'Update your résumé.' }]).indexOf('résumé  /ˈrezəmeɪ/\n   n. 简历；摘要') > 0)

console.log('\nwords: ' + pass + ' passed, ' + fail + ' failed')
if (fail) process.exit(1)
