/**
 * 口语评测（新版）结果解析。
 * 返回的 result 可能是 JSON，也可能是文档示例里那种 Go 结构体打印出来的字符串：
 *   {SuggestedScore:82.3 PronAccuracy:82.1 PronFluency:0.97 PronCompletion:1 Words:[{... PronAccuracy:93.1 PronFluency:0.97 ReferenceWord: Word:you Tag:0 ...}]}
 * 两种都认，统一成：
 *   { score, accuracy, fluency, completion, words: [{ word, score, tag }] }   分数都是 0–100
 * tag：0 读对 1 多读 2 漏读 3 读错（基础版 MatchTag 的含义）
 */

const NUM = '(-?[\\d.]+(?:e-?\\d+)?)'

function clamp(v) {
  const n = Number(v)
  if (!isFinite(n)) return 0
  return Math.max(0, Math.min(100, Math.round(n)))
}

function finish(suggested, accuracy, fluency, completion, words) {
  return {
    score: clamp(suggested),
    accuracy: clamp(accuracy),
    fluency: clamp(Number(fluency) * 100),
    completion: clamp(Number(completion) * 100),
    words: (words || []).filter(function (w) { return w.word })
  }
}

function fromObject(o) {
  const words = (o.Words || []).map(function (w) {
    return {
      word: w.Word || w.ReferenceWord || '',
      score: Number(w.PronAccuracy),
      tag: Number(w.Tag !== undefined ? w.Tag : w.MatchTag)
    }
  })
  return finish(o.SuggestedScore, o.PronAccuracy, o.PronFluency, o.PronCompletion, words)
}

function fromGoString(text) {
  const head = text.split('Words:[')[0]
  const pick = function (name) {
    const m = new RegExp(name + ':' + NUM).exec(head)
    return m ? Number(m[1]) : null
  }
  const words = []
  const re = new RegExp('PronAccuracy:' + NUM + ' PronFluency:' + NUM + ' ReferenceWord:(\\S*) Word:(\\S+) Tag:(\\d+)', 'g')
  let m
  while ((m = re.exec(text))) {
    words.push({ word: m[4], score: Number(m[1]), tag: Number(m[5]) })
  }
  return finish(pick('SuggestedScore'), pick('PronAccuracy'), pick('PronFluency'), pick('PronCompletion'), words)
}

function parseResult(result) {
  if (result && typeof result === 'object') return fromObject(result)
  const text = String(result || '')
  try {
    return fromObject(JSON.parse(text))
  } catch (e) {
    return fromGoString(text)
  }
}

module.exports = { parseResult: parseResult }
