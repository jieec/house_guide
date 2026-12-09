// A chart is laid out before the PDF chooses a page. Coordinates are local to
// the block, and the scale is shared by all continuations of the same chart.
const ink = '#302940', muted = '#635e70', rule = '#ddd9e2', guide = '#e4e2e8'
const palette = {
  prediction: '#3f325d', asking: '#9c672d', listing: '#9c672d',
  sale: '#276961', rent: '#53638e', auction: '#78654a', reference: '#736b80'
}

function axisMaximum(value) {
  const power = 10 ** Math.floor(Math.log10(value))
  const factor = [1, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * power >= value)
  return Number.isFinite(factor * power) ? factor * power : value
}

function numberText(value) {
  // A computed unit rent may contain many fractional digits; bar geometry
  // keeps its raw precision while the printed amount uses currency precision.
  if (value > 0 && value < .005) return '<0.01'
  if (value >= 1e15) return value.toExponential(2)
  const [integer, fraction] = Number(value.toFixed(2)).toString().split('.')
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? '.' + fraction : '')
}

// Use a window of at least half the highest price, with legible round ticks.
// This keeps a small fluctuation visible without stretching it over the plot.
function priceTicks(low, high) {
  const span = Math.max(high - low, high / 2)
  const step = axisMaximum(span / 3)
  const lower = Math.max(0, Math.floor(((high + low) / 2 - 1.5 * step) / step) * step)
  const upper = Math.max(lower + 3 * step, Math.ceil(high / step) * step)
  const ticks = []
  for (let i = 0; i <= Math.round((upper - lower) / step); i++) ticks.push(lower + i * step)
  return ticks
}

