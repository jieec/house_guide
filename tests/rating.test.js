const test = require('node:test')
const assert = require('node:assert/strict')

const auth = require('../utils/auth.js')

test('rating rejects values outside 1-5 before calling the cloud function', async () => {
  await assert.rejects(auth.rate(0), /请选择1到5星/)
  await assert.rejects(auth.rate(6), /请选择1到5星/)
  await assert.rejects(auth.rate('not-a-number'), /请选择1到5星/)
})

test('stale mock login cache is cleared', () => {
  let stored = { id: 'mock-1', phoneBound: true, mock: true }
  global.wx = {
    getStorageSync: () => stored,
    removeStorageSync: () => { stored = null }
  }
  try {
    assert.equal(auth.getUser(), null)
    assert.equal(stored, null)
  } finally {
    delete global.wx
  }
})

test('rating calls the login cloud function and caches the returned rating', async () => {
  let stored = null
  let request = null
  global.wx = {
    getStorageSync: () => null,
    setStorageSync: (key, value) => { stored = { key, value } },
    removeStorageSync: () => {},
    cloud: {
      callFunction: async options => {
        request = options
        return {
          result: {
            ok: true,
            user: {
              id: 'openid-1',
              phoneBound: true,
              phoneMasked: '138****0000',
              rating: 4
            }
          }
        }
      }
    }
  }
  try {
    const user = await auth.rate(4)
    assert.deepEqual(request, { name: 'login', data: { action: 'rate', rating: 4 } })
    assert.equal(user.rating, 4)
    assert.equal(stored.value.rating, 4)
  } finally {
    delete global.wx
  }
})
