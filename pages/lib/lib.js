const store = require('../../utils/fr-store.js')
const voice = require('../../utils/voice.js')

Page({
  data: { top: getApp().globalData.top, words: [], notes: [], hard: [], sm: {}, cv: null, daily: 10 },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setData({ sel: 2, hide: false })
    this.load()
  },

  load() {
    const t = store.day()
    const W = store.W
    const all = store.words()
    const words = all.map(x => Object.assign({}, x, {
      t: x.t || x.w,
      ph: String(x.ph || '').replace(/^\/+|\/+$/g, ''),
      now: W.isLearning(x) && (x.due || t) <= t,
      dueTxt: W.stageText(x, t)
    })).sort((a, b) => {
      // 今天要复习的在前，然后新词，然后按复习日期，熟词 / 已掌握最后
      const r = x => x.now ? 0 : W.isNew(x) ? 1 : W.isLearning(x) ? 2 : 3
      return r(a) - r(b) || String(a.due || '').localeCompare(String(b.due || '')) || (b.at || 0) - (a.at || 0)
    })
    const allNotes = store.notes()
    const notes = Object.keys(allNotes).map(k => Object.assign({ k }, allNotes[k])).sort((a, b) => b.at - a.at)
    this.setData({ words, notes, hard: store.hardLines(), sm: store.wordSummary(), cv: W.curve(all, t), daily: store.plan().daily })
  },

  /* ---------- 背单词 ---------- */
  goWords(e) { wx.navigateTo({ url: '/pages/words/words?mode=' + e.currentTarget.dataset.m }) },
  changePlan() {
    const C = store.W.DAILY_CHOICES
    wx.showActionSheet({
      itemList: C.map(n => '每天学 ' + n + ' 个新词'),
      success: r => { store.savePlan({ daily: C[r.tapIndex] }); this.load() }
    })
  },
  exportWords() {
    const list = store.words()
    if (!list.length) return
    wx.setClipboardData({
      data: store.W.exportText(list),
      success: () => wx.showToast({ title: '生词本已复制，可以粘贴到备忘录', icon: 'none' })
    })
  },

  say(e) { voice.say(e.currentTarget.dataset.t || e.currentTarget.dataset.w) },
  more(e) {
    const w = e.currentTarget.dataset.w
    const x = store.word(w)
    if (!x) return
    const src = store.wordSource(x)
    const acts = []
    if (src) acts.push(['去视频里这一句', () => { store.savePos(src.id, src.i); wx.navigateTo({ url: '/pages/player/player?id=' + src.id }) }])
    acts.push([x.known ? '取消熟词，接着背' : '标成熟词（不背了）', () => store.setKnown(w, !x.known)])
    acts.push(['从头再背（回到新词）', () => store.updateWord(w, y => Object.assign({}, y, { learned: '', step: 0, due: '', known: false, last: '', lastG: undefined }))])
    acts.push(['从生词本删掉', () => store.removeWord(w)])
    wx.showActionSheet({
      itemList: acts.map(a => a[0]),
      success: r => { acts[r.tapIndex][1](); this.load() }
    })
  },
  /* ---------- 难句：点一下回去再练，长按移出 ---------- */
  hardGo(e) {
    const p = e.currentTarget.dataset.k.split(':')
    if (!store.lesson(p[0])) { wx.showToast({ title: '这份材料已经删了', icon: 'none' }); return }
    store.savePos(p[0], +p[1])
    wx.navigateTo({ url: '/pages/player/player?id=' + p[0] })
  },
  hardMore(e) {
    const k = e.currentTarget.dataset.k
    wx.showActionSheet({ itemList: ['移出难句'], success: () => { store.removeScore(k); this.load() } })
  },
  noteMore(e) {
    const k = e.currentTarget.dataset.k
    const p = k.split(':')
    wx.showActionSheet({
      itemList: ['去这一句', '删掉这条笔记'],
      success: r => {
        if (r.tapIndex === 0) {
          if (!store.lesson(p[0])) { wx.showToast({ title: '这份材料已经删了', icon: 'none' }); return }
          store.savePos(p[0], +p[1])
          wx.navigateTo({ url: '/pages/player/player?id=' + p[0] })
        } else { store.saveNote(p[0], +p[1], '', ''); this.load() }
      }
    })
  },

  tabBar(hide) { if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setData({ hide }) },
  noop() {}
})
