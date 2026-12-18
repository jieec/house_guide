const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const ratingGate = require('../utils/rating-gate.js')

test('PDF export triggers the rating dialog only after the export succeeds', () => {
  const source = fs.readFileSync(path.join(root, 'utils/report-export.js'), 'utf8')
  assert.match(source, /openDocument\([\s\S]*showRatingDialog/)
  assert.ok(source.includes("if (typeof page.showRatingDialog === 'function') page.showRatingDialog"))
})

test('rating gate shows a non-dismissible dialog and saves the submitted rating state', () => {
  const previousWx = global.wx
  const previousGetApp = global.getApp
  let stored = { id: 'openid-1', phoneBound: true, rating: 4 }
  global.wx = {
    getStorageSync: () => stored,
    setStorageSync: (key, value) => { stored = value },
    removeStorageSync: () => {}
  }
  global.getApp = () => ({ globalData: {} })
  try {
    const page = {
      data: Object.assign({}, ratingGate.data),
      setData(patch) { Object.assign(this.data, patch) }
    }
    ratingGate.pageMethods.showRatingDialog.call(page)
    assert.equal(page.data.ratingVisible, true)
    assert.equal(page.data.ratingValue, 4)
    ratingGate.pageMethods.onRatingSubmitted.call(page, { detail: { user: { rating: 5 } } })
    assert.equal(page.data.ratingVisible, false)
    assert.equal(page.data.ratingValue, 5)
  } finally {
    if (previousWx === undefined) delete global.wx
    else global.wx = previousWx
    if (previousGetApp === undefined) delete global.getApp
    else global.getApp = previousGetApp
  }
})

test('rating dialog has no skip/close control and requires a star before submit', () => {
  const wxml = fs.readFileSync(path.join(root, 'components/rating-dialog/index.wxml'), 'utf8')
  assert.ok(wxml.includes('请为本次体验评分'))
  assert.ok(wxml.includes('disable') || wxml.includes('disabled'))
  assert.ok(wxml.includes('catchtap="noop"'))
  assert.equal(/close|skip|跳过|暂不/.test(wxml), false)
})

test('all PDF export pages register the rating dialog', () => {
  const pages = ['guide/guide', 'houses/analyze/analyze', 'basic/basic', 'analysis/analysis', 'conclusion/conclusion', 'finance/finance']
  for (const page of pages) {
    const json = fs.readFileSync(path.join(root, 'pages', page + '.json'), 'utf8')
    const wxml = fs.readFileSync(path.join(root, 'pages', page + '.wxml'), 'utf8')
    assert.ok(json.includes('rating-dialog'), page + ' json missing rating-dialog')
    assert.ok(wxml.includes('<rating-dialog'), page + ' wxml missing rating-dialog')
  }
})
