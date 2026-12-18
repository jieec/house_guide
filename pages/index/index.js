const app = getApp()
const cities = require('../../utils/city-service.js')
const auth = require('../../utils/auth.js')

// 1286 -> 1,286
const thousands = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const RATING_LABELS = {
  1: '很不满意',
  2: '不太满意',
  3: '一般',
  4: '满意',
  5: '非常满意'
}
const makeRatingStars = (rating) => [1, 2, 3, 4, 5].map(value => ({
  value,
  active: value <= rating
}))

Page({
  data: {
    location: null,
    hasLoc: false,
    locTitle: '',
    locDesc: '',
    total: 0,
    statText: '实时数据',
    rating: 0,
    ratingStars: makeRatingStars(0),
    ratingLabel: '',
    ratingText: '点击星星评分，支持随时修改',
    ratingSaving: false,
    quickModules: [
      { key: 'basic', name: '基本信息', desc: '房屋概况', iconBg: 'linear-gradient(135deg, #695C93 0%, #372C57 100%)' },
      { key: 'analysis', name: '房源分析', desc: '市场对比', iconBg: 'linear-gradient(135deg, #5F7EB8 0%, #4A5F96 100%)' },
      { key: 'conclusion', name: '评估结论', desc: '价值判断', iconBg: 'linear-gradient(135deg, #96688A 0%, #7A4E6C 100%)' },
      { key: 'mortgage', name: '按揭测算', desc: '月供/利率', iconBg: 'linear-gradient(135deg, #C0A055 0%, #A8743F 100%)' }
    ]
  },

  onShow() {
    const loc = cities.normalizeLocation(app.globalData.location)
    const hasLoc = !!loc

    this.setData({
      location: loc,
      hasLoc,
      locTitle: cities.locationTitle(loc),
      coverage: null,
      locDesc: hasLoc ? [loc.estate, loc.community].filter(Boolean).join(' · ') : ''
    })

    if (loc) {
      cities.loadCoverage().then(({ counts }) => {
        if (this.data.location?.city === loc.city) this.setData({ coverage: cities.coverageFor(loc.city, counts) })
      }).catch(() => {})
    }
    this.loadStats()
    this.loadRating()
  },

  loadRating() {
    const cached = auth.getUser()
    if (cached) this.applyRating(cached.rating || 0)
    if (this._ratingFetched || this._ratingLoading) return
    this._ratingLoading = true
    this._ratingFetched = true
    auth.me()
      .then(user => {
        if (user) {
          app.globalData.user = user
          this.applyRating(user.rating || 0)
        }
      })
      .catch(() => {
        this._ratingFetched = false
      })
      .then(() => {
        this._ratingLoading = false
      })
  },

  applyRating(value) {
    const rating = Number(value)
    const valid = Number.isInteger(rating) && rating >= 1 && rating <= 5
    const label = valid ? RATING_LABELS[rating] : ''
    this.setData({
      rating: valid ? rating : 0,
      ratingStars: makeRatingStars(valid ? rating : 0),
      ratingLabel: label,
      ratingText: valid ? '已评分 ' + rating + ' 星 · ' + label : '点击星星评分，支持随时修改'
    })
  },

  onRateStar(e) {
    const value = Number(e.currentTarget.dataset.value)
    if (!Number.isInteger(value) || value < 1 || value > 5) return
    if (this.data.ratingSaving) return
    if (!auth.getUser()) {
      app.requireLogin({ redirect: '/pages/index/index', content: '登录后即可为小程序评分' })
      return
    }
    const previous = {
      rating: this.data.rating,
      ratingStars: this.data.ratingStars,
      ratingLabel: this.data.ratingLabel,
      ratingText: this.data.ratingText
    }
    const label = RATING_LABELS[value]
    this.setData({
      rating: value,
      ratingStars: makeRatingStars(value),
      ratingLabel: label,
      ratingText: '正在保存…',
      ratingSaving: true
    })
    auth.rate(value)
      .then(user => {
        if (user) app.globalData.user = user
        this.setData({
          ratingSaving: false,
          rating: value,
          ratingLabel: label,
          ratingText: '已评分 ' + value + ' 星 · ' + label
        })
        wx.showToast({ title: '感谢你的评分', icon: 'success' })
      })
      .catch(error => {
        console.error('[index] rating save failed:', error)
        this.setData(Object.assign({ ratingSaving: false }, previous))
        wx.showToast({ title: '评分保存失败，请重试', icon: 'none' })
      })
  },

  loadStats() {
    if (!wx.cloud) return
    const db = wx.cloud.database()
    db.collection('houses').count()
      .then((res) => {
        const total = res.total || 0
        this.setData({
          total,
          statText: total > 0 ? '已收录 ' + thousands(total) + ' 套' : '实时数据'
        })
      })
      .catch(() => {})
  },

  goLocation() {
    wx.navigateTo({ url: '/pages/location/location' })
  },

  goModule(e) {
    const key = e.currentTarget.dataset.key
    const target = '/pages/' + key + '/' + key
    if (!app.requireLogin({ redirect: target, content: '登录后即可使用房产评估和按揭测算功能' })) return
    wx.navigateTo({ url: target })
  },

  goGuide() {
    if (!app.requireLogin({ redirect: '/pages/guide/guide', content: '登录后即可生成房产评估报告' })) return
    wx.switchTab({ url: '/pages/guide/guide' })
  }
})
