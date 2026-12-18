const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

function bootApp(user) {
  let definition = null
  let modal = null
  let navigated = ''
  const auth = { getUser: () => user, clearUser() {}, setUser() {} }
  const wx = {
    cloud: { init() {} },
    getStorageSync: () => null,
    setStorageSync() {},
    showModal: options => { modal = options },
    navigateTo: options => { navigated = options.url },
    redirectTo: options => { navigated = options.url },
    switchTab: options => { navigated = options.url },
    reLaunch: options => { navigated = options.url }
  }
  const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8')
  vm.runInNewContext(source, {
    App: value => { definition = value },
    wx,
    getCurrentPages: () => [],
    require: name => {
      if (name.endsWith('city-service.js')) return require('../utils/city-service')
      if (name.endsWith('auth.js')) return auth
      throw new Error('unexpected dependency ' + name)
    },
    console,
    Date,
    setTimeout,
    clearTimeout,
    encodeURIComponent
  })
  definition.onLaunch()
  return { app: definition, getModal: () => modal, getNavigated: () => navigated }
}

test('startup does not force a login redirect', () => {
  const { getNavigated } = bootApp(null)
  assert.equal(getNavigated(), '')
})

test('requireLogin opens the login page only after a protected action', () => {
  const { app, getModal, getNavigated } = bootApp(null)
  assert.equal(app.requireLogin({ redirect: '/pages/mortgage/mortgage' }), false)
  assert.ok(getModal())
  assert.equal(getNavigated(), '')
  getModal().success({ confirm: true })
  assert.match(getNavigated(), /^\/pages\/register\/register\?redirect=/)
})

test('requireLogin passes for an already logged-in user', () => {
  const { app, getModal } = bootApp({
    id: 'openid-1',
    phoneBound: true,
    phoneMasked: '138****0000'
  })
  assert.equal(app.requireLogin({ redirect: '/pages/guide/guide' }), true)
  assert.equal(getModal(), null)
})