function timeSeries(chart, width, maxHeight, measure, wrap) {
  const points = (chart.points || []).filter(p => p && Number.isInteger(p.x) && p.label &&
    Number.isFinite(p.value) && p.value > 0 && Number.isInteger(p.count) && p.count > 0).sort((a, b) => a.x - b.x)
  if (points.length < 2 || points.some((p, i) => i && p.x === points[i - 1].x)) return []
  const first = points[0], last = points[points.length - 1]
  const color = palette[chart.tone] || palette.sale
  const minPoint = points.reduce((a, b) => a.value <= b.value ? a : b)
  const maxPoint = points.reduce((a, b) => a.value >= b.value ? a : b)
  const ticks = priceTicks(minPoint.value, maxPoint.value)
  const ymin = ticks[0], ymax = ticks[ticks.length - 1]
  if (!Number.isFinite(ymin) || !Number.isFinite(ymax) || ymax <= ymin) return []
  const totalCount = points.reduce((n, p) => n + p.count, 0)
  const meta = totalCount + ' 笔  ·  ' + chart.unit
  const metaWidth = measure(meta, 14)
  const inset = 16, surface = '#fafafc', grid = '#e4e3e9'
  const titles = wrap(chart.title, width - metaWidth - inset * 2 - 20, 21, true)
  const equalDates = chart.period === 'day' && points.length <= 4
  const caption = [chart.subtitle, equalDates && '横轴按有记录的日期等距排列'].filter(Boolean).join(' · ')
  const subtitles = wrap(caption, width - inset * 2, 14)
  const subY = 13 + Math.max(1, titles.length) * 27
  const plotTop = subY + subtitles.length * 18 + 17
  const plotHeight = Math.min(114, maxHeight - plotTop - 88)
  if (plotHeight < 50) return []
  const bottom = plotTop + plotHeight
  const left = Math.max(...ticks.map(value => measure(numberText(value), 12))) + inset + 13
  const right = width - inset - (equalDates ? 0 : 32)
  const slot = Math.min(118, (right - left) / points.length)
  const px = equalDates
    ? p => (left + right) / 2 + (points.indexOf(p) - (points.length - 1) / 2) * slot
    : p => left + (p.x - first.x) / (last.x - first.x) * (right - left)
  const py = value => bottom - (value - ymin) / (ymax - ymin) * plotHeight
  const commands = []
  const text = (s, x, y, size, fill = muted, bold = false) =>
    commands.push({ type: 'text', text: s, x, y, size, color: fill, bold })
  const rect = (x, y, w, h, fill, radius = 0) => commands.push({ type: 'rect', x, y, w, h, fill, radius })
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))
  const centerText = (s, x, y, size, fill, bold) => text(s, x - measure(s, size, bold) / 2, y, size, fill, bold)
  titles.forEach((s, i) => text(s, inset, 11 + i * 27, 21, ink, true))
  text(meta, width - inset - metaWidth, 16, 14)
  subtitles.forEach((s, i) => text(s, inset, subY + i * 18, 14))

  for (const value of ticks) {
    const y = py(value), label = numberText(value)
    text(label, left - 9 - measure(label, 12), y - 7, 12)
    rect(left, y, right - left, value === ymin ? 1 : .65, value === ymin ? '#c6c2cd' : grid)
  }
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i]
    if (chart.period === 'quarter' && b.x - a.x !== 1) continue
    commands.push({ type: 'line', x: px(a), y: py(a.value), dx: px(b) - px(a), dy: py(b.value) - py(a.value), stroke: color, lineWidth: 2.8 })
  }
  const radius = Math.min(4.6, Math.max(1.7, (right - left) / points.length / 4))
  const ring = radius >= 4 ? { stroke: surface, lineWidth: 1.5 } : {}
  for (const p of points) commands.push({ type: 'dot', x: px(p), y: py(p.value), radius, fill: color, ...ring })

  // On a narrow card a two-line year/month-day still identifies each date.
  const splitDates = equalDates && points.some(p => measure(p.label, 13) + 8 > slot)
  const labels = points.length <= 4 ? points.map(p => {
    const display = splitDates ? [p.label.slice(0, 4), p.label.slice(5)] : [p.label]
    const w = Math.max(...display.map(s => measure(s, 13)), equalDates ? 0 : measure(p.count + ' 笔', 12))
    return { p, display, w, x: clamp(px(p) - w / 2, inset, width - inset - w) }
  }) : []
  for (let i = labels.length - 2; i >= 0; i--) labels[i].x = Math.min(labels[i].x, labels[i+1].x - labels[i].w - 9)
  let inline = labels.length > 0 && labels.every(l => l.x >= inset && Math.abs(l.x + l.w / 2 - px(l.p)) <= Math.min(32, l.w * .46))
  const prices = []
  if (inline) {
    // Try both sides of the line. A trough's label usually has the most
    // space underneath, while an endpoint or a peak is easier to read above.
    const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
    const marks = points.map(p => ({ x: px(p) - 6, y: py(p.value) - 6, w: 12, h: 12 }))
    for (let i = 0; i < points.length; i++) {
      const p = points[i], value = numberText(p.value)
      const priceWidth = measure(value, 16, true)
      const count = equalDates ? p.count + ' 笔' : ''
      const countWidth = count ? measure(count, 12) : 0
      const stackCount = count && priceWidth + countWidth + 22 > slot
      const w = (stackCount ? Math.max(priceWidth, countWidth) : priceWidth + (count ? countWidth + 7 : 0)) + 10
      const h = stackCount ? 36 : 21
      const trough = i > 0 && i < points.length - 1 && p.value <= points[i-1].value && p.value <= points[i+1].value
      const above = py(p.value) - h - 8, below = py(p.value) + 8
      const x = clamp(px(p) - w / 2, left, width - inset - w)
      const positions = (trough ? [below, above] : [above, below]).map(y =>
        ({ x, y, w, h, value, count, countX: stackCount ? x + 5 : x + 12 + priceWidth, countY: y + (stackCount ? 20 : 4) }))
      const position = positions.find(b => b.y >= plotTop - 4 && b.y + b.h < bottom &&
        ![...marks, ...prices].some(a => overlap(a, b)))
      if (!position) { inline = false; break }
      prices.push(position)
    }
  }

  let height
  if (inline) {
    for (const tag of prices) {
      rect(tag.x, tag.y, tag.w, tag.h, surface, 5)
      text(tag.value, tag.x + 5, tag.y + 1, 16, color, true)
      if (tag.count) text(tag.count, tag.countX, tag.countY, 12)
    }
    for (const {p, x, w, display} of labels) {
      rect(px(p), bottom + 1, 1, 4, '#aaa4b3')
      display.forEach((s, i) => centerText(s, x + w / 2, bottom + 10 + i * 17, 13, ink))
      if (!equalDates) centerText(p.count + ' 笔', x + w / 2, bottom + 29, 12, muted)
    }
    height = bottom + (equalDates && !splitDates ? 38 : 55)
  } else {
    // If point labels collide, selected full readings move into a separate strip.
    const shortDate = p => chart.period === 'day' && first.label.slice(0, 4) === last.label.slice(0, 4) ? p.label.slice(5) : p.label
    function tickLabel(p) {
      const label = shortDate(p), w = measure(label, 12)
      return { x: clamp(px(p) - w / 2, inset, width - inset - w), w, label }
    }
    const lastTick = tickLabel(last)
    let occupied = -Infinity
    for (const p of points) {
      const b = tickLabel(p)
      if (p !== first && p !== last && (b.x < occupied + 14 || b.x + b.w + 14 > lastTick.x)) continue
      text(b.label, b.x, bottom + 6, 12)
      occupied = b.x + b.w
    }
    const rowY = bottom + 30
    rect(inset, rowY, width - inset * 2, 1, rule)
    const readings = points.length <= 4 ? points : [...new Set([first, minPoint, maxPoint, last])].sort((a, b) => a.x - b.x)
    const cell = (width - inset * 2) / readings.length
    readings.forEach((p, i) => {
      const x = inset + i * cell + (i ? 8 : 0)
      if (i) rect(x - 8, rowY + 10, 1, 29, rule)
      const tag = points.length <= 4 ? '' : p === first ? '期初  ' : p === last ? '最近  ' : p === minPoint ? '最低  ' : '最高  '
      text(tag + p.label, x, rowY + 7, 13)
      const value = numberText(p.value)
      text(value, x, rowY + 25, 16, ink, true)
      text(p.count + ' 笔', x + measure(value, 16, true) + 8, rowY + 28, 12)
    })
    height = rowY + 55
  }
  commands.unshift({ type: 'rect', x: 0, y: 0, w: width, h: height, radius: 10, fill: '#e3e0e8' },
    { type: 'rect', x: 1, y: 1, w: width - 2, h: height - 2, radius: 9, fill: surface })
  return [{ height, commands }]
}

