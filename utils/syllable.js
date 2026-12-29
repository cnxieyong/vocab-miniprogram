/**
 * 把单词按读音拆成几块：dress → dr | e | ss，对应 /dr/ /e/ /s/。
 * 做法：把音标拆成一个个音，再用「哪些字母常读哪个音」的表，把字母和音一一对上（动态规划，选最顺的对法），
 * 然后把连着的辅音合成一块、元音单独一块。对不上（太离谱）就返回 null，页面就不显示拆分。
 *
 * 音标来自 ECDICT（老式写法：ei ai әu ɒː，ә 是西里尔字母），这里统一换成常见写法再显示。
 */

// 多字符的音，长的先匹配
const MULTI = ['tʃ', 'dʒ', 'aiә', 'auә', 'eiә', 'iә', 'eә', 'uә', 'eiə', 'aiə', 'auə', 'ei', 'ai', 'au', 'ɔi', 'oi', 'әu', 'əu', 'ou', 'iə', 'eə', 'uə', 'ʊə', 'ɛə',
  'iː', 'uː', 'ɑː', 'ɔː', 'ɒː', 'әː', 'əː', 'ɜː', 'aɪ', 'eɪ', 'ɔɪ', 'aʊ', 'oʊ', 'əʊ', 'ɪə', 'ɪr', 'ɚ', 'ɝ']
const VOWEL_CH = /[aeiouæʌɒɔəәɜɑɪʊɛɚɝ]/

// 辅音：音 → 常见拼法
const CONS = {
  p: ['p', 'pp'], b: ['b', 'bb'], t: ['t', 'tt', 'ed', 'th'], d: ['d', 'dd', 'ed'],
  k: ['k', 'c', 'ck', 'ch', 'cc', 'q', 'kk'], g: ['g', 'gg', 'gu', 'gh'], f: ['f', 'ff', 'ph', 'gh'],
  v: ['v', 'f', 'vv'], θ: ['th'], ð: ['th'], s: ['s', 'ss', 'c', 'sc', 'ce', 'se', 'z'],
  z: ['z', 'zz', 's', 'ss', 'se', 'ze', 'x'], ʃ: ['sh', 'ti', 'ci', 'ssi', 'si', 'ch', 's', 'sci', 'ss', 'ce'],
  ʒ: ['s', 'si', 'g', 'z', 'ge'], h: ['h', 'wh'], tʃ: ['ch', 'tch', 't', 'c'], dʒ: ['j', 'g', 'dg', 'dge', 'ge', 'gi', 'd', 'gg'],
  m: ['m', 'mm', 'mb', 'mn', 'me'], n: ['n', 'nn', 'kn', 'gn', 'pn', 'ne'], ŋ: ['ng', 'n'],
  l: ['l', 'll', 'le'], r: ['r', 'rr', 'wr', 'rh', 're'], j: ['y', 'i', 'j'], w: ['w', 'wh', 'u', 'o']
}
// 元音：常见拼法（表里有的很顺，表里没有但全是元音字母的也能对，只是稍微不顺）
const VOW = {
  ai: ['i', 'y', 'igh', 'ie', 'ye', 'uy', 'ei', 'ai', 'eye', 'is', 'ui'],
  ei: ['a', 'ai', 'ay', 'ei', 'ey', 'ea', 'eigh', 'aigh', 'au'],
  'әu': ['o', 'oa', 'ow', 'oe', 'ou', 'ough', 'eau', 'oh'],
  au: ['ou', 'ow', 'ough', 'au'], ɔi: ['oi', 'oy'],
  'iː': ['ee', 'ea', 'e', 'ie', 'ei', 'i', 'ey', 'y', 'eo', 'ae', 'ay'],
  'uː': ['oo', 'u', 'ue', 'ew', 'ou', 'o', 'ui', 'ough', 'oe', 'eu'],
  'ɒː': ['a', 'au', 'aw', 'o', 'ough', 'augh', 'ou', 'oa', 'or', 'ar', 'oor', 'our', 'al', 'ore', 'oar'],
  'ɑː': ['a', 'ar', 'al', 'au', 'ear', 'are'],
  'әː': ['er', 'ir', 'ur', 'ear', 'or', 'our', 'yr', 'err', 'urr', 'ere'],
  'ә': ['a', 'e', 'i', 'o', 'u', 'er', 'or', 'ar', 'our', 'ure', 're', 'ou', 'io', 'ia', 'y', 'ur', 'ir', 'ai', 'ei', 'eo', 'ea', 'iou'],
  i: ['i', 'y', 'e', 'ie', 'ee', 'ey', 'a', 'ui', 'ei', 'ea'],
  e: ['e', 'ea', 'a', 'ai', 'ie', 'ay', 'ue', 'eo'],
  'æ': ['a', 'ai', 'au'], 'ʌ': ['u', 'o', 'ou', 'oo', 'oe'],
  'ɒ': ['o', 'a', 'ou', 'au', 'ow'], u: ['oo', 'u', 'ou', 'o', 'oul'],
  'iә': ['ear', 'eer', 'ere', 'ier', 'eir', 'ea', 'ia', 'eo', 'io'],
  'eә': ['air', 'are', 'ear', 'eir', 'ere', 'ar', 'aer'],
  'uә': ['oor', 'ure', 'our', 'ua', 'ue', 'ur'],
  'aiә': ['ire', 'ier', 'yre', 'iar', 'ia', 'ie', 'ye'], 'auә': ['our', 'ower', 'owe']
}
// 把各种写法统一成上面表里的写法
const NORM = { 'ə': 'ә', 'əː': 'әː', 'ɜː': 'әː', 'ɚ': 'ә', 'ɝ': 'әː', 'əu': 'әu', 'ou': 'әu', 'oʊ': 'әu', 'əʊ': 'әu', 'oi': 'ɔi', 'ɔɪ': 'ɔi',
  'aɪ': 'ai', 'eɪ': 'ei', 'aʊ': 'au', 'ɔː': 'ɒː', 'ɪ': 'i', 'ʊ': 'u', 'ɛ': 'e', 'ɪə': 'iә', 'iə': 'iә', 'eə': 'eә', 'ɛə': 'eә',
  'ʊə': 'uә', 'uə': 'uә', 'aiə': 'aiә', 'auə': 'auә', 'eiə': 'eiә', 'ɡ': 'g', 'ɑ': 'ɑː', 'ɔ': 'ɒ' }
