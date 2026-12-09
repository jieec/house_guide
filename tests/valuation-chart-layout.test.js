const test = require('node:test')
const assert = require('node:assert/strict')
const { planValuationChart } = require('../utils/valuation-chart-layout.js')

const width = 666
function font(size, bold) {
  return (bold ? 'bold ' : '') + size + 'px sans-serif'
}
function context() {
  return {
    font: '',
    measureText(s) {
      const size = Number(this.font.match(/(\d+)px/)[1])
      return { width: Array.from(s).reduce((n, c) => n + (c.codePointAt(0) >= 256 ? size : size * .56), 0) }
    }
  }
}
function allText(chunk) { return chunk.commands.filter(c => c.type === 'text').map(c => c.text) }

test('currency values are rounded for print while zero-based bars across continuation pages keep their common scale', () => {
  const rows = Array.from({ length: 28 }, (_, i) => ({ label: '房源' + (i + 1), value: 27.10843373493976 + i, tone: 'rent' }))
  const chart = { title: '租金分布', unit: '元/㎡/月', kind: 'observations', rows }
  const chunks = planValuationChart(context(), font, chart, width, 250)
  assert.ok(chunks.length > 1)
  assert.ok(chunks.every(chunk => chunk.height <= 250 && allText(chunk).includes('28 条记录  ·  元/㎡/月')))
  const bars = chunks.flatMap(chunk => chunk.commands.filter(c => c.role === 'bar'))
  assert.equal(bars.length, rows.length)
  bars.forEach((bar, i) => {
    assert.equal(bar.type, 'rect')
    assert.equal(bar.x, bars[0].x)
    assert.ok(Math.abs(bar.w / bars[0].w - rows[i].value / rows[0].value) < 1e-9)
  })
  assert.ok(allText(chunks[0]).includes('27.11'))
  assert.ok(chunks.every(chunk => !allText(chunk).join('').includes('108433')))
})

test('a 24-record asking chart fits the A4 page body and a quote comparison never labels asking prices as sale samples', () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({ label: '94㎡ · 3室 · 六期', detail: '高层 · 南向', value: 18000 + i, tone: 'listing' }))
  const chart = { title: '小区出售挂牌', subtitle: '挂牌日期 2026-08-24', unit: '元/㎡', kind: 'observations', rows }
  const [only, next] = planValuationChart(context(), font, chart, width, 878)
  assert.equal(next, undefined)
  assert.ok(only.height <= 878)
  const comparison = planValuationChart(context(), font, { ...chart, kind: 'comparison', rows: [{ label:'本套预测', value:22840, tone:'prediction' }, { label:'业主挂牌', value:17708, tone:'asking' }] }, width, 878)[0]
  assert.ok(allText(comparison).includes('22,840') && allText(comparison).includes('17,708'))
  assert.doesNotMatch(allText(comparison).join(''), /\d 条记录|\d 笔成交/)
  assert.deepEqual(planValuationChart(context(), font, { ...chart, rows: [null, { value: NaN }, { value: 0 }] }, width, 878), [])
})

test('a long observation label flows across pages and counts its price only once', () => {
  const label = '比较'.repeat(450)
  const chart = { title:'成交价', unit:'元/㎡', kind:'observations', rows:[{ label, value:17889, tone:'sale' }] }
  const chunks = planValuationChart(context(), font, chart, width, 220)
  assert.ok(chunks.length > 1)
  assert.ok(chunks.every(c => c.height <= 220))
  assert.equal(chunks.flatMap(allText).filter(s => s === '17,889').length, 1)
  assert.equal(chunks.flatMap(allText).filter(s => /^[比较]+$/.test(s)).join(''), label)
})

test('a 24-row rent block uses slightly tighter rows beside a summary if this avoids a continuation', () => {
  const rows = Array.from({ length: 24 }, (_, i) => ({ label: '房源' + (i + 1), value: 30 + i, tone: 'rent' }))
  const chart = { title: '租赁挂牌', median: 41.5, unit: '元/㎡/月', kind: 'observations', rows }
  const [normal] = planValuationChart(context(), font, chart, width, 900)
  const gap = chunk => {
    const bars = chunk.commands.filter(c => c.role === 'bar')
    return bars[1].y - bars[0].y
  }
  assert.equal(gap(normal), 28)
  for (const delta of [1, 2]) {
    const limit = normal.height - rows.length * delta
    const chunks = planValuationChart(context(), font, chart, width, limit)
    assert.equal(chunks.length, 1)
    assert.equal(chunks[0].height, limit)
    assert.equal(gap(chunks[0]), 28 - delta)
    assert.equal(chunks[0].commands.filter(c => c.role === 'bar').length, 24)
  }
  const split = planValuationChart(context(), font, chart, width, normal.height - rows.length * 2 - 1)
  assert.ok(split.length > 1)
  assert.equal(gap(split[0]), 28)
})

function observedDay(day, price) {
  const label = '2026-07-' + day
  return { label, x: Date.parse(label + 'T00:00:00Z') / 86400000, count: 1, value: price }
}

