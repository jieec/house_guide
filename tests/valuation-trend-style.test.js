const test = require('node:test')
const assert = require('node:assert/strict')
const { planValuationChart } = require('../utils/valuation-chart-layout')

function plot(dayOffsets, width = 666) {
  const start = Date.UTC(2026, 6, 21) / 86400000
  const points = dayOffsets.map((delta, i) => ({
    x: start + delta, label: new Date((start + delta) * 86400000).toISOString().slice(0, 10),
    value: [14297, 13301, 14019, 14022][i], count: i + 1
  }))
  const ctx = { font: '', measureText(s) {
    return { width: Number(this.font.match(/\d+/)[0]) * Array.from(s).reduce((n,c) => n + (c.codePointAt(0) > 255 ? 1 : .56), 0) }
  } }
  const [block] = planValuationChart(ctx, size => size + 'px', { kind: 'timeSeries', period: 'day', title: '成交单价', unit: '元/㎡', points }, width, 878)
  return { block, points }
}

test('sparse observations carry exact values close to their dots with a directly labelled date axis', () => {
  const { block, points } = plot([0, 8, 9])
  const printed = block.commands.filter(c => c.type === 'text')
  const dots = block.commands.filter(c => c.type === 'dot')
  const dates = []
  points.forEach((p, i) => {
    const exact = printed.filter(c => c.text === p.value.toLocaleString('en-US'))
    assert.equal(exact.length, 1)
    assert.ok(Math.abs(exact[0].y - dots[i].y) < 33, 'price remains beside its point')
    const date = printed.find(c => c.text === p.label)
    assert.ok(date)
    const count = printed.find(c => c.text === p.count + ' 笔')
    assert.ok(count && Math.abs(count.y - dots[i].y) < 33)
    assert.ok(Math.abs(count.x - exact[0].x) < 80)
    dates.push(date)
  })
  dates.slice(1).forEach((date, i) => assert.ok(date.x - dates[i].x > 75, 'full dates remain horizontally separate'))
})

test('sparse day plots center two to four evenly spaced observations even across a year boundary', () => {
  for (const offsets of [[0, 210], [0, 8, 362], [0, 360, 361, 362]]) {
    const { block, points } = plot(offsets)
    const dots = block.commands.filter(c => c.type === 'dot')
    const printed = block.commands.filter(c => c.type === 'text')
    const axis = block.commands.find(c => c.type === 'rect' && c.fill === '#c6c2cd')
    assert.ok(axis)
    const firstGap = dots[1].x - dots[0].x
    assert.ok(firstGap < axis.w / 3, 'the sparse pair must not span the page')
    assert.ok(Math.abs((dots[0].x + dots.at(-1).x) / 2 - (axis.x + axis.w / 2)) < 1e-8)
    dots.forEach((point, i) => {
      if (i) assert.ok(Math.abs(point.x - dots[i-1].x - firstGap) < 1e-8)
      const date = printed.find(c => c.text === points[i].label)
      assert.ok(date && Math.abs(date.x - point.x) < 45)
    })
  }
})

test('a half-width card shows the calendar year and month/day for all four points', () => {
  const width = 320
  const { block, points } = plot([0, 180, 361, 362], width)
  const printed = block.commands.filter(c => c.type === 'text')
  points.forEach(p => {
    assert.ok(printed.some(c => c.text === p.label.slice(0, 4)))
    assert.ok(printed.some(c => c.text === p.label.slice(5)))
    assert.ok(printed.some(c => c.text === p.value.toLocaleString('en-US')))
    assert.ok(printed.some(c => c.text === p.count + ' 笔'))
  })
  printed.forEach(c => assert.ok(c.x >= 0 && c.x + c.size * Array.from(c.text).reduce(
    (sum, ch) => sum + (ch.codePointAt(0) > 255 ? 1 : .56), 0) <= width + .001))
})