// 显示用：换成现在课本常见的写法
const SHOW = { 'ә': 'ə', 'әː': 'ɜː', 'әu': 'əʊ', 'ai': 'aɪ', 'ei': 'eɪ', 'au': 'aʊ', 'ɔi': 'ɔɪ', 'i': 'ɪ', 'u': 'ʊ', 'ɒː': 'ɔː',
  'iә': 'ɪə', 'eә': 'eə', 'uә': 'ʊə', 'aiә': 'aɪə', 'auә': 'aʊə', 'eiә': 'eɪə' }

const VOWEL_LETTERS = 'aeiouy'
const ONSETS = ['bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr', 'pl', 'pr', 'tr', 'st', 'sp', 'sk', 'sc', 'sm', 'sn', 'sw', 'tw',
  'str', 'spr', 'scr', 'spl', 'qu', 'squ', 'thr', 'shr', 'ch', 'sh', 'th', 'wh', 'ph', 'kn', 'wr', 'tch', 'ck', 'ng', 'gh']

function isVowel(ph) { return VOWEL_CH.test(ph) }

/** '/ˈmʌni/' → ['m', 'ʌ', 'n', 'i']（统一写法）。没有音标返回 [] */
/** 只要第一种读法：'/ˈriәlaizˌˈriː-/'、'/diˈrektliˌ daiˈrektli/' → 前一半 */
function firstReading(phonetic) {
  return String(phonetic || '').split(/[;,]|ˌ\s|ˌˈ|ˌ-|\s-/)[0].replace(/[-^]/g, '').replace(/є/g, 'e')
}

