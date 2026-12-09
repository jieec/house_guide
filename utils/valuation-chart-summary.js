const { numberText, palette } = require('./valuation-chart-layout')

// Keep each series on its own scale: sale quotes are per square metre and
// rental quotes are per square metre per month. Tick marks represent homes.
function planRangeOverview(ctx, font, charts, width) {
  const groups = []
  for (const chart of charts) {
    if (chart.kind !== 'observations' || !['listing', 'rent'].includes(chart.tone) || !Number.isFinite(chart.median)) continue
    const values = (chart.rows || []).map(row => row?.value).filter(value => Number.isFinite(value) && value > 0)
    if (values.length < 8) continue
    const low = Math.min(...values), high = Math.max(...values)
    if (chart.median < low || chart.median > high) continue
    groups.push({ chart, values, low, high })
  }
  if (!groups.length) return null

  const commands = [], gap = 12, height = 128, inset = 13
  const columns = groups.length > 1 && width >= 580 ? 2 : 1
  const cardWidth = (width - gap * (columns - 1)) / columns
  function text(value, x, y, size, color, bold = false, right = false) {
    ctx.font = font(size, bold, false)
    commands.push({ type: 'text', text: value, x: right ? x - ctx.measureText(value).width : x, y, size, color, bold })
  }
  function rect(x, y, w, h, fill, radius = 0) {
    commands.push({ type: 'rect', x, y, w, h, fill, radius })
  }
  groups.forEach(({ chart, values, low, high }, i) => {
    const x = (i % columns) * (cardWidth + gap), y = Math.floor(i / columns) * (height + gap)
    const left = x + inset, inner = cardWidth - 2 * inset, axisY = y + 62
    const accent = palette[chart.tone], ink = '#302940', muted = '#635e70'
    const position = value => high === low ? left + inner / 2 : left + (value - low) / (high - low) * inner
    rect(x, y, cardWidth, height, '#e3e0e8', 9)
    rect(x + 1, y + 1, cardWidth - 2, height - 2, '#fafafc', 8)
    text(chart.tone === 'rent' ? '出租挂牌价位' : '出售挂牌价位', left, y + 11, 18, ink, true)
    text(values.length + ' 条 · ' + chart.unit, x + cardWidth - inset, y + 15, 13, muted, false, true)
    text('短线表示逐条报价，粗线表示中位数', left, y + 36, 12, muted)
    if (high > low) rect(left, axisY, inner, 2, '#dad6e0', 1)
    for (const value of values) rect(position(value) - .65, axisY - 4, 1.3, 10, accent)
    rect(position(chart.median) - 2, axisY - 10, 4, 22, accent, 2)
    const metrics = [['最低', low], ['中位数', chart.median], ['最高', high]]
    metrics.forEach(([label, value], n) => {
      const at = left + n * inner / metrics.length
      text(label, at, y + 78, 13, muted)
      const amount = numberText(value)
      ctx.font = font(17, true, false)
      const size = Math.min(17, Math.floor(17 * (inner / metrics.length - 5) / ctx.measureText(amount).width))
      text(amount, at, y + 98, size, n === 1 ? accent : ink, true)
    })
  })
  const rowCount = Math.ceil(groups.length / columns)
  return { commands, height: rowCount * height + (rowCount - 1) * gap }
}

module.exports = { planRangeOverview }
