const test = require('node:test')
const assert = require('node:assert/strict')
const { assignValuationSheets } = require('../utils/valuation-sheets')
const { encodeImages } = require('../utils/pdf')

function encode(sections) {
  const pages = sections.map(section => ({ section }))
  const count = assignValuationSheets(pages)
  const image = { width: 1500, height: 2122, data: Uint8Array.of(255, 216, 255, 217) }
  const doc = Buffer.from(encodeImages(pages.map(() => image), pages.map(p => p.sheet))).toString('latin1')
  assert.equal((doc.match(/\/Type \/Page \/Parent/g) || []).length, count)
  assert.equal((doc.match(/\/Subtype \/Image/g) || []).length, pages.length)
  assert.equal((doc.match(/ Do Q/g) || []).length, pages.length)
  return { doc, pages, count }
}

test('a six-page report retains six individual portrait A4 sheets', () => {
  const { doc, pages } = encode(['首页', '市场图表', '市场图表', '预算', '明细', '明细'])
  assert.deepEqual(pages.map(p => p.sheet), [0, 1, 2, 3, 4, 5])
  assert.equal((doc.match(/MediaBox \[0 0 595\.28 841\.89\]/g) || []).length, 6)
})

test('unusually long records retain every panel at print size within six physical sheets', () => {
  const { doc, pages, count } = encode(['首页', ...Array(5).fill('市场图表'), ...Array(14).fill('明细')])
  assert.equal(count, 6)
  assert.equal(pages.filter(p => p.sheet === 0).length, 1)
  const types = new Map(pages.map(p => [p.sheet, p.section]))
  assert.ok(pages.every(p => types.get(p.sheet) === p.section))
  assert.match(doc, /MediaBox \[0 0 1190\.56 /)
  assert.equal((doc.match(/q 595\.\d+ 0 0 841\.\d+/g) || []).length, pages.length)
})