test('July sales occupy equal chronological slots, with each full date, price and count legible', () => {
  const points = [observedDay(29, 13301), observedDay(30, 14019), observedDay(21, 14297)]
  const chart = { kind: 'timeSeries', period: 'day', title: '普通成交单价', unit: '元/㎡', points }
  const ctx = context()
  const [block] = planValuationChart(ctx, font, chart, width, 878)
  assert.ok(block.height < 300)
  const lines = block.commands.filter(c => c.type === 'line')
  const dots = block.commands.filter(c => c.type === 'dot')
  assert.equal(lines.length, 2)
  assert.equal(dots.length, 3)
  assert.ok(Math.abs(lines[0].dx - lines[1].dx) < 1e-9)
  assert.match(allText(block).join(''), /横轴按有记录的日期等距排列/)
  assert.ok(dots[1].y > dots[2].y && dots[2].y > dots[0].y)
  assert.ok(dots[1].y - dots[0].y < 40, 'ordinary observed swings must not span the whole plot')
  for (const label of ['2026-07-21', '14,297', '2026-07-29', '13,301', '2026-07-30', '14,019'])
    assert.ok(allText(block).includes(label))
  assert.equal(allText(block).filter(s => s === '1 笔').length, 3)

  const axisLabels = block.commands.filter(c => c.type === 'text' && /^07-\d{2}$/.test(c.text))
  for (let i = 1; i < axisLabels.length; i++) {
    ctx.font = font(axisLabels[i-1].size)
    assert.ok(axisLabels[i-1].x + ctx.measureText(axisLabels[i-1].text).width < axisLabels[i].x)
  }
  const operations = []
  // Exercise the same Canvas APIs used by the production render path.
  const canvas = new Proxy(ctx, { get(obj, prop) {
    return prop in obj ? obj[prop] : (...args) => operations.push([prop, ...args])
  } })
  require('../utils/report-layout.js').paintPage(canvas, { commands: [...lines, ...dots] })
  assert.equal(operations.filter(op => op[0] === 'lineTo').length, lines.length)
  assert.equal(operations.filter(op => op[0] === 'stroke').length, lines.length + dots.filter(dot => dot.stroke).length)
  assert.equal(operations.filter(op => op[0] === 'arc').length, 3)
  assert.deepEqual(operations.find(op => op[0] === 'lineTo').slice(1), [dots[1].x, dots[1].y])
})

test('unobserved quarters break the line, with no extra markers or placeholder zero prices', () => {
  const points = [[1, 14000], [3, 13500], [4, 14200]].map(([q, value]) =>
    ({ x: 2026 * 4 + q - 1, label: '2026-Q' + q, count: q, value }))
  const chart = { kind: 'timeSeries', title: '季度成交单价', period: 'quarter', unit: '元/㎡', points }
  const [block] = planValuationChart(context(), font, chart, width, 878)
  const dots = block.commands.filter(c => c.type === 'dot')
  const lines = block.commands.filter(c => c.type === 'line')
  assert.equal(dots.length, 3)
  assert.equal(lines.length, 1)
  assert.ok(Math.abs((dots[1].x - dots[0].x) / (dots[2].x - dots[1].x) - 2) < 1e-9)
  assert.doesNotMatch(allText(block).join(''), /等距排列/)
  assert.equal(lines[0].x, dots[1].x)
  assert.equal(lines[0].x + lines[0].dx, dots[2].x)
  assert.ok(allText(block).includes('8 笔  ·  元/㎡'))
  assert.ok(!allText(block).includes('2026-Q2'))
  assert.deepEqual(planValuationChart(context(), font, { ...chart, points: points.slice(0, 1) }, width, 878), [])
})

test('a dense series draws every observed day and keeps its printed date ticks apart', () => {
  const start = Date.UTC(2026, 0, 1) / 86400000
  const points = Array.from({ length: 100 }, (_, i) => ({
    x: start + i, label: new Date((start + i) * 86400000).toISOString().slice(0, 10),
    value: i === 30 ? 15000 : i === 70 ? 19000 : 16000 + i, count: 2
  }))
  const chart = { kind: 'timeSeries', title: '成交单价', unit: '元/㎡', period: 'day', points }
  const ctx = context()
  const [block] = planValuationChart(ctx, font, chart, width, 878)
  assert.equal(block.commands.filter(c => c.type === 'dot').length, points.length)
  const dates = block.commands.filter(c => c.type === 'text' && /^\d{2}-\d{2}$/.test(c.text))
  assert.ok(dates.length >= 2 && dates.length < 20)
  ctx.font = font(12)
  dates.slice(1).forEach((tick, i) => assert.ok(tick.x > dates[i].x + ctx.measureText(dates[i].text).width))
  for (const label of ['期初  2026-01-01', '最低  2026-01-31', '最高  2026-03-12', '最近  2026-04-10'])
    assert.ok(allText(block).includes(label))
})

test('five irregular daily observations use elapsed calendar time on their axis', () => {
  const days = [1, 2, 5, 13, 25]
  const points = days.map(day => observedDay(String(day).padStart(2, '0'), 13000 + day * 100))
  const [block] = planValuationChart(context(), font, { kind: 'timeSeries', period: 'day', title: '成交单价', unit: '元/㎡', points }, width, 878)
  const dots = block.commands.filter(c => c.type === 'dot')
  const firstGap = dots[1].x - dots[0].x
  for (let i = 1; i < dots.length; i++) {
    assert.ok(Math.abs((dots[i].x - dots[i-1].x) / firstGap - (days[i] - days[i-1])) < 1e-9)
  }
  assert.doesNotMatch(allText(block).join(''), /等距排列/)
})
