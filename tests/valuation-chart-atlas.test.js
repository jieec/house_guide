const test = require('node:test')
const assert = require('node:assert/strict')
const { planChartAtlas } = require('../utils/valuation-chart-atlas.js')
const font = size => size + 'px'
const ctx = { measureText(text) {
  const size = parseFloat(this.font)
  return { width: Array.from(text).reduce((n, char) => n + (char.charCodeAt(0) > 255 ? size : size * .55), 0) }
} }
function quotes(title, tone, unit, first) {
  return { kind: 'observations', title, tone, unit, median: first + 11.5,
    subtitle: '记录日期 2026-08-24 · 按单价由低到高排列',
    rows: Array.from({ length: 24 }, (_, i) => ({
      label: (80 + i) + '㎡ · 2室 · 六期', value: first + i, tone, detail: tone === 'listing' ? '中层 · 南向' : ''
    })) }
}
const listings = quotes('出售挂牌单价', 'listing', '元/㎡', 18100)
const rents = quotes('出租挂牌租金', 'rent', '元/㎡/月', 30)
const days = [21, 29, 30].map((x, i) => ({ x, label: '2026-07-' + x, value: 15000 + i * 1000, count: 1 }))
const trend = { kind: 'timeSeries', period: 'day', title: '普通成交单价走势', tone: 'sale', unit: '元/㎡', points: days }
const comparison = { kind: 'comparison', title: '预测与市场单价对照', unit: '元/㎡',
  rows: [{ label: '本套预测', value: 20000, tone: 'prediction' }, { label: '业主挂牌', value: 18000, tone: 'asking' }] }
const saleDates = { title: '成交与出售挂牌单价（按日期）', unit: '元/㎡',
  series: [{ label: '普通成交', tone: 'sale', points: days },
    { label: '出售挂牌', tone: 'listing', points: [{ x: 55, label: '2026-08-24', value: listings.median, count: 24 }] }] }
const rentDates = { title: '出租挂牌租金（按日期）', unit: '元/㎡/月',
  series: [{ label: '出租挂牌', tone: 'rent', points: [{ x: 55, label: '2026-08-24', value: rents.median, count: 24 }] }] }

test('a two-sheet dashboard retains all quotes, date counts, trends, ranges and chart units', () => {
  const pages = planChartAtlas(ctx, font, [comparison, trend, listings, rents], [saleDates, rentDates], 666, 875)
  assert.equal(pages.length, 2)
  assert.ok(pages.every(page => page.height <= 875))
  const commands = pages.flatMap(page => page.commands)
  assert.equal(commands.filter(c => c.role === 'bar').length, 50)
  assert.equal(commands.filter(c => c.role === 'dateBar').length, 5)
  assert.equal(commands.filter(c => c.type === 'dot').length, 3)
  const base = commands.filter(c => c.role === 'dateBaseline')
  assert.equal(base.length, 2)
  assert.equal(base[0].y, base[1].y)
  assert.ok(base[0].x + base[0].w < base[1].x)
  const text = commands.filter(c => c.type === 'text').map(c => c.text)
  for (const label of ['出售挂牌价位', '出租挂牌价位', '18,123', '53', '41.5', '元/㎡', '元/㎡/月']) {
    assert.ok(text.includes(label), label)
  }
  for (const page of pages) for (const c of page.commands) {
    assert.ok(c.y >= 0 && c.y + (c.h || 0) <= page.height + .01, c.type)
  }
})

test('a long history keeps every dated bar and each value with its own unit across continuations', () => {
  const points = Array.from({ length: 90 }, (_, i) => {
    const date = new Date(Date.UTC(2026, 0, i + 1)).toISOString().slice(0, 10)
    return { x: i, label: date, count: i + 1, value: 13000 + i }
  })
  const price = { ...saleDates, series: [{ label: '普通成交', tone: 'sale', points }] }
  const pages = planChartAtlas(ctx, font, [], [price, rentDates], 666, 875)
  const commands = pages.flatMap(page => page.commands)
  assert.equal(commands.filter(c => c.role === 'dateBar').length, points.length + 1)
  assert.ok(commands.some(c => c.role === 'dateTick' && c.text === points.at(-1).label))
  assert.ok(pages.every(p => p.height <= 875))
})

test('invalid or absent series do not create an empty chart page', () => {
  assert.deepEqual(planChartAtlas(ctx, font, [], [], 666, 875), [])
  assert.deepEqual(planChartAtlas(ctx, font, [{ ...comparison, rows: [] }], [{ ...rentDates, series: [] }], 666, 875), [])
})
