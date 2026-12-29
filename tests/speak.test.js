/*
 * 发音关、背诵关计算 + 云函数里口语评测结果解析的测试。
 * 用法：node tests/speak.test.js
 */
const path = require('path')
const speak = require('../utils/speak')

let pass = 0
let fail = 0
function check(name, ok, detail) {
  if (ok) pass++
  else fail++
  if (!ok) console.log('  FAIL  ' + name + (detail !== undefined ? '   >> ' + detail : ''))
}

// ---- 参考文本 ----
check('去掉引号和省略号', speak.refText('Freud said, "Love and work..." That\'s all.') === "Freud said, Love and work That's all.", speak.refText('Freud said, "Love and work..." That\'s all.'))
check('破折号变空格', speak.refText('Trevor got—') === 'Trevor got')
check('数词', speak.wordCount('You never know what you\'re gonna get.') === 7)
check('30 词以内句子模式', speak.modeFor('Hello there.') === 'sentence')
check('超过 30 词段落模式', speak.modeFor(new Array(32).join('word ')) === 'paragraph')

// ---- 逐词标注 ----
const en = "You never know what you're gonna get."
const words = [
  { word: 'you', score: 93, tag: 0 }, { word: 'never', score: 97, tag: 0 }, { word: 'know', score: 97, tag: 0 },
  { word: 'what', score: 97, tag: 0 }, { word: "you're", score: 97, tag: 0 }, { word: 'gonna', score: 87, tag: 0 },
  { word: 'get', score: 0.29, tag: 0 }
]
let m = speak.markWords(en, words)
check('标注数量跟原句词数一致', m.length === 7)
check('拼回原句', m.map((t) => t.text).join(' ') === en)
check('低分词标红（get.）', m[6].bad && m[6].text === 'get.', JSON.stringify(m[6]))
check('高分词不标', !m.slice(0, 6).some((t) => t.bad))
check('读错的词列出来（去掉标点）', speak.badWords(m).join(',') === 'get')
m = speak.markWords(en, [{ word: 'you', score: 90, tag: 0 }, { word: 'never', score: 90, tag: 2 }, { word: 'know', score: 90, tag: 0 }])
check('漏读的词标红', m[1].bad)
check('评测里没有的词不标', !m[6].bad && m[6].score === null)
m = speak.markWords('Okay, okay. Let\'s go.', [{ word: 'okay', score: 40, tag: 0 }, { word: 'uh', score: 0, tag: 1 }, { word: 'okay', score: 90, tag: 0 }, { word: "let's", score: 90, tag: 0 }, { word: 'go', score: 90, tag: 0 }])
check('多读的词跳过，重复词按顺序对', m[0].bad && !m[1].bad && !m[2].bad, JSON.stringify(m))
check('空结果不崩', speak.markWords('Hi there.', null).length === 2)

// ---- 分数 ----
check('每句取最好再平均', speak.stageScore([90, 80, 70], 3) === 80)
check('没读的句子算 0', speak.stageScore([90, 90], 3) === 60)
check('自评分数档', speak.SELF_SCORES.good >= 90 && speak.SELF_SCORES.ok >= 60 && speak.SELF_SCORES.bad < 60)

check('提示只露两个词', speak.hintOf('Life is a box of chocolates.') === 'Life is …')

// ---- 云函数里的结果解析 ----
const soe = require(path.join(__dirname, '..', 'cloudfunctions', 'transcribe', 'soe-parse'))
const goStyle = '{SuggestedScore:82.3 PronAccuracy:82.1 PronFluency:0.97 PronCompletion:1 Words:[{Mbtm:760 Metm:230 PronAccuracy:93.1 PronFluency:0.97 ReferenceWord: Word:you Tag:0 KeywordTag:0 PhoneInfo:[] Tone:{Valid:false RefTone:-1 HypTone:-1}} {Mbtm:1000 Metm:300 PronAccuracy:0.29 PronFluency:0.9 ReferenceWord: Word:get Tag:3 KeywordTag:0 PhoneInfo:[]}] SentenceId:0}'
let r = soe.parseResult(goStyle)
check('Go 结构体字符串：总分', r.score === 82 && r.accuracy === 82 && r.fluency === 97 && r.completion === 100, JSON.stringify(r))
check('Go 结构体字符串：逐词', r.words.length === 2 && r.words[1].word === 'get' && r.words[1].tag === 3, JSON.stringify(r.words))
r = soe.parseResult(JSON.stringify({ SuggestedScore: 96.4, PronAccuracy: 96, PronFluency: 0.96, PronCompletion: 1, Words: [{ Word: 'hi', PronAccuracy: 95, Tag: 0 }] }))
check('JSON 结果', r.score === 96 && r.words[0].word === 'hi', JSON.stringify(r))
r = soe.parseResult('{SuggestedScore:-0.36 PronAccuracy:-1 PronFluency:-1 PronCompletion:0.2 Words:[]}')
check('没读出来时分数压到 0', r.score === 0 && r.accuracy === 0 && r.fluency === 0, JSON.stringify(r))

console.log('speak: ' + pass + ' passed, ' + fail + ' failed')
process.exit(fail ? 1 : 0)
