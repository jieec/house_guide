const cloud = require('wx-server-sdk')

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database()
const USERS = 'users'

function fail(code, error) {
  return { ok: false, code, error }
}

function maskPhone(phone) {
  return phone && phone.length >= 7 ? phone.slice(0, 3) + '****' + phone.slice(-4) : ''
}

function publicUser(doc) {
  if (!doc) return null
  return {
    id: String(doc._id || ''),
    phoneMasked: doc.phoneMasked || maskPhone(doc.phone || ''),
    phoneBound: !!doc.phone,
    createdAt: doc.createdAt || '',
    updatedAt: doc.updatedAt || ''
  }
}

async function readUser(openid) {
  try {
    const res = await db.collection(USERS).doc(openid).get()
    return res && res.data ? res.data : null
  } catch (error) {
    const message = String(error && (error.errMsg || error.message) || '')
    if (/not.?exist|not.?found|不存在/i.test(message)) return null
    throw error
  }
}

async function bindPhone(openid, code) {
  if (!code || typeof code !== 'string' || code.length > 512) return fail('MISSING_PHONE_CODE', '缺少手机号授权码')
  let phoneInfo
  try {
    const result = await cloud.openapi.phonenumber.getPhoneNumber({ code })
    phoneInfo = result && result.phoneInfo
  } catch (error) {
    const message = String(error && (error.errMsg || error.message) || '')
    return fail(/permission|denied|not authorized/i.test(message) ? 'PHONE_PERMISSION_DENIED' : 'PHONE_EXCHANGE_FAILED', '手机号授权失败，请重试')
  }
  const phone = phoneInfo && (phoneInfo.purePhoneNumber || phoneInfo.phoneNumber)
  if (!phone || !/^1\d{10}$/.test(String(phone))) return fail('PHONE_INVALID', '微信未返回有效手机号')

  const previous = await readUser(openid)
  const now = new Date().toISOString()
  const doc = {
    phone: String(phone),
    phoneMasked: maskPhone(String(phone)),
    countryCode: String(phoneInfo.countryCode || '86'),
    updatedAt: now,
    lastLoginAt: now
  }
  if (!previous) doc.createdAt = now
  await db.collection(USERS).doc(openid).set({ data: doc })
  return { ok: true, user: publicUser(Object.assign({ _id: openid }, previous || {}, doc)) }
}

exports.main = async event => {
  const wxContext = cloud.getWXContext()
  const openid = wxContext && wxContext.OPENID
  if (!openid) return fail('UNAUTHORIZED', '无法识别当前微信用户')

  const action = event && event.action || 'me'
  try {
    if (action === 'me') {
      const user = await readUser(openid)
      return { ok: true, user: publicUser(user) }
    }
    if (action === 'bindPhone') {
      return await bindPhone(openid, event && event.code)
    }
    if (action === 'deleteAccount') {
      await db.collection(USERS).doc(openid).remove()
      return { ok: true, user: null, deleted: true }
    }
    return fail('INVALID_ACTION', '不支持的登录操作')
  } catch (error) {
    const message = String(error && (error.errMsg || error.message) || '')
    if (/collection.*not.*exist|集合.*不存在/i.test(message)) return fail('USERS_COLLECTION_MISSING', '请先在云数据库创建 users 集合')
    return fail('LOGIN_SERVICE_ERROR', '登录服务暂时不可用，请稍后再试')
  }
}
