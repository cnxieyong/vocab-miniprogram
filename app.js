const config = require('./config.js')

App({
  globalData: { top: 64, status: 20 },
  onLaunch() {
    // 云开发：查词、读音、翻译、AI 讲解、跟读打分都走云函数 transcribe
    if (config.envId && wx.cloud) {
      wx.cloud.init({ env: config.envId, traceUser: false })
    }
    // 页面用自定义顶栏：内容从胶囊按钮下方开始
    try {
      const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      this.globalData.status = win.statusBarHeight || 20
      const r = wx.getMenuButtonBoundingClientRect()
      this.globalData.top = (r && r.bottom ? r.bottom : this.globalData.status + 44) + 8
    } catch (e) {}
  }
})
