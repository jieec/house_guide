const test = require('node:test')
const assert = require('node:assert/strict')

const auth = require('../utils/auth.js')

function installWx(envVersion) {
  let stored = null
  let cloudCalls = 0
  global.wx = {
    getStorageSync: () => stored,
    setStorageSync: (key, value) => { stored = value },
    removeStorageSync: () => { stored = null },
    getAccountInfoSync: () => ({ miniProgram: { envVersion } }),
    cloud: {
      callFunction: async () => {
        cloudCalls += 1
        throw new Error('mock login must not call cloud')
      }
    }
  }
  return () => cloudCalls
}

test('mock login creates a local user and keeps mock ratings local', async () => {
  const cloudCalls = installWx('develop')
  try {
    const user = auth.mockLogin()
    assert.equal(user.mock, true)
    assert.equal(user.phoneBound, true)

    const rated = await auth.rate(5)
    assert.equal(rated.rating, 5)
    assert.equal(auth.getUser().rating, 5)

    await auth.deleteAccount()
    assert.equal(auth.getUser(), null)
    assert.equal(cloudCalls(), 0)
  } finally {
    delete global.wx
  }
})

test('mock login is disabled in release', () => {
  installWx('release')
  try {
    assert.equal(auth.mockLoginAllowed(), false)
    assert.equal(auth.mockLogin(), null)
  } finally {
    delete global.wx
  }
})
