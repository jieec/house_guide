const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { toValuationView } = require('../utils/valuation-result')

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8')

test('both valuation pages delegate disclosure to a single shared result panel', () => {
  for (const file of ['pages/guide/guide.wxml', 'pages/houses/analyze/analyze.wxml']) {
    const wxml = read(file)
    assert.equal((wxml.match(/<valuation-panel\b/g) || []).length, 1)
    assert.doesNotMatch(wxml, /ai-generated-|AI\s*生成|人工智能生成/)
  }
  assert.match(read('pages/guide/guide.wxml'), /产权状况、入学资格和贷款条件/)
})

test('one visible badge is scoped to the result heading, outside loading and error states', () => {
  const panel = read('components/valuation-panel/index.wxml')
  assert.equal((panel.match(/AI\s*生成/g) || []).length, 1)
  assert.match(panel, /<block wx:elif="{{view}}">[\s\S]*?valuation-heading[\s\S]*?wx:if="{{view.showAiLabel}}" class="valuation-ai-label">含 AI 生成内容/)
})

for (const type of ['house', 'community']) {
  test(type + ' distinguishes a model price, model commentary and a pure rule result', () => {
    const base = { target: { type }, effectiveSource: 'rule', baselineUnitPrice: 20000, effectiveUnitPrice: 20000 }
    const view = fields => toValuationView({ ...base, ...fields })
    const model = { status: 'model_estimate', effectiveSource: 'model' }
    assert.equal(view(model).showAiLabel, true)
    assert.equal(view({ ...model, isDemo: true }).showAiLabel, false)
    for (const status of ['rule_only', 'insufficient_data', 'processing', 'failed']) {
      assert.equal(view({ status, summary: '按规则测算' }).showAiLabel, false)
    }
    const review = { status: 'needs_review', modelUnitPrice: 20000 }
    assert.equal(view(review).showAiLabel, false)
    assert.equal(view({ ...review, modelUnitPrice: 21000 }).showAiLabel, true)
    const mixed = view({ ...review, modelEstimate: { buyerAdvice: '建议对比同户型成交价。' } })
    assert.equal(mixed.showAiLabel, true)
    assert.equal(mixed.sourceLabel, '按估价规则测算')
  })
}

test('PDF layout retains its existing AI-generated label', () => {
  assert.ok(read('utils/valuation-layout.js').includes('AI生成'))
})
