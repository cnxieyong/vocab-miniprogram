const store = require('../../utils/fr-store.js')
const srt = require('../../utils/srt.js')

Page({
  data: {
    top: getApp().globalData.top,
    hero: null,
    list: [],
    ws: {},
    imp: false,
    vName: '', sName: ''
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setData({ sel: 0 })
    this.load()
  },

  load() {
    const all = store.lessons().map(l => Object.assign({}, l, { pct: store.prog(l) }))
    this.setData({ hero: all[0] || null, list: all, ws: store.wordSummary() })
  },
  goWords() { wx.navigateTo({ url: '/pages/words/words?mode=' + (this.data.ws.due ? 'review' : 'new') }) },

  open(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: '/pages/player/player?id=' + id })
  },

  /* 长按删除 */
  more(e) {
    const id = e.currentTarget.dataset.id
    const l = store.lesson(id)
    if (!l) return
    wx.showActionSheet({
      itemList: ['删除这份材料'],
      itemColor: '#d23b2a',
      success: () => {
        wx.showModal({
          title: '删除「' + l.title + '」？',
          content: '视频和学习进度都会删掉，聊天里的原文件不受影响。',
          confirmText: '删除',
          confirmColor: '#d23b2a',
          success: r => { if (r.confirm) { store.removeLesson(id); this.load() } }
        })
      }
    })
  },

  /* ---------- 导入 ---------- */
  // 导入面板打开时藏起底部标签栏，不然会盖住「开始学习」
  tabBar(hide) {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setData({ hide })
  },
  openImp() { this.setData({ imp: true }); this.tabBar(true) },
  closeImp() { this.setData({ imp: false }); this.tabBar(false) },
  onHide() { this.tabBar(false) },
  noop() {},

  /* 视频：相册 或 微信聊天。手机上小程序打不开文件管理器，手机里的文件要先发到聊天里 */
  pickVideo() {
    wx.showActionSheet({
      itemList: ['从相册选择', '从微信聊天选择'],
      success: r => { if (r.tapIndex === 0) this.pickAlbum(); else this.pickChat() }
    })
  },

  pickAlbum() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['video'],
      sourceType: ['album'],
      success: r => {
        const f = r.tempFiles[0]
        this.vFile = { path: f.tempFilePath, name: '', size: f.size, thumb: f.thumbTempFilePath }
        this.setData({ vName: '相册视频' + (f.duration ? '（' + srt.mmss(f.duration) + '）' : '') })
        this.picked()
      },
      fail: err => this.pickFail(err, '选中的照片或视频')
    })
  },

  pickChat() {
    wx.chooseMessageFile({
      count: 1,
      type: 'video',
      success: r => {
        const f = r.tempFiles[0]
        this.vFile = f
        this.setData({ vName: f.name || '已选视频' })
        this.picked()
      },
      fail: err => this.pickFail(err, '选中的文件')
    })
  },

  pickSub() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['srt', 'vtt'],
      success: r => {
        const f = r.tempFiles[0]
        this.sFile = f
        this.setData({ sName: f.name || '已选字幕' })
        this.picked()
      },
      fail: err => this.pickFail(err, '选中的文件')
    })
  },

  /* 视频和字幕都选好了就直接开始，不用再找「开始学习」按钮 */
  picked() {
    if (this.vFile && this.sFile) setTimeout(() => this.start(), 300)
  },

  pickFail(err, what) {
    const m = (err && err.errMsg) || ''
    if (m.indexOf('cancel') >= 0) return
    if (m.indexOf('privacy') >= 0 || m.indexOf('scope') >= 0) {
      wx.showModal({ title: '选不了', content: '小程序后台的「用户隐私保护指引」里还没勾选「' + what + '」，勾上后再试。', showCancel: false })
      return
    }
    wx.showToast({ title: '没选成：' + m.slice(0, 20), icon: 'none' })
  },

  start() {
    if (!this.vFile) { this.pickVideo(); return }
    if (!this.sFile) { this.pickSub(); return }
    const fs = wx.getFileSystemManager()
    let txt = ''
    try { txt = fs.readFileSync(this.sFile.path, 'utf8') } catch (e) {
      wx.showToast({ title: '字幕文件读不出来', icon: 'none' }); return
    }
    const lines = srt.parse(txt)
    if (!lines.length) {
      wx.showModal({ title: '没读出字幕', content: '请确认选的是 SRT 或 VTT 字幕，并且是 UTF-8 编码（记事本「另存为」里可以选编码）。', showCancel: false })
      return
    }
    // 临时文件过一阵会被微信清掉，存到小程序自己的目录（总上限约 200MB）
    const id = 'imp' + Date.now()
    const m = (this.vFile.name || '').match(/\.(\w+)$/)
    const dst = wx.env.USER_DATA_PATH + '/fr_' + id + '.' + (m ? m[1].toLowerCase() : 'mp4')
    wx.showLoading({ title: '正在保存', mask: true })
    fs.saveFile({
      tempFilePath: this.vFile.path,
      filePath: dst,
      success: r => {
        wx.hideLoading()
        // 相册视频没有文件名，就用字幕的文件名当标题
        const name = this.vFile.name || this.sFile.name || '我的视频'
        // 相册视频带封面截图，存下来给首页用
        let cover = ''
        if (this.vFile.thumb) {
          try { cover = fs.saveFileSync(this.vFile.thumb, wx.env.USER_DATA_PATH + '/fr_' + id + '_cover.jpg') } catch (e) { cover = '' }
        }
        const meta = {
          id,
          title: name.replace(/\.[^.]+$/, ''),
          cover,
          group: '我的材料',
          src: r.savedFilePath || dst,
          n: lines.length,
          dur: lines[lines.length - 1].t1 + 1,
          at: Date.now()
        }
        if (!store.addLesson(meta, lines)) {
          try { fs.unlinkSync(meta.src) } catch (e) {}
          if (cover) { try { fs.unlinkSync(cover) } catch (e) {} }
          wx.showToast({ title: '本地存储满了，先删掉旧材料', icon: 'none' }); return
        }
        this.vFile = this.sFile = null
        this.setData({ imp: false, vName: '', sName: '' })
        this.tabBar(false)
        this.load()
        wx.navigateTo({ url: '/pages/player/player?id=' + id })
      },
      fail: err => {
        wx.hideLoading()
        const full = /limit|exceed|storage/i.test(err.errMsg || '')
        wx.showModal({
          title: '视频没存下',
          content: full ? '小程序的本地空间满了（约 200MB），先长按首页里的旧材料删掉几份。' : (err.errMsg || '未知错误'),
          showCancel: false
        })
      }
    })
  }
})
