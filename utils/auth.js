const USER_KEY = 'auth_user_v1'
const LOGIN_FUNCTION = 'login'

function parseRating(value) {
  const rating = Number(value)
  return Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : 0
}

function mockLoginAllowed() {
  try {
    if (typeof wx === 'undefined' || typeof wx.getAccountInfoSync !== 'function') return false
    const info = wx.getAccountInfoSync()
    const envVersion = info && info.miniProgram && info.miniProgram.envVersion
    return !!envVersion && envVersion !== 'release'
  } catch (_) {
    return false
  }
}

function normalizeUser(value) {
  if (!value || typeof value !== 'object') return null
  return {
    id: String(value.id || ''),
    phoneMasked: String(value.phoneMasked || ''),
    phoneBound: value.phoneBound === true,
    mock: value.mock === true,
    rating: parseRating(value.rating),
    ratingUpdatedAt: value.ratingUpdatedAt || '',
    createdAt: value.createdAt || '',
    updatedAt: value.updatedAt || ''
  }
}

function getUser() {
  try {
    const user = normalizeUser(wx.getStorageSync(USER_KEY))
    if (user && user.mock && !mockLoginAllowed()) {
      clearUser()
      return null
    }
    return user
  } catch (_) {
    return null
  }
}

function setUser(value) {
  const user = normalizeUser(value)
  if (!user || !user.phoneBound) {
    wx.removeStorageSync(USER_KEY)
    return null
  }
  wx.setStorageSync(USER_KEY, user)
  return user
}

function clearUser() {
  try { wx.removeStorageSync(USER_KEY) } catch (_) {}
}

function mockLogin() {
  if (!mockLoginAllowed()) return null
  const now = new Date().toISOString()
  return setUser({
    id: 'mock-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8),
    phoneMasked: '139****0000',
    phoneBound: true,
    mock: true,
    rating: 0,
    createdAt: now,
    updatedAt: now
  })
}

function call(action, data) {
  if (typeof wx === 'undefined' || !wx.cloud) {
    return Promise.reject(Object.assign(new Error('云服务不可用'), { code: 'CLOUD_UNAVAILABLE' }))
  }
  return wx.cloud.callFunction({
    name: LOGIN_FUNCTION,
    data: Object.assign({ action }, data || {})
  }).then(res => {
    const result = res && res.result || {}
    if (result.ok !== true) {
      throw Object.assign(new Error(result.error || '登录服务暂时不可用'), { code: result.code || 'LOGIN_FAILED' })
    }
    if (result.user) setUser(result.user)
    return result.user ? normalizeUser(result.user) : null
  }).catch(error => {
    const raw = error && (error.errMsg || error.message) || ''
    const message = /function.*not.*found|not found|未找到/i.test(raw)
      ? '登录云函数未部署，请先部署 cloudfunctions/login'
      : (raw || '登录服务不可用，请确认 login 云函数已部署')
    throw Object.assign(new Error(message), { code: error && error.code || 'LOGIN_FAILED', cause: error })
  })
}

function bindPhone(code) {
  if (!code || typeof code !== 'string') {
    return Promise.reject(Object.assign(new Error('缺少手机号授权码'), { code: 'MISSING_PHONE_CODE' }))
  }
  return call('bindPhone', { code })
}

function me() {
  const current = getUser()
  if (current && current.mock) return Promise.resolve(current)
  return call('me')
}

function deleteAccount() {
  const current = getUser()
  if (current && current.mock) {
    clearUser()
    return Promise.resolve(null)
  }
  return call('deleteAccount')
}

function rate(value) {
  const rating = Number(value)
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    return Promise.reject(Object.assign(new Error('请选择1到5星'), { code: 'INVALID_RATING' }))
  }
  const current = getUser()
  if (current && current.mock) {
    const now = new Date().toISOString()
    return Promise.resolve(setUser(Object.assign({}, current, {
      rating,
      ratingUpdatedAt: now,
      updatedAt: now
    })))
  }
  return call('rate', { rating })
}

module.exports = {
  USER_KEY,
  getUser,
  setUser,
  clearUser,
  mockLogin,
  mockLoginAllowed,
  bindPhone,
  me,
  deleteAccount,
  rate
}
