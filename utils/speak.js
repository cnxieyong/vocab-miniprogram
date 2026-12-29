/**
 * 发音关、背诵关的纯计算部分（不碰 wx，node 能直接测）。
 *
 *   refText()     给口语评测的参考文本：去掉引号、省略号这类评测引擎不认的符号
 *   markWords()   把评测返回的逐词分数对回句子里的每个词，标出读得不准的
 *   reciteLines() 背诵关要背哪几句（口语评测段落模式最多 120 个词）
 */

// 低于这个分的词算「读得不准」
const BAD_WORD = 60
// 自己评分（口语评测连不上时的保底）
const SELF_SCORES = { good: 92, ok: 78, bad: 55 }

function refText(english) {
  return String(english || '')
    .replace(/[“”"]/g, '')
    .replace(/\.\.\.|…/g, ' ')
    .replace(/[—–]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function wordCount(text) {
  return refText(text).split(' ').filter(Boolean).length
}

/** 句子模式最多 30 个词，超过就用段落模式 */
function modeFor(text) {
  return wordCount(text) > 30 ? 'paragraph' : 'sentence'
}

function norm(word) {
  return String(word || '').toLowerCase().replace(/[^a-z0-9']/g, '').replace(/^'+|'+$/g, '')
}

/**
 * english: 原句；words: 评测返回的 [{ word, score, tag }]
 * 返回 [{ text, bad, score }]，按原句的空格切分，标点跟着词走。
 * 对不上的词不标（宁可漏标，不要错标）。
 * tag：0 读对 1 多读 2 漏读 3 读错
 */
function markWords(english, words) {
  const tokens = String(english || '').split(/\s+/).filter(Boolean)
  const list = (words || []).filter(function (w) { return w && w.tag !== 1 })
  let j = 0
  return tokens.map(function (text) {
    const key = norm(text)
    const out = { text: text, bad: false, score: null }
    if (!key) return out
    for (let k = j; k < Math.min(list.length, j + 4); k++) {
      if (norm(list[k].word) === key) {
        const s = Number(list[k].score)
        out.score = isFinite(s) ? Math.round(s) : null
        out.bad = list[k].tag === 2 || list[k].tag === 3 || (out.score !== null && out.score < BAD_WORD)
        j = k + 1
        break
      }
    }
    return out
  })
}

function badWords(marked) {
  const seen = {}
  return (marked || []).filter(function (t) { return t.bad }).map(function (t) {
    return t.text.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '')
  }).filter(function (w) {
    if (!w || seen[w.toLowerCase()]) return false
    seen[w.toLowerCase()] = true
    return true
  })
}

/** 每句取最好成绩，再求平均；没读的句子算 0 */
function stageScore(bestScores, total) {
  if (!total) return 0
  let sum = 0
  for (let i = 0; i < total; i++) sum += Number(bestScores[i]) || 0
  return Math.round(sum / total)
}

/** 背诵关：按顺序取跟读句，总词数不超过 limit（段落模式上限 120，留点余量） */
function reciteLines(sentences, limit) {
  const max = limit || 110
  const out = []
  let words = 0
  ;(sentences || []).forEach(function (s) {
    const n = wordCount(s.english)
    if (out.length && words + n > max) return
    out.push(s)
    words += n
  })
  return out
}

/** 背诵关提示：每句只露出开头两个词 */
function hintOf(english) {
  const parts = String(english || '').split(/\s+/).filter(Boolean)
  return parts.slice(0, 2).join(' ') + (parts.length > 2 ? ' …' : '')
}

module.exports = {
  BAD_WORD: BAD_WORD,
  SELF_SCORES: SELF_SCORES,
  refText: refText,
  wordCount: wordCount,
  modeFor: modeFor,
  markWords: markWords,
  badWords: badWords,
  stageScore: stageScore,
  reciteLines: reciteLines,
  hintOf: hintOf
}
