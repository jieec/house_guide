const auth = require('./auth.js')

// 生成 PDF 后由 report-export 调用 showRatingDialog；
// 评价弹窗不可跳过，提交成功后才会关闭。
const data = {
  ratingVisible: false,
  ratingValue: 0
}

const pageMethods = {
  showRatingDialog() {
    const user = auth.getUser()
    this.setData({
      ratingVisible: true,
      ratingValue: user && user.rating ? user.rating : 0
    })
  },

  onRatingSubmitted(event) {
    const user = event && event.detail && event.detail.user
    const instance = typeof getApp === 'function' ? getApp() : null
    if (instance && instance.globalData && user) instance.globalData.user = user
    this.setData({
      ratingVisible: false,
      ratingValue: user && user.rating ? user.rating : (this.data.ratingValue || 0)
    })
  }
}

module.exports = { data, pageMethods }
