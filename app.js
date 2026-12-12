const auth = require('./utils/auth.js')

App({
  globalData: {
    location: null,
    user: null
  },

  readCachedUser() {
    const user = this.globalData.user || auth.getUser()
    return user && user.phoneBound ? user : null
  },

  onLaunch() {
    if (wx.cloud) {
      wx.cloud.init({
        env: 'cloud1-d5goolz85db8bfa79',
        traceUser: true
      })
    }
    const loc = wx.getStorageSync('location')
    if (loc) this.globalData.location = loc
    const user = this.readCachedUser()
    if (user) this.globalData.user = user
  },

  onShow() {
    const user = this.readCachedUser()
    if (user) this.globalData.user = user
  },

  // 不再在启动时强制跳登录，只返回当前登录状态。
  ensureLogin() {
    const user = this.readCachedUser()
    if (user) {
      this.globalData.user = user
      return true
    }
    return false
  },

  // 用户点击评估、按揭等需要登录的功能时，再弹登录提示。
  requireLogin(options = {}) {
    if (this.ensureLogin()) return true
    if (this._loginPrompting) return false

    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
    const current = pages.length ? pages[pages.length - 1] : null
    const route = current && (current.route || current.__route__) || ''
    if (route === 'pages/register/register') return false

    const redirect = options.redirect || (route ? '/' + route.replace(/^\//, '') : '/pages/index/index')
    this._loginPrompting = true
    wx.showModal({
      title: options.title || '登录后使用',
      content: options.content || '登录后即可使用房产评估和按揭测算功能',
      confirmText: '去登录',
      cancelText: '先看看',
      success: res => {
        this._loginPrompting = false
        if (!res.confirm) return
        const url = '/pages/register/register?redirect=' + encodeURIComponent(redirect) + (options.back ? '&back=1' : '')
        wx.navigateTo({
          url,
          fail: () => wx.redirectTo({ url })
        })
      },
      fail: () => {
        this._loginPrompting = false
      }
    })
    return false
  },

  setLocation(loc) {
    this.globalData.location = loc
    wx.setStorageSync('location', loc)
  },

  setCity(city) {
    if (!this.globalData.location) this.globalData.location = {}
    this.globalData.location.city = city
    wx.setStorageSync('location', this.globalData.location)
  }
})
