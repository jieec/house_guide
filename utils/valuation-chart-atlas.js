// Market charts share consecutive sheets. The original renderers retain their
// scales, date labels, medians, counts, and every individual observation.
const { planValuationChart } = require('./valuation-chart-layout.js')
const { planDateBars } = require('./valuation-date-bars.js')
const { planRangeOverview } = require('./valuation-chart-summary.js')

const GAP = 10
function place(block, scale = 1, left = 0, top = 0) {
  return block.commands.map(source => {
    const c = { ...source, x: left + source.x * scale, y: top + source.y * scale }
    for (const size of ['w', 'h', 'dx', 'dy', 'size', 'radius', 'lineWidth']) {
      if (source[size] !== undefined) c[size] = source[size] * scale
    }
    return c
  })
}
function resized(block, scale) {
  return { height: block.height * scale, commands: place(block, scale) }
}
function columns(left, right, rightX) {
  if (!left) return { height: right.height, commands: place(right, 1, rightX) }
  if (!right) return left
  return { height: Math.max(left.height, right.height), commands: [...left.commands, ...place(right, 1, rightX)] }
}

function atlasPages(ctx, font, charts, dateCharts, width, maxHeight, overviewScale, dateScale, observationScale) {
  const pages = []
  function append(block) {
    if (!block || !block.commands.length) return
    let page = pages[pages.length - 1]
    if (!page || page.height + GAP + block.height > maxHeight) {
      page = { height: 0, commands: [] }
      pages.push(page)
    }
    const top = page.height ? page.height + GAP : 0
    page.commands.push(...place(block, 1, 0, top))
    page.height = top + block.height
  }
  const readings = [], indicators = []
  for (const chart of charts || []) {
    if (chart.kind === 'observations') readings.push(chart)
    else indicators.push(chart)
  }
  function regular(chart, column, scale) {
    return planValuationChart(ctx, font, chart, column / scale, maxHeight / scale)
      .map(block => resized(block, scale))
  }
  for (const chart of indicators) {
    for (const block of regular(chart, width, overviewScale)) append(block)
  }

  // Give the busier buy/sell plot a wider column. With many dates let the
  // existing chart planner use the whole sheet to keep each point legible.
  function dated(chart, column, height = maxHeight) {
    return planDateBars(ctx, font, chart, column / dateScale, height / dateScale)
      .map(block => resized(block, dateScale))
  }
  const dates = dateCharts || []
  let pairedDates = false
  if (dates.length === 2 && width >= 590) {
    ctx.font = font(19, true, false)
    const titleWidth = ctx.measureText(dates[1].title || '').width
    ctx.font = font(14, false, false)
    const headerWidth = (titleWidth + ctx.measureText(dates[1].unit || '').width + 46) * dateScale
    const rightWidth = Math.min((width - GAP) * .47, Math.max((width - GAP) * .36, Math.ceil(headerWidth)))
    const leftWidth = width - GAP - rightWidth
    const left = dated(dates[0], leftWidth), right = dated(dates[1], rightWidth)
    if (left.length === 1 && right.length === 1) {
      // Align both time axes even when one legend occupies an extra line.
      const height = Math.min(left[0].height, right[0].height)
      const l = dated(dates[0], leftWidth, height), r = dated(dates[1], rightWidth, height)
      append(columns(l[0] || left[0], r[0] || right[0], leftWidth + GAP))
      pairedDates = true
    }
  }
  if (!pairedDates) {
    for (const chart of dates) for (const block of dated(chart, width)) append(block)
  }

  const range = planRangeOverview(ctx, font, readings, width / overviewScale)
  if (range) append(resized(range, overviewScale))

  // Compare sale and rental distributions side by side, each with its own
  // units and axis. Keep a chart at full width if it has no partner.
  const colWidth = (width - GAP) / 2
  for (let i = 0; i < readings.length;) {
    const first = readings[i++], second = width >= 590 ? readings[i++] : null
    if (!second) {
      for (const block of regular(first, width, overviewScale)) append(block)
      continue
    }
    const left = regular(first, colWidth, observationScale), right = regular(second, colWidth, observationScale)
    for (let p = 0; p < Math.max(left.length, right.length); p++) {
      append(columns(left[p], right[p], colWidth + GAP))
    }
  }
  return pages
}
function planChartAtlas(ctx, font, charts, dateCharts, width, maxHeight) {
  // Keep larger labels when the dashboard already fits its two-page budget.
  // Different system fonts can wrap the same housing attributes differently.
  const args = [ctx, font, charts, dateCharts, width, maxHeight]
  const roomy = atlasPages(...args, .90, .88, .84)
  if (roomy.length <= 2) return roomy
  const compact = atlasPages(...args, .85, .82, .80)
  return compact.length < roomy.length ? compact : roomy
}

module.exports = { planChartAtlas }
