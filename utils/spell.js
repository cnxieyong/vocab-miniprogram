/**
 * 单词拼写（纯计算，不碰 wx，node 能直接测）。
 * 比对时不管大小写、空格、连字符、撇号：face-to-face 写成 face to face 也算对。
 * 差一个字母（长度 5 以上的词）算「差一点」：单词关里仍算错，复习里算「模糊」。
 */
function squash(text) {
  return String(text || '').toLowerCase().replace(/[‘’]/g, "'").replace(/[^a-z0-9]/g, '')
}

/** 编辑距离（只用来判断「差一个字母」） */
function distance(a, b) {
  const m = a.length
  const n = b.length
  if (Math.abs(m - n) > 2) return 3
  let prev = []
  for (let j = 0; j <= n; j++) prev[j] = j
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[n]
}

/** 判分：{ right, close, empty } */
function check(input, answer) {
  const a = squash(input)
  const b = squash(answer)
  if (!a) return { right: false, close: false, empty: true }
  if (a === b) return { right: true, close: false, empty: false }
  return { right: false, close: b.length >= 5 && distance(a, b) === 1, empty: false }
}

/**
 * 提示：每个词只露首字母，其余用下划线，标点和空格照留。
 * make a fool out of → m___ a f___ o__ o_
 */
function hint(answer) {
  return String(answer || '').replace(/[A-Za-z][A-Za-z'’]*/g, function (w) {
    return w[0] + w.slice(1).replace(/[A-Za-z]/g, '_')
  })
}

/** 把用户拼的和答案逐字母对比，给结果页标红：[{ ch, ok }] —— 按答案的字母逐个看 */
function diff(input, answer) {
  const a = squash(input)
  let k = 0
  return String(answer || '').split('').map(function (ch) {
    if (!/[A-Za-z0-9]/.test(ch)) return { ch: ch, ok: true }
    const ok = a[k] === ch.toLowerCase()
    k++
    return { ch: ch, ok: ok }
  })
}

/**
 * 短语只拼一个词：先跳过 you / that / with 这类小词，挑剩下最长的（一样长取后面的）。
 * 返回 { target: 要拼的词, hint: 整个短语，别的词照常显示，要拼的词只给首字母 }
 * 单个词就是它自己。
 */
const SMALL = ['i', 'you', 'he', 'she', 'it', 'we', 'they', 'me', 'him', 'her', 'us', 'them', 'my', 'your', 'a', 'an', 'the', 'that', 'this', 'be', 'is', 'are', 'was', 'all', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'and', 'or', 'but', 'will', 'would', 'do', 'so', 'very', 'can', 'what', 'who']

function keyOf(text) {
  const t = String(text || '').replace(/[?!.,]+$/, '')
  const words = t.match(/[A-Za-z][A-Za-z'’-]*/g) || []
  let best = ''
  ;[true, false].forEach(function (skipSmall) {
    if (best) return
    words.forEach(function (w) {
      if (/['’]/.test(w)) return
      if (skipSmall && SMALL.indexOf(w.toLowerCase()) >= 0) return
      if (w.length >= best.length) best = w
    })
  })
  if (!best) best = words[words.length - 1] || t
  if (words.length <= 1) return { target: best, hint: hint(best) }
  let done = false
  const shown = t.replace(/[A-Za-z][A-Za-z'’-]*/g, function (w) {
    if (!done && w === best) { done = true; return hint(w) }
    return w
  })
  return { target: best, hint: shown }
}

module.exports = { squash: squash, distance: distance, check: check, hint: hint, diff: diff, keyOf: keyOf }
