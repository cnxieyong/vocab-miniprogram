/**
 * 读 SRT / VTT 字幕。照搬 index.html 的 parseSub：
 * 一条字幕里如果是中英双行，带汉字的行当译文，其余当原文；没有英文的条目丢掉。
 */
function ts(s) {
  const p = String(s).trim().replace(',', '.').split(':').map(Number)
  return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]
}

const HAN = /[一-鿿]/

function parse(txt) {
  return String(txt || '')
    .replace(/^﻿/, '')
    .replace(/\r/g, '')
    .replace(/^WEBVTT.*\n/, '')
    .split(/\n\s*\n/)
    .map(b => {
      const ls = b.split('\n').map(s => s.trim()).filter(Boolean)
      const k = ls.findIndex(s => s.indexOf('-->') >= 0)
      if (k < 0) return null
      const ac = ls[k].split('-->')
      const body = ls.slice(k + 1).map(s => s.replace(/<[^>]+>/g, '').replace(/\{[^}]*\}/g, ''))
      const zh = body.filter(s => HAN.test(s)).join(' ')
      const en = body.filter(s => !HAN.test(s)).join(' ').trim()
      const t0 = ts(ac[0])
      const t1 = ts(ac[1].trim().split(/\s+/)[0])
      if (!en || isNaN(t0) || isNaN(t1)) return null
      return { en, zh, t0, t1 }
    })
    .filter(Boolean)
    .sort((a, b) => a.t0 - b.t0)
}

function mmss(s) {
  s = Math.max(0, Math.floor(s || 0))
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0')
}

module.exports = { parse, ts, mmss }
