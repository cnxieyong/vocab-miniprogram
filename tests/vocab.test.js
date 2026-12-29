/**
 * 背单词规则：词书、加词、每天新学、学完进记忆曲线、复习打分、熟词、出题。
 * 用法：node tests/vocab.test.js
 */
const v = require('../utils/vocab')

let pass = 0
let fail = 0
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS  ' + name) } else { fail++; console.log('  FAIL  ' + name + (detail === undefined ? '' : '   >> ' + JSON.stringify(detail))) }
}
function seq(n) { let x = n; return function () { x = (x * 9301 + 49297) % 233280; return x / 233280 } }

const D = '2026-12-03'

// ---------------- 粘贴拆词 ----------------
const parsed = v.parseLines([
  'abandon',
  'absorb 吸收',
  'accuse  v. 指控，控告',
  'give up：放弃',
  'look forward to - 期待',
  'take care of\t照顾',
  '1. dress 连衣裙',
  'apple, banana, cherry',
  'abandon 重复的',
  '',
  '中文行没有英文'
].join('\n'))
const texts = parsed.map((p) => p.text)
check('一行一个词', texts.indexOf('abandon') === 0)
check('词后面跟中文：拆成词和释义', parsed[1].text === 'absorb' && parsed[1].meaning === '吸收', parsed[1])
check('带词性的释义也认', parsed[2].text === 'accuse' && parsed[2].meaning === 'v. 指控，控告', parsed[2])
check('短语 + 冒号', parsed[3].text === 'give up' && parsed[3].meaning === '放弃', parsed[3])
check('短语 + 横杠', parsed[4].text === 'look forward to' && parsed[4].meaning === '期待', parsed[4])
check('短语 + Tab', parsed[5].text === 'take care of' && parsed[5].meaning === '照顾', parsed[5])
check('去掉行首编号', texts.indexOf('dress') >= 0)
check('一行好几个英文词用逗号隔开', ['apple', 'banana', 'cherry'].every((w) => texts.indexOf(w) >= 0))
check('重复的只留一个、没英文的行跳过', texts.filter((t) => t === 'abandon').length === 1 && texts.length === 10, texts)

// ---------------- 词书 ----------------
let s = v.emptyState()
let r = v.addBook(s, '四级', 'b1')
s = r.state
check('建第一本词书就是当前词书', s.cur === 'b1' && v.currentBook(s).name === '四级')
r = v.addWords(s, 'b1', parsed, D)
s = r.state
check('加了 10 个词', r.added.length === 10 && v.bookWords(s).length === 10)
r = v.addWords(s, 'b1', [{ text: 'Abandon' }], D)
check('同一本书里重复的跳过（不分大小写）', r.added.length === 0 && r.dup[0] === 'Abandon')
s = v.addBook(s, '口语', 'b2').state
r = v.addWords(s, 'b2', [{ text: 'abandon' }, { text: 'hang out', meaning: '出去玩' }], D)
s = r.state
check('别的书里有的词可以再放进这本书，进度共用', r.added.length === 2 && Object.keys(s.words).length === 11)
check('当前词书没变', s.cur === 'b1')
s = v.setCurrent(s, 'b2')
check('切换词书', v.currentBook(s).id === 'b2' && v.bookWords(s).length === 2)
s = v.setCurrent(s, 'b1')

// ---------------- 查词补全 ----------------
check('缺音标 / 释义的要去查', v.needLookup(s).indexOf('abandon') >= 0)
s = v.fillWords(s, [{ word: 'absorb', phonetic: '/əbˈzɔːb/', meaning: '覆盖我写的？' }, { word: 'abandon', phonetic: '/əˈbændən/', meaning: 'vt. 放弃' }])
check('自动补全只补空着的，不覆盖自己写的', s.words.absorb.meaning === '吸收' && s.words.absorb.phonetic === '/əbˈzɔːb/' && s.words.abandon.meaning === 'vt. 放弃')
s = v.updateWord(s, 'abandon', { example: 'Never abandon your dream.', exampleZh: '永远别放弃梦想。' })
check('改例句', s.words.abandon.example === 'Never abandon your dream.')

// ---------------- 每天新学 ----------------
s = v.setDaily(s, 5)
let p = v.progress(s, D)
check('每天 5 个：今天需新学 5', p.needNew === 5 && p.total === 10 && p.daysLeft === 2, p)
let q = v.newQueue(s, D)
check('按加入顺序出新词', q.map((w) => w.key).join(',') === 'abandon,absorb,accuse,give up,look forward to')
q.forEach(function (w, i) { s = v.finishLearn(s, w.key, D, i === 1 ? 2 : 0) })
p = v.progress(s, D)
check('学完 5 个：今天新学完成', p.newToday === 5 && p.needNew === 0 && p.learned === 5, p)
check('学的时候错过的进生词本', s.words.absorb.hard && !s.words.abandon.hard)
check('学完的明天复习', s.words.abandon.due === '2026-12-04' && v.dueQueue(s, D).length === 0 && v.dueQueue(s, '2026-12-04').length === 5)
s = v.moreNew(s, D)
check('再学一组：又能学 5 个', v.progress(s, D).needNew === 5 && v.newQueue(s, D)[0].key === 'take care of')

