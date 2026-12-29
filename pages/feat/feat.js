/**
 * 精选：VOA Learning English「Let's Learn English」Level 2 全部 30 课。
 * 小程序里打不开外部网站，点一课就复制这一课自己的官网网址（2026-12-16 从 Level 2 目录页
 * https://learningenglish.voanews.com/p/6765.html 抄下来的），到浏览器里下载视频和字幕再导入。
 */
const BASE = 'https://learningenglish.voanews.com/a/'
const LESSONS = [
  ['Budget Cuts', 'lets-learn-english-level-2-lesson1/3960391'],
  ['The Interview', 'lets-learn-english-level-2-lesson-2/3960471'],
  ['He Said - She Said', 'lets-learn-english-level-2-lesson-3/4027340'],
  ['Run Away With the Circus!', 'lets-learn-english-level-2-lesson-4-run-away-with-the-circus/4034187'],
  ['Greatest Vacation of All Time', 'lets-learn-english-level-2-lesson-5-greatest-vacation/4035571'],
  ['Will It Float?', 'lesson-6-will-it-float/4064553'],
  ['Tip Your Tour Guide', 'lesson-7-tip-your-tour-guide/4064769'],
  ['The Best Barbecue', 'lets-learn-english-level-2-lesson-8-best-barbecue/4073994'],
  ['Pets Are Family, Too!', 'lets-learn-english-level-2-lesson-9-pets-are-family-too/4074883'],
  ['Visit to Peru', 'lets-learn-english-lesson-10-visit-to-peru/4079037'],
  ['The Big Snow', 'lets-learn-english-level-2-lesson-11-the-big-snow/4102755'],
  ['Run! Bees!', 'lets-learn-english-level-2-lesson-12-run-bees/4139015'],
  ['Save the Bees!', 'lets-learn-english-level-2-lesson-13-save-the-bees/4145716'],
  ['Made for Each Other', 'lets-learn-english-level-2-lesson-14-made-for-each-other/4159000'],
  ['Before and After', 'lets-learn-english-level-2-lesson-15-before-after/4159057'],
  ['Find Your Joy!', 'lets-learn-english-level-2-lesson-16/4198066'],
  ['Flour Baby, Part 1', 'lets-learn-english-level-2-lesson-17/4220576'],
  ['Flour Baby, Part 2', 'lets-learn-english-level-2-lesson-18/4231290'],
  ['Movie Night', 'lets-learn-english-level-2-lesson-19/4242927'],
  ['The Test Drive', 'lets-learn-english-level-2-lesson-20/4254704'],
  ['Trash to Treasure, Part 1', 'lets-learn-english-level-2-lesson-21/4273059'],
  ['Trash to Treasure, Part 2', 'lets-learn-english-level-2-lesson-22/4283017'],
  ['Rock Star', 'lets-learn-english-level-2-lesson-23/4287922'],
  ['I Feel Super!', 'lets-learn-english-level-2-lesson-24/4307612'],
  ['Only Human', 'lets-learn-english-level-2-lesson-25/4322773'],
  ['Look-alikes', 'lets-learn-english-level-2-lesson-26/4350607'],
  ['Fish out of Water', 'lets-learn-english-level-2-lesson-27/4374632'],
  ['For the Birds', 'lets-learn-english-level-2-lesson-28/4396849'],
  ["Where There's Smoke...", 'lets-learn-english-level-2-lesson-29/4423736'],
  ['Dream a Little Dream', 'lets-learn-english-level-2-lesson-30/4465315']
]

Page({
  data: {
    top: getApp().globalData.top,
    list: LESSONS.map((l, k) => ({ n: k + 1, t: l[0], url: BASE + l[1] + '.html' }))
  },
  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) this.getTabBar().setData({ sel: 1, hide: false })
  },
  copy(e) {
    const it = this.data.list[+e.currentTarget.dataset.k]
    wx.setClipboardData({
      data: it.url,
      success: () => wx.showModal({
        title: '第 ' + it.n + ' 课网址已复制',
        content: '到手机浏览器或电脑上打开，下载这一课的视频和字幕，发到微信「文件传输助手」，再回首页点「＋ 导入」。',
        showCancel: false
      })
    })
  },
  goImport() { wx.switchTab({ url: '/pages/home/home' }) }
})
