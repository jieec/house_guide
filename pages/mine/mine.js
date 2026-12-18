const app = getApp()
const cities = require('../../utils/city-service.js')
const auth = require('../../utils/auth.js')

Page({
  data: {
    location: null,
    records: [],
    user: null,
    authLoading: false,
    authError: '',
    privacyNeed: false
  },
  onShow() {
    const cached = auth.getUser()
    if (cached) app.globalData.user = cached
    const loc = cities.normalizeLocation(app.globalData.location)
    this.setData({
      location: loc,
      locationTitle: cities.locationTitle(loc),
      coverage: null,
      records: wx.getStorageSync('records') || [],
      user: cached || app.globalData.user || null
    })
    if (loc) {
      cities.loadCoverage().then(({ counts }) => {
        if (this.data.location?.city === loc.city) this.setData({ coverage: cities.coverageFor(loc.city, counts) })
      }).catch(() => {})
    }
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
      fail: () => this.setData({ authError: '需要同意隐私保护指引后才能使用手机号登录' })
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
        this.setData({ authError: '你取消了手机号授权，仍可继续浏览' })
      }
      return
    }
    if (this.data.authLoading) return
    this.setData({ authLoading: true, authError: '' })
    auth.bindPhone(detail.code)
      .then(user => {
        app.globalData.user = user
        this.setData({ user, authLoading: false })
        wx.showToast({ title: '登录成功', icon: 'success' })
      })
      .catch(error => {
        const message = error && error.message ? error.message : '登录失败，请重试'
        this.setData({
          authLoading: false,
          authError: message,
          privacyNeed: /隐私|privacy/i.test(message) ? true : this.data.privacyNeed
        })
      })
  },
  logout() {
    wx.showModal({
      title: '退出登录',
      content: '退出后仍可继续浏览，已保存的评估记录不会删除。',
      confirmText: '退出',
      success: res => {
        if (!res.confirm) return
        auth.clearUser()
        app.globalData.user = null
        this.setData({ user: null, authError: '' })
        wx.reLaunch({ url: '/pages/index/index' })
      }
    })
  },
  deleteAccount() {
    wx.showModal({
      title: '注销账号',
      content: '将删除云端手机号绑定信息，本机登录状态也会清除，确定吗？',
      confirmText: '注销',
      confirmColor: '#B23B4A',
      success: res => {
        if (!res.confirm) return
        auth.deleteAccount()
          .then(() => {
            auth.clearUser()
            app.globalData.user = null
            this.setData({ user: null, authError: '' })
            wx.reLaunch({ url: '/pages/index/index' })
          })
          .catch(error => this.setData({ authError: error.message || '注销失败，请重试' }))
      }
    })
  },
  goLocation() {
    wx.navigateTo({ url: '/pages/location/location' })
  },
  removeRecord(e) {
    const id = e.currentTarget.dataset.id
    const records = this.data.records.filter(r => r.id !== id)
    wx.setStorageSync('records', records)
    this.setData({ records })
    wx.showToast({ title: '已删除', icon: 'none' })
  },
  clearAll() {
    wx.showModal({
      title: '清除数据',
      content: '将清除定位、表单、登录状态和登记记录等本地数据，确定吗？',
      confirmText: '清除',
      confirmColor: '#ff4d3a',
      success: res => {
        if (!res.confirm) return
        wx.clearStorageSync()
        app.globalData.location = null
        app.globalData.user = null
        this.setData({ location: null, records: [], user: null })
        wx.reLaunch({ url: '/pages/index/index' })
      }
    })
  },
  about() {
    wx.showModal({
      title: '关于',
      content: '购房指南 v1.0\n定位选房 · 评估分析 · 房源数据参考',
      showCancel: false,
      confirmText: '知道了'
    })
  }
})
