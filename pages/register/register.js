const app = getApp()
const auth = require('../../utils/auth.js')

Page({
  data: {
    authLoading: false,
    authError: '',
    privacyNeed: false
  },
  onLoad() {
    if (auth.getUser()) return wx.reLaunch({ url: '/pages/index/index' })
    this.checkPrivacy()
  },
  onShow() {
    if (auth.getUser()) return wx.reLaunch({ url: '/pages/index/index' })
    this.checkPrivacy()
  },
  checkPrivacy() {
    if (typeof wx.getPrivacySetting !== 'function') return
    wx.getPrivacySetting({
      success: res => this.setData({ privacyNeed: !!res.needAuthorization }),
      fail: () => {}
    })
  },
  authorizePrivacy() {
    if (typeof wx.requirePrivacyAuthorize !== 'function') {
      return this.setData({ privacyNeed: false })
    }
    wx.requirePrivacyAuthorize({
      success: () => this.setData({ privacyNeed: false, authError: '' }),
      fail: () => this.setData({ authError: '需要同意隐私保护指引后才能登录' })
    })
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
    const detail = (e && e.detail) || {}
    if (!detail.code || detail.errMsg !== 'getPhoneNumber:ok') {
      const message = String(detail.errMsg || '')
      if (/privacy/i.test(message)) {
        this.setData({ privacyNeed: true, authError: '请先同意隐私保护指引' })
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
        wx.reLaunch({ url: '/pages/index/index' })
      })
      .catch(error => {
        this.setData({
          authLoading: false,
          authError: error && error.message ? error.message : '登录失败，请重试',
          privacyNeed: /隐私|privacy/i.test(String(error && error.message || '')) ? true : this.data.privacyNeed
        })
      })
  }
})