function phonemes(phonetic) {
  let s = firstReading(phonetic).replace(/[\/\[\]ˈˌ'`.,\s(),]/g, '').replace(/:/g, 'ː').replace(/ɡ/g, 'g')
  const out = []
  while (s.length) {
    let tok = ''
    for (let k = 0; k < MULTI.length; k++) {
      if (s.indexOf(MULTI[k]) === 0 && MULTI[k].length > tok.length) tok = MULTI[k]
    }
    if (!tok) tok = s[0]
    s = s.slice(tok.length)
    if (tok === 'ː') { if (out.length) out[out.length - 1] += 'ː'; continue }
    out.push(NORM[tok] || tok)
  }
  return out
}

/** 一个音配这几个字母，顺不顺（越小越顺；Infinity = 不行） */
function cost(ph, letters) {
  const cons = CONS[ph]
  if (cons) {
    const i = cons.indexOf(letters)
    if (i >= 0) return i === 0 ? 0 : 0.3
    return Infinity
  }
  const vow = VOW[ph]
  if (vow && vow.indexOf(letters) >= 0) return 0.1
  if (isVowel(ph)) {
    // 不在表里：全是元音字母（后面可以带 r / w / gh / h / l）也算，稍微不顺
    if (/^[aeiouy]{1,3}(r|rr|w|gh|h|l)?$/.test(letters)) return 0.8 + letters.length * 0.1
    return Infinity
  }
  // 表里没有的辅音（比如外来音）：字母和音标一样就行
  return letters === ph ? 0 : Infinity
}

/** 字母不发音的代价 */
function silentCost(word, i) {
  const c = word[i]
  if (c === 'e' && i === word.length - 1) return 0.2
  if (c === 'e') return 1.2
  if ('hkwbgtlu'.indexOf(c) >= 0) return 1.0
  if (c === "'" || c === '-') return 0
  return 3
}

/**
 * 对齐：返回 [{ letters, ph: [音...] }]，每个字母都落在某一块里（不发音的字母 ph 为空）。
 * 对不上返回 null。
 */
function align(word, phs) {
  const n = word.length
  const m = phs.length
  const INF = Infinity
  const best = []
  for (let i = 0; i <= n; i++) { best.push(new Array(m + 1).fill(INF)) }
  const from = []
  for (let i = 0; i <= n; i++) { from.push(new Array(m + 1).fill(null)) }
  best[0][0] = 0
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const b = best[i][j]
      if (b === INF) continue
      // 一个音配 1–4 个字母
      if (j < m) {
        for (let k = 1; k <= 4 && i + k <= n; k++) {
          const c = cost(phs[j], word.slice(i, i + k))
          if (c < INF && b + c < best[i + k][j + 1]) { best[i + k][j + 1] = b + c; from[i + k][j + 1] = [i, j, k, 1] }
        }
        // x 读两个音 /ks/ /gz/
        if (i < n && word[i] === 'x' && j + 1 < m && /^(ks|gz|kʃ)$/.test(phs[j] + phs[j + 1])) {
          if (b + 0.1 < best[i + 1][j + 2]) { best[i + 1][j + 2] = b + 0.1; from[i + 1][j + 2] = [i, j, 1, 2] }
        }
        // wh 读 /hw/（wheel, somewhere）
        if (j + 1 < m && phs[j] === 'h' && phs[j + 1] === 'w' && word.slice(i, i + 2) === 'wh') {
          if (b + 0.1 < best[i + 2][j + 2]) { best[i + 2][j + 2] = b + 0.1; from[i + 2][j + 2] = [i, j, 2, 2] }
        }
        // u / ew / eu 读 /juː/（computer, few）
        if (phs[j] === 'j' && j + 1 < m && /^(uː|u|ә)$/.test(phs[j + 1])) {
          for (let k = 1; k <= 3 && i + k <= n; k++) {
            const l = word.slice(i, i + k)
            if (/^(u|ue|ew|eu|eau|iew|ui)$/.test(l) && b + 0.2 < best[i + k][j + 2]) { best[i + k][j + 2] = b + 0.2; from[i + k][j + 2] = [i, j, k, 2] }
          }
        }
        // 没有字母的音（比如 apple 里的 ə 被省掉）
        const skip = phs[j] === 'ә' ? 1.5 : (phs[j] === 'j' ? 1.5 : 4)
        if (b + skip < best[i][j + 1]) { best[i][j + 1] = b + skip; from[i][j + 1] = [i, j, 0, 1] }
      }
      // 不发音的字母
      if (i < n) {
        const c = silentCost(word, i)
        if (b + c < best[i + 1][j]) { best[i + 1][j] = b + c; from[i + 1][j] = [i, j, 1, 0] }
      }
    }
  }
  const total = best[n][m]
  if (total === INF || total > 2 + n * 0.35) return null
  const units = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const f = from[i][j]
    if (!f) return null
    units.unshift({ letters: word.slice(f[0], f[0] + f[2]), ph: phs.slice(f[1], f[1] + f[3]) })
    i = f[0]
    j = f[1]
  }
  return units
}

