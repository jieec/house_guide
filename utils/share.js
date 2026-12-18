const DEFAULT_TITLE = '房产价值评估｜小区报告与单套房估价'
const DEFAULT_IMAGE = '/images/云中水獭.jpg'

function withQuery(path, query) {
  if (!query) return path
  return path + (path.indexOf('?') >= 0 ? '&' : '?') + query
}

function encodeQuery(params) {
  return Object.keys(params || {})
    .filter(key => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .map(key => encodeURIComponent(key) + '=' + encodeURIComponent(String(params[key])))
    .join('&')
}

// 对应微信小程序页面生命周期 onShareAppMessage：分享小程序卡片/链接给好友。
function appMessage(options = {}) {
  return {
    title: options.title || DEFAULT_TITLE,
    path: withQuery(options.path || '/pages/index/index', options.query || ''),
    imageUrl: options.imageUrl || DEFAULT_IMAGE
  }
}

// 对应微信小程序页面生命周期 onShareTimeline：分享到朋友圈。
function timeline(options = {}) {
  return {
    title: options.title || DEFAULT_TITLE,
    query: options.query || '',
    imageUrl: options.imageUrl || DEFAULT_IMAGE
  }
}

function enableShareMenu() {
  if (typeof wx === 'undefined' || typeof wx.showShareMenu !== 'function') return
  wx.showShareMenu({
    withShareTicket: true,
    menus: ['shareAppMessage', 'shareTimeline']
  })
}

module.exports = {
  DEFAULT_TITLE,
  DEFAULT_IMAGE,
  appMessage,
  timeline,
  enableShareMenu,
  encodeQuery
}
