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
    this._authRedirecting = false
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
    if (typeof wx.onAppRoute === 'function') {
      wx.onAppRoute(() => this.ensureLogin())
    }
  },
  onShow() {
    this.ensureLogin()
  },
  ensureLogin() {
    const user = this.readCachedUser()
    if (user) {
      this.globalData.user = user
      return true
    }
    const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
    const current = pages.length ? pages[pages.length - 1] : null
    const route = current && (current.route || current.__route__) || ''
    if (route === 'pages/register/register') return false
    if (this._authRedirecting) return false
    this._authRedirecting = true
    setTimeout(() => {
      wx.reLaunch({
        url: '/pages/register/register',
        complete: () => { this._authRedirecting = false }
      })
    }, 0)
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