/**
 * dress, '/dres/' → [{ text: 'dr', ph: 'dr', vowel: false }, { text: 'e', ph: 'e', vowel: true }, { text: 'ss', ph: 's', vowel: false }]
 * 拆不了（短语、没音标、对不上）返回 null。
 */
function split(text, phonetic) {
  const word = String(text || '').trim()
  if (!/^[A-Za-z][A-Za-z'-]*$/.test(word) || word.length > 20) return null
  const phs = phonemes(phonetic)
  if (!phs.length) return null
  const units = align(word.toLowerCase(), phs)
  if (!units) return null
  // 字母用原来的大小写
  let pos = 0
  units.forEach(function (u) { u.letters = word.slice(pos, pos + u.letters.length); pos += u.letters.length })

  // 不发音的字母并到前一块（开头的并到后一块）
  const merged = []
  units.forEach(function (u) {
    // 没有字母的音（schedule 里的 ə）：并到前一块
    if (!u.letters && merged.length) { u.ph.forEach(function (x) { merged[merged.length - 1].ph.push(x) }); return }
    if (!u.letters) { merged.push({ letters: '', ph: u.ph.slice(), lead: true }); return }
    if (!u.ph.length && merged.length) { merged[merged.length - 1].letters += u.letters; return }
    if (!u.ph.length) { merged.push({ letters: u.letters, ph: [], lead: true }); return }
    const last = merged[merged.length - 1]
    if (last && last.lead) { last.letters += u.letters; last.ph = last.ph.concat(u.ph); last.lead = false; return }
    merged.push({ letters: u.letters, ph: u.ph.slice() })
  })

  // 连着的辅音合成一块，元音一块
  const groups = []
  merged.forEach(function (u) {
    const v = u.ph.some(isVowel)
    const last = groups[groups.length - 1]
    if (last && !v && !last.vowel) { last.parts.push(u); return }
    groups.push({ vowel: v, parts: [u] })
  })
  // 词中间的一串辅音：分给前后两个音节（mp → m | p；但 dr / st 这种常见开头留在一起）
  const out = []
  groups.forEach(function (g, gi) {
    const middle = !g.vowel && gi > 0 && gi < groups.length - 1 && g.parts.length >= 2
    if (!middle) { out.push(g.parts); return }
    let cut = g.parts.length - 1
    const tail2 = (g.parts[cut - 1].letters + g.parts[cut].letters).toLowerCase()
    if (cut >= 1 && ONSETS.indexOf(tail2) >= 0 && cut - 1 >= 1) cut = cut - 1
    out.push(g.parts.slice(0, cut))
    out.push(g.parts.slice(cut))
  })
  return out.map(function (parts) {
    const ph = []
    parts.forEach(function (p) { p.ph.forEach(function (x) { ph.push(x) }) })
    return {
      text: parts.map(function (p) { return p.letters }).join(''),
      ph: ph.map(function (x) { return SHOW[x] || x }).join(''),
      vowel: ph.some(isVowel)
    }
  })
}

/** 显示用的音标：/ˈmʌni/ 换成常见写法（ә → ə 等），保留重音符号 */
function showPhonetic(phonetic) {
  const raw = String(phonetic || '').trim()
  if (!raw) return ''
  const inner = firstReading(raw).trim().replace(/^[\/\[]|[\/\]]$/g, '')
  let s = inner.replace(/:/g, 'ː')
  const out = []
  while (s.length) {
    if (/^[ˈˌ'\s]/.test(s)) { out.push(s[0] === "'" ? 'ˈ' : s[0]); s = s.slice(1); continue }
    let tok = ''
    for (let k = 0; k < MULTI.length; k++) {
      if (s.indexOf(MULTI[k]) === 0 && MULTI[k].length > tok.length) tok = MULTI[k]
    }
    if (!tok) tok = s[0]
    s = s.slice(tok.length)
    if (tok === 'ː') { out.push('ː'); continue }
    let t = NORM[tok] || tok
    if (s[0] === 'ː' && (NORM[tok + 'ː'] || VOW[tok + 'ː'])) { t = NORM[tok + 'ː'] || tok + 'ː'; s = s.slice(1) }
    out.push(SHOW[t] || t)
  }
  return '/' + out.join('') + '/'
}

/**
 * 把按音拆好的块（split 的结果）合成音节：abandon → a | ban | don（/ə/ /bæn/ /dən/）。
 * 每个元音带上它前面的辅音和留给它的结尾辅音；双写字母分两边（ap|ple），x 归前面（ex|er|cise），
 * 结尾没有元音的 -le / -en（apple 的 /pl/、listen 的 /sn/）自成一个音节。只有一个音节返回长度 1 的数组。
 */
function syllables(chunks) {
  if (!chunks || !chunks.length) return null
  const out = []
  let onset = null
  function join(a, b) { return a ? { text: a.text + b.text, ph: a.ph + b.ph } : { text: b.text, ph: b.ph } }
  chunks.forEach(function (c, i) {
    if (c.vowel) {
      const s = join(onset, c)
      const prev = out[out.length - 1]
      if (prev && onset) {
        // x 读 /ks/：归前一个音节
        if (/^x/i.test(onset.text) && /^(ks|gz)/.test(onset.ph)) {
          prev.text += onset.text[0]; prev.ph += onset.ph.slice(0, 2)
          s.text = s.text.slice(1); s.ph = s.ph.slice(2)
        } else if (onset.text.length >= 2 && onset.text[0].toLowerCase() === onset.text[1].toLowerCase()) {
          // 双写字母：一个给前面（只动字母，读音不变）
          prev.text += onset.text[0]
          s.text = s.text.slice(1)
        }
      }
      out.push(s)
      onset = null
      return
    }
    const next = chunks[i + 1]
    if (next && next.vowel) { onset = join(onset, c); return }
    const last = out[out.length - 1]
    // 结尾 -le / -en / -on 读成 /pl/ /sn/ 这种：自成一个音节
    if (!next && last && c.ph.length >= 2 && /[ln]$/.test(c.ph) && /(le|[eo]n|al|el)$/i.test(c.text)) {
      const lead = c.text.length >= 3 && c.text[0].toLowerCase() === c.text[1].toLowerCase()
      if (lead) last.text += c.text[0]
      out.push({ text: lead ? c.text.slice(1) : c.text, ph: c.ph })
      return
    }
    if (last) { last.text += c.text; last.ph += c.ph } else onset = join(onset, c)
  })
  if (onset) {
    const last = out[out.length - 1]
    if (last) { last.text += onset.text; last.ph += onset.ph } else out.push(onset)
  }
  return out
}

module.exports = { split: split, syllables: syllables, phonemes: phonemes, align: align, showPhonetic: showPhonetic }
