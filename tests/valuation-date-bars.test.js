const test = require('node:test')
const assert = require('node:assert/strict')
const { planDateBars } = require('../utils/valuation-date-bars.js')
const { numberText, palette } = require('../utils/valuation-chart-layout.js')

const font = (size, bold) => (bold ? 'bold ' : '') + size + 'px sans-serif'
const ctx = { measureText(s) {
  const size = Number(this.font.match(/(\d+)px/)[1])
  return { width: Array.from(s).reduce((w, ch) => w + (ch.charCodeAt(0) > 255 ? size : size * .56), 0) }
} }
function point(label, value, count) {
  return { label, x: Date.parse(label + 'T00:00:00Z') / 86400000, value, count }
}
function byRole(panel, role) { return panel.commands.filter(c => c.role === role) }
function center(c) { ctx.font = font(c.size, c.bold); return c.x + ctx.measureText(c.text).width / 2 }
function equal(a, b) { assert.ok(Math.abs(a - b) < .001, a + ' ≠ ' + b) }

test('calendar bars order the observed dates, center each group and retain independent medians for each category', () => {
  const sale = { label: '普通成交', tone: 'sale', points: [
    point('2026-07-30', 14019, 1), point('2026-07-21', 14297, 1), point('2026-07-29', 13301, 1)] }
  const listing = { label: '出售挂牌', tone: 'listing', points: [point('2026-08-24', 17978, 24)] }
  const auction = { label: '法拍成交', tone: 'auction', points: [point('2026-08-24', 13000, 2)] }
  const [panel, next] = planDateBars(ctx, font, { title: '小区买卖单价', unit: '元/㎡', series: [sale, listing, auction] }, 666, 900)
  assert.equal(next, undefined)
  assert.ok(panel.height >= 200 && panel.height <= 235)
  const ticks = byRole(panel, 'dateTick')
  assert.deepEqual(ticks.map(t => t.text), ['2026-07-21', '2026-07-29', '2026-07-30', '2026-08-24'])
  equal(center(ticks[1]) - center(ticks[0]), center(ticks[3]) - center(ticks[2]))
  const bars = byRole(panel, 'dateBar'), labels = byRole(panel, 'datePrice'), counts = byRole(panel, 'dateCount')
  assert.deepEqual(bars.map(b => b.fill), [palette.sale, palette.sale, palette.sale, palette.listing, palette.auction])
  assert.deepEqual(labels.map(l => l.text), ['14,297', '13,301', '14,019', '17,978', '13,000'])
  assert.deepEqual(counts.map(l => l.text), ['1 笔', '1 笔', '1 笔', '24 笔', '2 笔'])
  const [base] = byRole(panel, 'dateBaseline')
  assert.ok(panel.commands.some(c => c.text === '0'))
  assert.ok(panel.commands.some(c => c.text?.includes('有记录的日期等距排列')))
  bars.forEach((bar, i) => {
    equal(bar.y + bar.h, base.y)
    equal(center(labels[i]), bar.x + bar.w / 2)
    equal(center(counts[i]), center(labels[i]))
    assert.ok(labels[i].y + labels[i].size < counts[i].y && counts[i].y + counts[i].size <= bar.y)
  })
  equal((center(labels[3]) + center(labels[4])) / 2, center(ticks[3]))
  assert.ok(labels[3].x + 2 * (center(labels[3]) - labels[3].x) < labels[4].x)
})

test('one dated rent observation yields one centered bar with the correct unit, price precision and sample count', () => {
  const series = [{ label: '租赁挂牌', tone: 'rent', points: [point('2026-08-24', 52.307692, 24)] }]
  const [panel] = planDateBars(ctx, font, { title: '租赁挂牌单价', unit: '元/㎡/月', series }, 666, 900)
  const [bar] = byRole(panel, 'dateBar'), [base] = byRole(panel, 'dateBaseline')
  equal(bar.x + bar.w / 2, base.x + base.w / 2)
  assert.equal(bar.fill, palette.rent)
  assert.deepEqual(byRole(panel, 'datePrice').map(c => c.text), ['52.31'])
  assert.deepEqual(byRole(panel, 'dateCount').map(c => c.text), ['24 笔'])
  assert.deepEqual(byRole(panel, 'dateTick').map(c => c.text), ['2026-08-24'])
  assert.ok(panel.commands.some(c => c.text === '元/㎡/月'))
  assert.ok(!panel.commands.some(c => /走势|等距/.test(c.text || '')))
  assert.deepEqual(planDateBars(ctx, font, { title: '租金', unit: '元/㎡/月', series: [] }, 666, 900), [])
})

test('dense dates continue at the same scale, with complete labels, on narrower cards', () => {
  const sales = Array.from({ length: 25 }, (_, i) => point('2026-08-' + String(i + 1).padStart(2, '0'), 4000 + i * 1000, i + 1))
  const auctions = sales.map(p => ({ ...p, value: p.value * .7 }))
  const chart = { title: '小区房屋成交及出售挂牌单价', subtitle: '每柱为当日同类收录记录的中位数 · 12 条记录的单价或日期不符合入图条件', unit: '元/㎡', series: [
    { label: '普通成交', tone: 'sale', points: sales }, { label: '法拍成交', tone: 'auction', points: auctions }] }
  const panels = planDateBars(ctx, font, chart, 320, 280)
  assert.ok(panels.length > 1)
  assert.deepEqual(panels.flatMap(p => byRole(p, 'dateTick')).map(t => t.text), sales.map(p => p.label))
  const allBars = panels.flatMap(p => byRole(p, 'dateBar'))
  assert.equal(allBars.length, sales.length * 2)
  allBars.forEach((b, i) => equal(b.h / allBars[0].h, (i % 2 ? auctions : sales)[Math.floor(i/2)].value / sales[0].value))
  assert.deepEqual(panels.flatMap(p => byRole(p, 'datePrice')).map(t => t.text), sales.flatMap((p, i) => [numberText(p.value), numberText(auctions[i].value)]))
  for (const panel of panels) {
    assert.ok(panel.height <= 280)
    const text = panel.commands.filter(c => c.type === 'text').map(c => c.text).join('').replace(/\s+/g,'')
    assert.ok(text.includes('12条记录的单价或日期不符合入图条件') && text.includes('有记录的日期等距排列'))
    for (const cmd of panel.commands.filter(c => c.type === 'text')) {
      assert.ok(cmd.x >= 0 && cmd.x + 2 * (center(cmd) - cmd.x) <= 320)
      assert.ok(cmd.y >= 0 && cmd.y + cmd.size <= panel.height)
    }
  }
})