function planValuationChart(ctx, font, chart, width, maxHeight) {
  function measure(s, size, bold = false) {
    ctx.font = font(size, bold, false)
    return ctx.measureText(s).width
  }
  function wrap(s, space, size, bold = false) {
    const lines = []
    for (const paragraph of String(s || '').split(/\r?\n/)) {
      let current = ''
      const tokens = paragraph.match(/[\dA-Za-z]+(?:[.,:/–-][\dA-Za-z]+)*|\S|\s+/gu) || []
      for (const token of tokens) {
        if (current && measure(current + token, size, bold) > space) {
          lines.push(current.trimEnd()); current = ''
        }
        if (!current && !token.trim()) continue
        for (const ch of token) {
          if (current && measure(current + ch, size, bold) > space) {
            lines.push(current.trimEnd()); current = ''
          }
          current += ch
        }
      }
      if (current.trim()) lines.push(current.trimEnd())
    }
    return lines
  }

  if (chart?.kind === 'timeSeries') return timeSeries(chart, width, maxHeight, measure, wrap)
  const rows = (chart?.rows || []).filter(row => row && Number.isFinite(row.value) && row.value > 0)
  if (!rows.length) return []
  const compact = chart.kind === 'observations'
  const pad = 12, labelSize = compact ? 15 : 16, detailSize = 13, valueSize = compact ? 16 : 17
  const limit = axisMaximum(rows.reduce((max, row) => Math.max(max, row.value), 0))

  const metadata = [compact ? rows.length + ' 条记录' : '', chart.unit].filter(Boolean).join('  ·  ')
  const metaWidth = measure(metadata, 14)
  const titles = wrap(chart.title, width - metaWidth - pad * 2 - 24, 21, true)
  const titleBottom = 8 + Math.max(1, titles.length) * 27
  const hasMedian = compact && Number.isFinite(chart.median) && chart.median > 0 && chart.median <= limit
  const medianLabel = hasMedian ? '本组中位数 ' + numberText(chart.median) : ''
  const badgeWidth = hasMedian ? measure(medianLabel, 15, true) + 26 : 0
  const sideBySide = hasMedian && width - pad * 2 - badgeWidth > 220
  const captionX = pad + (sideBySide ? badgeWidth + 12 : 0)
  const subtitles = wrap(chart.subtitle, width - captionX - pad, 14)
  const captionY = titleBottom + (hasMedian && !sideBySide ? 26 : 0)
  const headingHeight = Math.max(captionY + subtitles.length * 19, titleBottom + (hasMedian ? 24 : 0)) + 8
  const headerHeight = headingHeight + 29
  const labelWidth = Math.round(width * (compact ? .405 : .40))
  const barX = labelWidth + 2 * pad
  const displayed = rows.map(row => numberText(row.value))
  const valueWidth = Math.max(52, ...displayed.map((value, i) => measure(value, rows[i].tone === 'prediction' ? 21 : valueSize, true)))
  const barWidth = width - barX - valueWidth - pad * 3
  if (barWidth <= 0) return []
  const lineHeight = compact ? 16 : 18
  const minRowHeight = compact ? 28 : 38
  const rowPadding = compact ? 4 : 7
  const available = maxHeight - headerHeight - 2
  const linesPerPage = Math.max(1, Math.floor((available - rowPadding) / lineHeight))

  // Preserve long archived descriptions across sheets without redrawing a
  // second bar that could be mistaken for a second observation.
  const segments = []
  rows.forEach((row, index) => {
    const strong = row.tone === 'prediction'
    const label = String(row.label || '')
    const detail = String(row.detail || '')
    const labelLines = wrap(label, labelWidth, labelSize, strong)
    const lines = labelLines.map(text => ({ text, size: labelSize, bold: strong, color: ink }))
    if (detail) {
      if (compact && labelLines.length === 1 && measure(label, labelSize, strong) + 10 + measure(detail, detailSize) <= labelWidth) {
        lines[0].inline = { text: detail, offset: measure(label, labelSize, strong) + 10 }
      } else {
        for (const text of wrap(detail, labelWidth, detailSize)) lines.push({ text, size: detailSize, color: muted })
      }
    }
    if (!lines.length) lines.push({ text: '', size: labelSize, color: ink })
    for (let start = 0; start < lines.length; start += linesPerPage) {
      const part = lines.slice(start, start + linesPerPage)
      segments.push({ row, index, value: displayed[index], lines: part, first: start === 0,
        height: Math.max(minRowHeight, part.length * lineHeight + rowPadding) })
    }
  })

  // Keep a short last group on the same sheet when 1–2px less padding
  // suffices. Wrapped labels retain their full text height on every sheet.
  if (compact && segments.reduce((sum, item) => sum + item.height, 0) > available) {
    for (const rowHeight of [27, 26]) {
      const heights = segments.map(item => Math.max(rowHeight, item.lines.length * lineHeight + rowPadding))
      if (heights.reduce((sum, h) => sum + h, 0) <= available) {
        segments.forEach((item, i) => { item.height = heights[i] })
        break
      }
    }
  }

  function render(items) {
    const commands = []
    const text = (label, x, y, size, color = muted, bold = false) =>
      commands.push({ type: 'text', text: label, x, y, size, color, bold })
    const rect = (x, y, w, h, fill, radius = 0) =>
      commands.push({ type: 'rect', x, y, w, h, fill, radius })
    const bodyHeight = items.reduce((n, item) => n + item.height, 0)
    const accent = compact ? palette[rows[0].tone] || palette.reference : palette.prediction
    rect(0, 0, width, titleBottom, '#f6f5f8', 6)
    rect(0, 8, 3, 18, accent, 1.5)
    titles.forEach((s, i) => text(s, pad, i * 27 + 7, 21, ink, true))
    text(metadata, width - pad - metaWidth, 11, 14)
    if (hasMedian) {
      rect(pad, titleBottom + 3, badgeWidth, 23, '#f1eff4', 5)
      rect(pad + 7, titleBottom + 8, 2, 13, accent)
      text(medianLabel, pad + 14, titleBottom + 6, 15, accent, true)
    }
    subtitles.forEach((s, i) => text(s, captionX, captionY + 6 + i * 19, 14))

    // Highlight the chosen estimate and band long lists in groups of four.
    // Paint these backgrounds first so the shared axis remains visible.
    let bandY = headerHeight
    for (const item of items) {
      if (item.row.tone === 'prediction') {
        rect(0, bandY, width, item.height, '#eeebf4', 4)
        rect(0, bandY + 6, 3, item.height - 12, palette.prediction, 1.5)
      } else if (compact && Math.floor(item.index / 4) % 2 === 1) {
        rect(0, bandY, width, item.height, '#f7f7f9')
      }
      bandY += item.height
    }
    const axisY = headerHeight - 3
    text(compact ? '房源特征' : '价格口径', pad, headingHeight + 5, 13, muted, true)
    const valueHeading = rows[0].tone === 'rent' ? '月租单价' : '单价'
    text(valueHeading, width - pad - measure(valueHeading, 13, true), headingHeight + 5, 13, muted, true)
    for (const ratio of [0, .5, 1]) {
      const x = barX + ratio * barWidth
      const s = numberText(Number((limit * ratio).toPrecision(12)))
      text(s, x - measure(s, 12) * ratio, headingHeight + 5, 12)
      rect(x, axisY, 1, bodyHeight + 3, ratio ? guide : '#ada7b8')
    }
    rect(0, axisY, width, 1, rule)
    if (hasMedian) {
      const medianX = barX + chart.median / limit * barWidth
      for (let at = axisY; at < bandY; at += 9) rect(medianX, at, 1, Math.min(5, bandY - at), accent)
    }
    let top = headerHeight
    for (const item of items) {
      const { row, lines, height } = item
      const center = top + height / 2
      const firstLine = center - lines.length * lineHeight / 2
      lines.forEach((line, i) => {
        const y = firstLine + i * lineHeight
        text(line.text, pad, y, line.size, line.color, line.bold)
        if (line.inline) text(line.inline.text, pad + line.inline.offset, y + 1, detailSize)
      })
      if (item.first) {
        const chosen = row.tone === 'prediction'
        const thickness = chosen ? 16 : compact ? 8 : 10
        const amountSize = chosen ? 21 : valueSize
        commands.push({ type: 'rect', role: 'bar', x: barX, y: center - thickness / 2,
          w: barWidth * (row.value / limit), h: thickness, fill: palette[row.tone] || palette.reference,
          radius: Math.min(3, thickness / 2) })
        text(item.value, width - pad - measure(item.value, amountSize, true), center - amountSize / 2,
          amountSize, chosen ? palette.prediction : ink, true)
      }
      top += height
      if (compact ? (item.index + 1) % 4 === 0 : rows[item.index + 1]?.tone !== row.tone) {
        rect(0, top - 1, width, 1, rule)
      }
    }
    rect(0, top, width, 1, rule)
    return { height: top + 2, commands }
  }

  const chunks = []
  let items = [], height = 0
  for (const segment of segments) {
    if (items.length && height + segment.height > available) {
      chunks.push(render(items)); items = []; height = 0
    }
    items.push(segment)
    height += segment.height
  }
  if (items.length) chunks.push(render(items))
  return chunks
}

module.exports = { planValuationChart, numberText, palette }