// ---------------- 熟词 ----------------
s = v.setKnown(s, 'take care of', true)
check('标熟词：不再出现在新词里', v.newQueue(s, D)[0].key === 'dress' && v.list(s, 'known').length === 1)
s = v.setKnown(s, 'take care of', false)
check('取消熟词：回到没学', s.words['take care of'].status === 'new')
s = v.setKnown(s, 'abandon', true)
check('学过的词标熟词，不用复习了', v.dueQueue(s, '2026-12-04').length === 4)
s = v.setKnown(s, 'abandon', false)
check('取消后回到复习里', v.dueQueue(s, '2026-12-04').length === 5)

// ---------------- 复习 ----------------
const D2 = '2026-12-04'
s = v.grade(s, 'abandon', 'know', D2)
check('认识：下次 1 天后，档位 +1', s.words.abandon.stage === 1 && s.words.abandon.due === '2026-12-05')
s = v.grade(s, 'abandon', 'know', D2)
check('同一天再答对不重复升档', s.words.abandon.stage === 1)
s = v.grade(s, 'accuse', 'forget', D2)
check('忘了：明天再来，进生词本', s.words.accuse.stage === 0 && s.words.accuse.due === '2026-12-05' && s.words.accuse.hard && s.words.accuse.lapses === 1)
s = v.grade(s, 'give up', 'vague', D2)
check('模糊：明天再来', s.words['give up'].due === '2026-12-05')
check('今天复习了 3 个', v.progress(s, D2).reviewedToday === 3)
let w = JSON.parse(JSON.stringify(s))
let d = D2
for (let i = 0; i < 7; i++) {
  d = w.words.abandon.due
  w = v.grade(w, 'abandon', 'know', d)
}
check('连续认识 7 次算掌握，不再复习', v.isMastered(w.words.abandon) && v.list(w, 'mastered').length === 1, w.words.abandon)

// ---------------- 收藏 / 生词 ----------------
s = v.toggle(s, 'dress', 'fav')
check('收藏', v.list(s, 'fav')[0].key === 'dress')
s = v.toggle(s, 'absorb', 'hard')
check('从生词本移出', v.list(s, 'hard').every((x) => x.key !== 'absorb'))

// ---------------- 出题 ----------------
const opts = v.options(s, 'abandon', seq(3))
check('四选一：4 个选项，只有一个对', opts.length === 4 && opts.filter((o) => o.right).length === 1 && opts.some((o) => o.key === 'abandon'), opts)
check('选项释义互不相同', new Set(opts.map((o) => o.meaning)).size === 4)
let small = v.addWords(v.addBook(v.emptyState(), 'x', 'x').state, 'x', [{ text: 'a1', meaning: '一' }, { text: 'b1', meaning: '二' }], D).state
check('词太少就少几个选项', v.options(small, 'a1').length === 2)
const tiles = v.letterTiles('give up', seq(5))
check('字母题：只出字母，打乱', tiles.length === 6 && tiles.map((t) => t.c).sort().join('') === 'egipuv' && tiles.map((t) => t.c).join('') !== 'giveup')
check('字母格子：空格原样显示', v.letterSlots('give up').filter((x) => x.blank).length === 6 && v.letterSlots('give up')[4].c === ' ')

// ---------------- 删除 ----------------
s = v.removeWord(s, 'b2', 'abandon')
check('从一本书删掉，别的书里还有：进度留着', !!s.words.abandon && s.words.abandon.stage === 1)
s = v.removeWord(s, 'b1', 'abandon')
check('哪本书都没有了：词一起删掉', !s.words.abandon)
s = v.removeBook(s, 'b2')
check('删词书：只在这本书里的词一起删', !s.words['hang out'] && s.books.length === 1 && s.cur === 'b1')

// ---------------- 坏数据 ----------------
check('坏数据也能用', v.normalize(null).plan.daily === 10 && v.normalize({ books: [{ id: 'q' }], cur: 'nope', plan: { daily: 7 } }).cur === 'q' && v.normalize({ plan: { daily: 7 } }).plan.daily === 10)
check('没有词书时首页数字都是 0', v.progress(v.emptyState(), D).total === 0 && v.progress(v.emptyState(), D).needNew === 0)

console.log('vocab: ' + pass + ' passed, ' + fail + ' failed')
process.exit(fail ? 1 : 0)
