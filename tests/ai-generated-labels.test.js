const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')

test('guide page labels AI-generated valuation and advice near the content', () => {
  const wxml = fs.readFileSync(path.join(root, 'pages/guide/guide.wxml'), 'utf8')
  assert.ok(wxml.includes('AI生成'))
  assert.ok(wxml.includes('人工智能生成'))
  assert.ok((wxml.match(/AI生成/g) || []).length >= 2)
  assert.ok(wxml.includes('以下评分与购置建议包含人工智能生成内容'))
  assert.ok(wxml.includes('以上评分与建议包含AI生成（人工智能生成）内容'))
})

test('single-property analysis labels the valuation section and result panel', () => {
  const wxml = fs.readFileSync(path.join(root, 'pages/houses/analyze/analyze.wxml'), 'utf8')
  assert.ok(wxml.includes('AI生成'))
  assert.ok(wxml.includes('人工智能生成'))
  assert.ok(wxml.includes('以下估价与建议含人工智能生成内容'))
  assert.ok(wxml.includes('<valuation-panel'))
})

test('valuation panel and PDF layout retain AI-generated labels', () => {
  const panel = fs.readFileSync(path.join(root, 'components/valuation-panel/index.wxml'), 'utf8')
  assert.ok(panel.includes('AI生成'))
  assert.ok(panel.includes('本估价含人工智能生成内容'))
  const layout = fs.readFileSync(path.join(root, 'utils/valuation-layout.js'), 'utf8')
  assert.ok(layout.includes('AI生成'))
})
