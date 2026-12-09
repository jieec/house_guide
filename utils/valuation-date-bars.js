const { numberText, palette } = require('./valuation-chart-layout.js')

// Date groups use equal slots. Every observed category in a slot keeps its
// own median and sample count, even if several categories share the same day.
function planDateBars(ctx, font, chart, width, maxHeight) {
  function measure(text, size, bold = false) {
    ctx.font = font(size, bold, false)
    return ctx.measureText(text).width
  }
  function wrap(s, room, size, bold = false) {
    const lines = []
    let line = ''
    for (const ch of String(s || '')) {
      if (line && measure(line + ch, size, bold) > room) { lines.push(line.trimEnd()); line = '' }
      if (line || ch.trim()) line += ch
    }
    if (line) lines.push(line.trimEnd())
    return lines
  }
  const byDate = new Map(), legend = []
  let peak = 0
  for (const series of chart?.series || []) {
    const points = (series.points || []).filter(p => p && Number.isInteger(p.x) && p.label &&
      Number.isFinite(p.value) && p.value > 0 && Number.isSafeInteger(p.count) && p.count > 0)
    if (!points.length) continue
    const color = palette[series.tone] || palette.reference
    legend.push({ label: series.label, color, width: 14 + measure(series.label, 13) })
    for (const p of points) {
      if (!byDate.has(p.x)) byDate.set(p.x, { x: p.x, label: p.label, bars: [] })
      const value = numberText(p.value), count = p.count + ' 笔'
      byDate.get(p.x).bars.push({ value, count, raw: p.value, color,
        width: Math.max(measure(value, 15, true), measure(count, 12)) + 8 })
      peak = Math.max(peak, p.value)
    }
  }
  if (!byDate.size) return []

  const dates = [...byDate.values()].sort((a, b) => a.x - b.x)
  const pad = 15, ink = '#302940', muted = '#635e70', surface = '#fafafc'
  const quantum = 10 ** Math.floor(Math.log10(peak / 2))
  const limit = Math.ceil(peak / 2 / quantum) * quantum * 2 || peak
  const ticks = [0, limit / 2, limit]
  const left = pad + Math.max(...ticks.map(v => measure(numberText(v), 12))) + 9
  const plotWidth = width - pad - left
  if (plotWidth <= 0) return []
  const unitWidth = measure(chart.unit, 14)
  const titleWidth = width - pad * 2 - unitWidth - 14
  const titles = wrap(chart.title, titleWidth, 19, true)
  const caption = [chart.subtitle || '当日样本中位数', dates.length > 1 && '有记录的日期等距排列'].filter(Boolean).join(' · ')
  const captions = wrap(caption, width - pad * 2, 13)
  const captionY = 13 + Math.max(1, titles.length) * 24
  const lastCaptionY = captionY + (captions.length - 1) * 18
  const legendWidth = legend.reduce((w, item) => w + item.width + 14, -14)
  const inlineLegend = measure(captions[captions.length - 1], 13) + 16 + legendWidth <= width - pad * 2
  let lx = inlineLegend ? width - pad - legendWidth : pad, ly = lastCaptionY + (inlineLegend ? 0 : 20)
  for (const item of legend) {
    if (lx !== pad && lx + item.width > width - pad + .01) { lx = pad; ly += 19 }
    item.x = lx; item.y = ly
    lx += item.width + 14
  }
  const plotTop = ly + 52
  const plotHeight = Math.min(98, maxHeight - plotTop - 34)
  if (plotHeight < 36) return []
  const bottom = plotTop + plotHeight, height = bottom + 34

  // Largest group determines slot width within its panel. Split on dates,
  // retaining the same zero baseline and price ceiling on every continuation.
  const pages = []
  let groups = [], widest = 0
  for (const day of dates) {
    day.barWidth = Math.max(...day.bars.map(b => b.width))
    const minimum = Math.max(measure(day.label, 13) + 12, day.barWidth * day.bars.length + 8)
    const largest = Math.max(widest, minimum)
    if (groups.length && largest * (groups.length + 1) > plotWidth) {
      pages.push(groups); groups = []; widest = 0
    }
    groups.push(day)
    widest = Math.max(widest, minimum)
  }
  if (groups.length) pages.push(groups)

  return pages.map(days => {
    const commands = []
    const rect = (x, y, w, h, fill, radius = 0, role) =>
      commands.push({ type: 'rect', x, y, w, h, fill, radius, role })
    const text = (s, x, y, size, color = muted, bold = false, role) =>
      commands.push({ type: 'text', text: s, x, y, size, color, bold, role })
    const centered = (s, x, y, size, color, bold, role) =>
      text(s, x - measure(s, size, bold) / 2, y, size, color, bold, role)
    rect(0, 0, width, height, '#e3e0e8', 10)
    rect(1, 1, width - 2, height - 2, surface, 9)
    titles.forEach((s, i) => text(s, pad, 10 + i * 24, 19, ink, true))
    text(chart.unit, width - pad - unitWidth, 13, 14)
    captions.forEach((s, i) => text(s, pad, captionY + i * 18, 13))
    for (const item of legend) {
      rect(item.x, item.y + 4, 8, 8, item.color, 2)
      text(item.label, item.x + 14, item.y, 13)
    }
    for (const value of ticks) {
      const y = bottom - value / limit * plotHeight, label = numberText(value)
      text(label, left - 8 - measure(label, 12), y - 7, 12)
      rect(left, y, plotWidth, value ? .7 : 1, value ? '#e4e3e9' : '#b9b4c3', 0, value ? 'dateGrid' : 'dateBaseline')
    }
    const slot = plotWidth / days.length
    days.forEach((day, index) => {
      const center = left + (index + .5) * slot
      const lane = Math.min(slot / day.bars.length, Math.max(42, day.barWidth))
      const barWidth = Math.min(34, lane * .56)
      day.bars.forEach((bar, i) => {
        const x = center + (i - (day.bars.length - 1) / 2) * lane
        const h = bar.raw / limit * plotHeight, y = bottom - h
        rect(x - barWidth / 2, y, barWidth, h, bar.color, 2, 'dateBar')
        rect(x - bar.width / 2, y - 33, bar.width, 32, surface, 3)
        centered(bar.value, x, y - 33, 15, bar.color, true, 'datePrice')
        centered(bar.count, x, y - 16, 12, muted, false, 'dateCount')
      })
      centered(day.label, center, bottom + 9, 13, ink, false, 'dateTick')
    })
    return { height, commands }
  })
}

module.exports = { planDateBars }
