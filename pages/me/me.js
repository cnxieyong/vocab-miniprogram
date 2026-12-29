const info = require('../../data/build-info.js')
const store = require('../../utils/fr-store.js')

Page({
  data: { top: getApp().globalData.top, version: info.version, builtAt: info.builtAt, st: {} },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setData({ sel: 3, hide: false })
    this.setData({ st: store.stats() })
  },
  reset() {
    wx.showModal({
      title: '清空学习记录？',
      content: '会清掉学习天数、练过的句子、笔记和难句。生词本和导入的材料不动。',
      confirmText: '清空',
      confirmColor: '#d23b2a',
      success: r => {
        if (!r.confirm) return
        store.resetRecords()
        this.setData({ st: store.stats() })
        wx.showToast({ title: '已清空', icon: 'none' })
      }
    })
  }
})
