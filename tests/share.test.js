const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const share = require('../utils/share.js')
const root = path.join(__dirname, '..')

test('share app message returns a mini-program path, title and image', () => {
  const result = share.appMessage({ path: '/pages/index/index', query: share.encodeQuery({ from: 'share_home' }) })
  assert.equal(result.title, share.DEFAULT_TITLE)
  assert.equal(result.path, '/pages/index/index?from=share_home')
  assert.equal(result.imageUrl, share.DEFAULT_IMAGE)
})

test('share timeline returns a timeline query and image', () => {
  const result = share.timeline({ query: share.encodeQuery({ from: 'timeline_home' }) })
  assert.equal(result.title, share.DEFAULT_TITLE)
  assert.equal(result.query, 'from=timeline_home')
  assert.equal(result.imageUrl, share.DEFAULT_IMAGE)
})

test('share pages expose both onShareAppMessage and onShareTimeline', () => {
  const pages = [
    'index/index',
    'guide/guide',
    'houses/houses',
    'houses/community/community',
    'houses/detail/detail',
    'houses/analyze/analyze',
    'basic/basic',
    'analysis/analysis',
    'conclusion/conclusion',
    'finance/finance'
  ]
  for (const page of pages) {
    const file = path.join(root, 'pages', page + '.js')
    const source = fs.readFileSync(file, 'utf8')
    assert.match(source, /onShareAppMessage\(\)/, page + ' missing onShareAppMessage')
    assert.match(source, /onShareTimeline\(\)/, page + ' missing onShareTimeline')
    for (const match of source.matchAll(/require\(['"](\.[^'"]+)['"]\)/g)) {
      const target = path.resolve(path.dirname(file), match[1])
      assert.ok(fs.existsSync(target) || fs.existsSync(target + '.js'), page + ' has invalid require ' + match[1])
    }
  }
})
