const auth = require('../../utils/auth.js')

const RATING_LABELS = {
  1: '很不满意',
  2: '不太满意',
  3: '一般',
  4: '满意',
  5: '非常满意'
}

function makeStars(rating) {
  return [1, 2, 3, 4, 5].map(value => ({ value, active: value <= rating }))
}

Component({
  options: {
    styleIsolation: 'apply-shared'
  },

  properties: {
    visible: {
      type: Boolean,
      value: false
    },
    initialRating: {
      type: Number,
      value: 0
    }
  },

  data: {
    selected: 0,
    stars: makeStars(0),
    label: '',
    saving: false,
    error: ''
  },

  observers: {
    visible(value) {
      if (!value) return
      const cached = auth.getUser()
      const previous = Number(this.data.initialRating) || (cached && cached.rating) || 0
      this.setSelected(previous)
      this.setData({ saving: false, error: '' })
    },
    initialRating(value) {
      if (!this.data.visible) return
      this.setSelected(Number(value) || 0)
    }
  },

  methods: {
    setSelected(value) {
      const rating = Number.isInteger(value) && value >= 1 && value <= 5 ? value : 0
      this.setData({
        selected: rating,
        stars: makeStars(rating),
        label: rating ? RATING_LABELS[rating] : '请选择 1-5 星'
      })
    },

    selectStar(e) {
      if (this.data.saving) return
      const value = Number(e.currentTarget.dataset.value)
      if (!Number.isInteger(value) || value < 1 || value > 5) return
      this.setSelected(value)
      this.setData({ error: '' })
    },

    submit() {
      if (this.data.saving || !this.data.selected) return
      if (!auth.getUser()) {
        const instance = typeof getApp === 'function' ? getApp() : null
        if (instance && typeof instance.requireLogin === 'function') {
          instance.requireLogin({ back: true, content: '登录后即可提交评价' })
        }
        this.setData({ error: '请先登录后提交评价' })
        return
      }
      const rating = this.data.selected
      this.setData({ saving: true, error: '' })
      auth.rate(rating)
        .then(user => {
          const savedRating = user && user.rating ? user.rating : rating
          this.setData({
            saving: false,
            selected: savedRating,
            stars: makeStars(savedRating),
            label: RATING_LABELS[savedRating] || ''
          })
          this.triggerEvent('submitted', { rating: savedRating, user })
          if (typeof wx !== 'undefined' && typeof wx.showToast === 'function') {
            wx.showToast({ title: '感谢你的评价', icon: 'success' })
          }
        })
        .catch(error => {
          this.setData({
            saving: false,
            error: error && error.message ? error.message : '评价提交失败，请重试'
          })
        })
    },

    noop() {}
  }
})
