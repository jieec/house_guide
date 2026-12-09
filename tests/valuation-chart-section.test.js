const test = require('node:test')
const assert = require('node:assert/strict')
const { buildPages } = require('../utils/report-layout.js')

function context() {
  return { font: '', measureText(text) {
    const size = Number(this.font.match(/(\d+)px/)[1])
    return { width: Array.from(String(text)).reduce((width, ch) => width + (ch.codePointAt(0) > 255 ? size : size * .56), 0) }
  } }
}

function report(type, comparison, observations) {
  const section = (number, title, charts) => ({ number, title, charts,
    items: [{ group: title + '资料', label: '说明', value: title + '原文。' }] })
  return {
    title: '海岸花园', reportKind: type === 'house' ? '单套房估价报告' : '小区参考估价报告',
    valuationSummary: { unitPrice: '22840' }, generatedAt: '2026-08-31',
    valuationSnapshot: { target: { type }, status: 'rule_only', effectiveUnitPrice: 22840, totalPriceYuan: 2192640 },
    sections: [section('01', '估价结论与房产概况'), section('02', '估价结果', comparison),
      section('03', '购置用途分析'), section('04', '贷款测算与交易税费'), section('附录', '市场参考明细', observations)]
  }
}

function observations(title, tone) {
  return { title, tone, kind: 'observations', unit: tone === 'rent' ? '元/㎡/月' : '元/㎡', median: (tone === 'rent' ? 40 : 19000) + 11.5,
    rows: Array.from({ length: 24 }, (_, i) => ({ label: (90 + i) + '㎡ · 3室', tone, value: (tone === 'rent' ? 40 : 19000) + i })) }
}

const comparison = { title: '预测与市场单价对照', kind: 'comparison', unit: '元/㎡',
  rows: [{ label: '预测单价', tone: 'prediction', value: 22840 }, { label: '业主挂牌', tone: 'asking', value: 17708 }] }
const dates = { title: '普通成交单价走势', kind: 'timeSeries', tone: 'sale', unit: '元/㎡', period: 'day',
  points: [[21, 14297], [29, 13301], [30, 14019]].map(([day, value]) => ({ label: '2026-07-' + day, x: day, value, count: 1 })) }
const asking = observations('出售挂牌单价', 'listing'), rents = observations('出租挂牌租金', 'rent')
const chartSection = '市场图表'
const body = page => page.commands.filter(command => command.y < 1000)
const labels = page => page.commands.filter(command => command.type === 'text').map(command => command.text)

for (const type of ['house', 'community']) {
  test(type + ' keeps price and transaction charts on one page, followed by both full lists in one chart section', () => {
    const doc = report(type, [comparison], [dates, asking, rents])
    const pages = buildPages(context(), doc)
    const charts = pages.filter(page => page.section === chartSection)
    assert.deepEqual(pages.map(page => page.section), [
      doc.sections[0].title, chartSection, chartSection
    ])
    assert.ok(labels(charts[0]).includes(comparison.title) && labels(charts[0]).includes(dates.title))
    for (const summary of ['出售挂牌价位', '出租挂牌价位']) {
      assert.ok(labels(charts[0]).includes(summary))
      assert.equal(charts.flatMap(labels).filter(label => label === summary).length, 1)
    }
    for (const series of [asking, rents]) assert.ok(labels(charts[1]).includes(series.title))
    assert.equal(charts[1].commands.filter(command => command.role === 'bar').length, 48)
    assert.deepEqual(pages[0].sections, doc.sections.map(s => s.title))
    const onlyText = buildPages(context(), report(type, [], []))
    assert.deepEqual(pages.filter(page => page.section !== chartSection).map(body), onlyText.map(body))
    assert.ok(charts.every(page => labels(page).every(label => !label.endsWith('原文。'))))
  })
}

test('a document with only unplottable series never opens an empty chart section', () => {
  const invalid = { ...comparison, rows: [{ label: '无价格', value: null }] }
  const singlePoint = { ...dates, points: dates.points.slice(0, 1) }
  const doc = report('house', [invalid], [singlePoint])
  const pages = buildPages(context(), doc)
  assert.deepEqual(pages.flatMap(page => page.sections), doc.sections.map(section => section.title))
  assert.ok(pages.every(page => page.section !== chartSection))
})

test('a range overview on a fresh sheet is immediately followed by original observations', () => {
  const doc = report('community', [], [rents])
  const charts = buildPages(context(), doc).filter(page => page.section === chartSection)
  assert.equal(charts.length, 1)
  assert.ok(labels(charts[0]).includes('出租挂牌价位') && labels(charts[0]).includes(rents.title))
  assert.ok(charts[0].commands.some(command => command.role === 'bar'))
  assert.equal(charts.flatMap(page => page.commands).filter(command => command.role === 'bar').length, 24)
})
