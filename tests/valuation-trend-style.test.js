const test = require('node:test')
const assert = require('node:assert/strict')
const { planValuationChart } = require('../utils/valuation-chart-layout')

function plot(dayOffsets) {
  const start = Date.UTC(2026, 6, 21) / 86400000
  const points = dayOffsets.map((delta, i) => ({
    x: start + delta, label: new Date((start + delta) * 86400000).toISOString().slice(0, 10),
    value: [14297, 13301, 14019, 14022][i], count: i + 1
  }))
  const ctx = { font: '', measureText(s) {
    return { width: Number(this.font.match(/\d+/)[0]) * Array.from(s).reduce((n,c) => n + (c.codePointAt(0) > 255 ? 1 : .56), 0) }
  } }
  const [block] = planValuationChart(ctx, size => size + 'px', { kind: 'timeSeries', period: 'day', title: '成交单价', unit: '元/㎡', points }, 666, 878)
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
    assert.ok(printed.some(c => c.text === p.count + ' 笔' && c.y > date.y))
    dates.push(date)
  })
  dates.slice(1).forEach((date, i) => assert.ok(date.x - dates[i].x > 75, 'full dates remain horizontally separate'))
})

test('very closely clustered irregular observations retain all precise readings outside the plot', () => {
  const { block, points } = plot([0, 360, 361, 362])
  const printed = block.commands.filter(c => c.type === 'text')
  assert.equal(block.commands.filter(c => c.type === 'dot').length, points.length)
  points.forEach((p, i) => {
    const price = printed.find(c => c.text === p.value.toLocaleString('en-US'))
    const date = printed.filter(c => c.text === p.label).at(-1)
    assert.ok(price && date)
    assert.equal(price.x, date.x, 'date stays associated with its reading')
    const next = printed.filter(c => c.text === points[i + 1]?.label).at(-1)
    if (next) assert.ok(next.x - date.x > 75)
  })
})
