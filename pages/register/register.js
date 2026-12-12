const app = getApp()
const auth = require('../../utils/auth.js')

Page({
  data: {
    authLoading: false,
    authError: '',
    privacyNeed: false,
    agreed: false
  },
  onLoad(options = {}) {
    this.redirect = options.redirect ? decodeURIComponent(options.redirect) : ''
    this.backAfterLogin = options.back === '1'
    if (auth.getUser()) return this.goAfterLogin()
    this.checkPrivacy()
  },
  onShow() {
    if (auth.getUser()) return this.goAfterLogin()
    this.checkPrivacy()
  },
  goAfterLogin() {
    if (this._leaving) return
    this._leaving = true
    if (this.backAfterLogin) {
      const pages = typeof getCurrentPages === 'function' ? getCurrentPages() : []
      if (pages.length > 1) {
        return wx.navigateBack({ delta: 1 })
      }
    }
    const target = this.redirect
    const tabRoutes = ['/pages/index/index', '/pages/houses/houses', '/pages/guide/guide', '/pages/mine/mine']
    if (target && tabRoutes.indexOf(target) >= 0) {
      return wx.switchTab({
        url: target,
        fail: () => wx.reLaunch({ url: '/pages/index/index' })
      })
    }
    if (target) {
      return wx.redirectTo({
        url: target,
        fail: () => wx.reLaunch({ url: '/pages/index/index' })
      })
    }
    wx.reLaunch({ url: '/pages/index/index' })
  },
  checkPrivacy() {
    if (typeof wx.getPrivacySetting !== 'function') return
    wx.getPrivacySetting({
      success: res => this.setData({ privacyNeed: !!res.needAuthorization }),
      fail: () => {}
    })
  },
  requestPrivacy() {
    if (typeof wx.requirePrivacyAuthorize !== 'function') {
      this.setData({ agreed: true, privacyNeed: false, authError: '' })
      return
    }
    wx.requirePrivacyAuthorize({
      success: () => this.setData({ agreed: true, privacyNeed: false, authError: '' }),
      fail: () => this.setData({ agreed: false, authError: '你还没有同意隐私保护指引，同意后才能登录' })
    })
  },
  toggleAgree() {
    if (this.data.agreed) {
      this.setData({ agreed: false, authError: '' })
      return
    }
    this.requestPrivacy()
  },
  authorizePrivacy() {
    this.requestPrivacy()
  },
  remindAgree() {
    if (!this.data.agreed) {
      wx.showToast({ title: '请先勾选同意隐私保护指引', icon: 'none' })
    }
  },
  openPrivacy() {
    if (typeof wx.openPrivacyContract === 'function') {
      return wx.openPrivacyContract({
        fail: () => wx.showModal({
          title: '隐私保护指引',
          content: '请在小程序后台配置隐私保护指引后再试。',
          showCancel: false
        })
      })
    }
    wx.showModal({
      title: '隐私保护指引',
      content: '请在小程序后台配置隐私保护指引。',
      showCancel: false
    })
  },
  onGetPhoneNumber(e) {
    if (!this.data.agreed) {
      return wx.showToast({ title: '请先勾选同意隐私保护指引', icon: 'none' })
    }
    const detail = (e && e.detail) || {}
    if (!detail.code || detail.errMsg !== 'getPhoneNumber:ok') {
      const message = String(detail.errMsg || '')
      if (/api scope is not declared|errno\s*:\s*112/i.test(message)) {
        this.setData({
          privacyNeed: false,
          authError: '微信隐私保护指引未声明“手机号”，请到公众平台补充手机号采集说明'
        })
      } else if (/privacy/i.test(message)) {
        this.setData({ privacyNeed: true, authError: '请先同意隐私保护指引，再点手机号登录' })
      } else {
        this.setData({ authError: '你取消了手机号授权，登录后才能使用评估功能' })
      }
      return
    }
    if (this.data.authLoading) return
    this.setData({ authLoading: true, authError: '' })
    auth.bindPhone(detail.code)
      .then(user => {
        app.globalData.user = user
        this.goAfterLogin()
      })
      .catch(error => {
        console.error('[register] phone login failed:', error)
        this.setData({
          authLoading: false,
          authError: error && error.message ? error.message : '登录失败，请重试'
        })
      })
  }
})
