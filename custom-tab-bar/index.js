Component({
  data: {
    sel: 0,
    hide: false,
    list: [
      { url: '/pages/home/home', t: '首页', i: 'home' },
      { url: '/pages/feat/feat', t: '精选', i: 'feat' },
      { url: '/pages/lib/lib', t: '资料', i: 'lib' },
      { url: '/pages/me/me', t: '我的', i: 'me' }
    ]
  },
  methods: {
    go(e) {
      const i = +e.currentTarget.dataset.i
      if (i === this.data.sel) return
      wx.switchTab({ url: this.data.list[i].url })
    }
  }
})
