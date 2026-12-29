/**
 * 按读音拆单词（dr | e | ss）、按音节拆（a | ban | don）、音标换写法。
 * 用法：node tests/syllable.test.js
 */
const S = require('../utils/syllable')

let pass = 0
let fail = 0
function check(name, ok, detail) {
  if (ok) { pass++; console.log('  PASS  ' + name) } else { fail++; console.log('  FAIL  ' + name + (detail === undefined ? '' : '   >> ' + JSON.stringify(detail))) }
}
function show(text, ph) {
  const r = S.split(text, ph)
  return r ? r.map(function (c) { return c.text + '=' + c.ph }).join('|') : null
}

// 拆分（音标是 ECDICT 的老写法）
check('dress → dr|e|ss', show('dress', '/dres/') === 'dr=dr|e=e|ss=s', show('dress', '/dres/'))
check('make：不发音的 e 并到前面', show('make', '/meik/') === 'm=m|a=eɪ|ke=k', show('make', '/meik/'))
check('knight：kn / igh', show('knight', '/nait/') === 'kn=n|igh=aɪ|t=t', show('knight', '/nait/'))
check('station：ti 读 ʃ', show('station', '/ˈsteiʃәn/') === 'st=st|a=eɪ|ti=ʃ|o=ə|n=n', show('station', '/ˈsteiʃәn/'))
check('computer：u 读 juː', show('computer', '/kәmˈpjuːtә/') === 'c=k|o=ə|m=m|p=p|u=juː|t=t|er=ə', show('computer', '/kәmˈpjuːtә/'))
check('box：x 读 ks', show('box', '/bɒks/') === 'b=b|o=ɒ|x=ks', show('box', '/bɒks/'))
check('wheel：wh 读 hw', show('wheel', '/hwiːl/') === 'wh=hw|ee=iː|l=l', show('wheel', '/hwiːl/'))
check('square：єә 也认', show('square', '/skwєә/') === 'squ=skw|are=eə', show('square', '/skwєә/'))
check('schedule：没有字母的音不单独成块', S.split('schedule', '/ˈskedʒuәl/').every(function (c) { return c.text }), show('schedule', '/ˈskedʒuәl/'))
check('大小写保留', show('Monday', '/ˈmʌndi/').indexOf('M=') === 0, show('Monday', '/ˈmʌndi/'))
check('两种读法只用第一种', show('realise', '/ˈriәlaizˌˈriː-/') !== null)
check('短语不拆', S.split('give up', '/giv ʌp/') === null)
check('没音标不拆', S.split('dress', '') === null && S.split('dress', '//') === null)
check('对不上就不拆（不乱拆）', S.split('dress', '/kæt/') === null)
check('元音块有标记', S.split('dress', '/dres/').map(function (c) { return c.vowel }).join() === 'false,true,false')

// 显示用音标
check('ә → ə，ei → eɪ', S.showPhonetic('/ˈsteiʃәn/') === '/ˈsteɪʃən/', S.showPhonetic('/ˈsteiʃәn/'))
check('әu → əʊ', S.showPhonetic('/fәun/') === '/fəʊn/', S.showPhonetic('/fәun/'))
check('空音标还是空', S.showPhonetic('') === '')

// 按音节拆分
function showSyll(text, ph) {
  const r = S.syllables(S.split(text, ph))
  return r ? r.map(function (c) { return c.text + '=' + c.ph }).join('|') : null
}
check('abandon → a|ban|don', showSyll('abandon', '/әˈbændәn/') === 'a=ə|ban=bæn|don=dən', showSyll('abandon', '/әˈbændәn/'))
check('apple → ap|ple', showSyll('apple', '/ˈæpl/') === 'ap=æ|ple=pl', showSyll('apple', '/ˈæpl/'))
const dressSyll = S.syllables(S.split('dress', '/dres/'))
check('dress 只有一个音节', dressSyll && dressSyll.length === 1 && dressSyll[0].text === 'dress', dressSyll)
check('拆不了的词音节返回 null', S.syllables(null) === null)

console.log('\nsyllable: ' + pass + ' passed, ' + fail + ' failed')
if (fail) process.exit(1)
