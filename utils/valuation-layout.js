// A4 canvas coordinates. Content is measured before pagination so long comments
// and historical reports retain a legible type size.
const { planValuationChart } = require('./valuation-chart-layout.js')
const { planRangeOverview } = require('./valuation-chart-summary.js')
const W = 750, H = 1061, M = 42, CW = W - M * 2, END = 990, BODY_TOP = 112
const ink = '#252335', deep = '#392f54', mute = '#625c71', line = '#ddd9e3'
const tint = '#f2eff7', warning = '#784915', cautionBg = '#fbf4e8'
function valuationPages(ctx, data, font) {
  const pages = []
  const snapshot = data.valuationSnapshot
  const communityCandidate = snapshot.target?.type === 'community' && snapshot.status === 'needs_review' &&
    (snapshot.modelEstimate || snapshot.modelUnitPrice > 0)
  const containsAi = !data.isDemo && (snapshot.status === 'model_estimate' && snapshot.effectiveSource === 'model' || communityCandidate)
  let page, y, section
  function box(x, top, w, h, fill) { page.commands.push({ type: 'rect', x, y: top, w, h, fill, radius: 0 }) }
  function text(t, x, at, size, color = ink, bold = false, baseline = 'top') { page.commands.push({ type: 'text', text: String(t), x, y: at, size, color, bold, baseline }) }
  function wrap(value, width, size, bold = false) {
    ctx.font = font(size, bold, false)
    const result = []
    for (const paragraph of String(value ?? '').split(/\r?\n/)) {
      const units = paragraph.match(/(?:[A-Za-z0-9]+(?:[._,:/%–−-][A-Za-z0-9]+)*%?|[^\s])(?:[，。、；：！？）％”》】]*)|\s+/gu) || []
      let line = ''
      for (const unit of units) {
        if (line && ctx.measureText(line + unit).width > width) {
          result.push(line.trimEnd())
          line = ''
        }
        if (!line && !unit.trim()) continue
        if (ctx.measureText(unit).width <= width) {
          line += unit
          continue
        }
        for (const ch of unit) {
          if (line && ctx.measureText(line + ch).width > width) { result.push(line); line = '' }
          line += ch
        }
      }
      result.push(line.trimEnd())
    }
    return result
  }
  function begin(continued = false) {
    page = { section: section.title, commands: [] }; pages.push(page)
    box(0, 0, W, H, '#ffffff')
    box(M, 29, 4, 16, deep)
    text(data.reportKind, M + 12, 29, 14, deep, true)
    if (data.isDemo) text('演示数据 · 仅用于功能验证', W - M - 170, 29, 14, warning, true)
    if (containsAi) {
      box(W - M - 65, 25, 65, 23, cautionBg)
      text('AI生成', W - M - 56, 28, 15, warning, true)
    }
    box(M, 54, CW, 1, line)
    if (section.number) text(section.number, M, 73, 22, mute, true)
    const headingX = section.number === '附录' ? M + 64 : section.number ? M + 47 : M
    text((section.heading || section.title) + (continued ? '（续）' : ''), headingX, 68, 29, deep, true)
    y = BODY_TOP
  }
  function housePrediction(report) {
    const unit = report.effectiveUnitPrice
    const total = report.totalPriceYuan
    if (report.status === 'insufficient_data' || !Number.isFinite(unit) || unit <= 0) {
      text('本次未生成预测价', M, y, 21, deep, true)
      y += 35
      return
    }

    const hasTotal = Number.isFinite(total) && total > 0
    const split = Math.round(CW * 0.60)
    const height = 133
    if (y + height > END) begin(true)
    box(M, y, CW, height, deep)

    function metric(x, width, label, value, suffix, preferredSize) {
      const inset = 20, gap = 7, suffixSize = 20
      text(label, x + inset, y + 15, 18, '#ece7f4')
      ctx.font = font(suffixSize, false, false)
      const available = width - 2 * inset - gap - ctx.measureText(suffix).width
      ctx.font = font(preferredSize, true, false)
      const size = Math.min(preferredSize, Math.floor(preferredSize * available / ctx.measureText(value).width))
      ctx.font = font(size, true, false)
      const valueWidth = ctx.measureText(value).width
      const baseline = y + 104
      text(value, x + inset, baseline, size, '#ffffff', true, 'alphabetic')
      text(suffix, x + inset + valueWidth + gap, baseline, suffixSize, '#ece7f4', false, 'alphabetic')
    }
    if (hasTotal) {
      const asWan = total >= 10000
      metric(M, split, '预测总价', asWan ? (total / 10000).toFixed(2) : total.toLocaleString('en-US'), asWan ? '万元' : '元', 68)
      box(M + split, y + 18, 1, height - 36, '#84779b')
    }
    metric(M + (hasTotal ? split : 0), hasTotal ? CW - split : CW, '预测单价', unit.toLocaleString('en-US'), '元/㎡', hasTotal ? 38 : 62)
    y += height + 7
  }
  function headline() {
    for (const s of wrap(data.subtitle || data.title, CW, 17)) {
      if (y + 24 > END) begin(true)
      text(s, M, y, 17, mute); y += 24
    }
    y += 8
    const summary = data.valuationSummary, report = data.valuationSnapshot
    const house = report.target && report.target.type === 'house'
    if (house) {
      housePrediction(report)
    } else {
      const unitPrice = summary.unitPrice.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
      const explanation = [summary.source, summary.status].filter(Boolean).join(' · ')
      const notes = explanation ? wrap(explanation, CW - 40, 14) : []
      const values = wrap(unitPrice, CW - 34, 40, true)
      const numberHeight = values.length * 43
      const height = 61 + numberHeight + notes.length * 21
      if (y + height > END) begin(true)
      box(M, y, CW, height, deep)
      text('小区参考单价（元/㎡）', M + 17, y + 13, 15, '#ece7f4')
      values.forEach((s, i) => text(s, M + 17, y + 39 + i * 43, 40, '#ffffff', true))
      notes.forEach((s, i) => text(s, M + 17, y + 47 + numberHeight + i * 21, 14, '#ece7f4'))
      y += height + 7
    }
    const keyRows = data.keyFacts || []
    if (keyRows.length) {
      const width = CW / keyRows.length
      const facts = keyRows.map(([label, value]) => ({label, lines: wrap(value, width - 19, 16, true)}))
      const height = 34 + Math.max(...facts.map(it => it.lines.length)) * 21 + 9
      if (y + height > END) begin(true)
      box(M, y, CW, height, tint)
      facts.forEach((it, i) => {
        const x = M + i * width
        if (i) box(x, y + 9, 1, height - 18, line)
        text(it.label, x + 10, y + 8, 14, mute)
        it.lines.forEach((s, j) => text(s, x + 10, y + 32 + j * 21, 16, deep, true))
      })
      y += height + 7
    }
    const insight = data.priceInsight
    if (insight && insight.value) {
      const lines = wrap(insight.value, CW - 34, 16)
      for (let start = 0; start < lines.length;) {
        if (y + 65 > END) begin(true)
        const count = Math.min(lines.length - start, Math.floor((END - y - 40) / 23))
        const height = 39 + count * 23
        box(M, y, CW, height, house ? '#f7f5fa' : cautionBg)
        box(M, y, 4, height, house ? '#84779b' : '#b78342')
        text(insight.label || '看房提醒', M + 13, y + 8, 15, house ? deep : warning, true)
        for (let i = 0; i < count; i++) text(lines[start + i], M + 13, y + 32 + i * 23, 16, ink)
        start += count; y += height + 7
      }
    }
  }
  const labelWidth = 151
  function shape(it) {
    const bodySize = 16, valWidth = CW - labelWidth - 12
    const cells = wrap(it.value, valWidth, bodySize, !!it.emphasis)
    // Paragraphs can use the whole line, leaving the two-column arrangement for facts.
    const narrative = cells.length >= 4 && !it.emphasis
    const valueX = narrative ? M + 9 : M + labelWidth
    const values = (narrative ? wrap(it.value, CW - 21, bodySize) : cells).map(s => ({s, size: bodySize}))
    if (it.note) values.push(...wrap(it.note, narrative ? CW - 21 : valWidth, 14).map(s => ({s, size: 14})))
    const labels = wrap(it.label, narrative ? CW - 21 : labelWidth - 16, 15, narrative)
    const n = narrative ? labels.length + values.length : Math.max(labels.length, values.length)
    return { it, labels, values, valueX, narrative, n }
  }
  function groupTitle(title) {
    box(M, y + 3, CW, 26, tint)
    text(title, M + 8, y + 7, 16, deep, true)
    y += 32
  }
  function drawChartSection(charts) {
    section = { title: '市场图表' }
    const fullHeight = END - BODY_TOP
    let started = false, overviewConsidered = false
    function draw(block) {
      if (!started) { begin(); started = true }
      else if (y + block.height > END) begin(true)
      for (const command of block.commands) {
        page.commands.push({ ...command, x: M + command.x, y: y + command.y })
      }
      y += block.height + 8
    }
    for (const chart of charts) {
      let available = fullHeight
      if (!overviewConsidered && chart.kind === 'observations' && chart.rows?.length >= 8 && Number.isFinite(chart.median)) {
        overviewConsidered = true
        const overview = planRangeOverview(ctx, font, charts, CW)
        if (overview) {
          const startsSheet = !started || y + overview.height > END
          draw(overview)
          // When the summary starts a sheet, follow it with actual observations.
          // The chart planner retains one price scale when splitting a long list.
          if (startsSheet) available = END - y
        }
      }
      for (const block of planValuationChart(ctx, font, chart, CW, available)) draw(block)
    }
  }
  function drawRows(items) {
    const rows = items.map(shape)
    if (!rows.length) return
    const groups = rows.filter((r, i) => !i || r.it.group !== rows[i - 1].it.group).length
    const slots = rows.reduce((n, r) => n + r.n, 0)
    const free = END - y - groups * 32
    const step = Math.max(21, Math.min(25, Math.floor((free - rows.length * 8) / slots)))
    const pad = Math.max(7, Math.min(17, Math.floor((free - slots * step) / rows.length)))
    const firstBodyTop = y
    // Plan page breaks once at full height. If the last sheet would carry only
    // a handful of lines, spread whole rows more evenly over the same page count.
    function plan(limit, firstLimit = limit) {
      const placements = []
      let sheet = 0, at = firstBodyTop, group
      const pageLimit = () => sheet === 0 ? firstLimit : limit
      function advance() { sheet++; at = BODY_TOP; group = undefined }
      for (const row of rows) {
        let from = 0
        while (from < row.n) {
          const minimum = Math.min(row.n - from, 3)
          const heading = group !== row.it.group
          if (at + (heading ? 32 : 0) + minimum * step + pad > pageLimit() && at !== BODY_TOP) {
            advance(); continue
          }
          const showGroup = group !== row.it.group
          if (showGroup) { at += 32; group = row.it.group }
          const count = Math.min(row.n - from, Math.max(1, Math.floor((pageLimit() - at - pad) / step)))
          placements.push({ sheet, row, from, count, showGroup })
          at += count * step + pad; from += count
          if (from < row.n) advance()
        }
      }
      return { placements, sheet, end: at }
    }
    let flow = plan(END)
    if (flow.sheet > 0 && flow.end < BODY_TOP + (END - BODY_TOP) * 0.52) {
      const maxSheet = flow.sheet
      // The overview headline may occupy most of its first sheet. Balance
      // its continuation independently of the space used by that headline.
      const keepFirst = maxSheet >= 2 && firstBodyTop > BODY_TOP + 400
      const minLimit = Math.max(BODY_TOP + 400, keepFirst ? 0 : firstBodyTop + 96)
      for (let limit = END - 30; limit >= minLimit; limit -= 30) {
        const candidate = plan(limit, keepFirst ? END : limit)
        if (candidate.sheet > maxSheet) break
        flow = candidate
        if (candidate.end >= limit - 45) break
      }
    }
    // Once breaks are fixed, use the remaining room for legible line spacing
    // and breathing room between rows, without stretching short sections.
    const spacing = []
    for (const item of flow.placements) {
      if (!spacing[item.sheet]) spacing[item.sheet] = { groups: 0, lines: 0, rows: 0 }
      const s = spacing[item.sheet]
      s.groups += Number(item.showGroup); s.lines += item.count; s.rows++
    }
    spacing.forEach((s, i) => {
      const free = END - (i ? BODY_TOP : firstBodyTop) - s.groups * 32
      s.leading = Math.max(step, Math.min(25, Math.floor((free - s.rows * pad) / s.lines)))
      s.padding = Math.max(pad, Math.min(17, Math.floor((free - s.lines * s.leading) / s.rows)))
    })
    let sheet = 0
    for (const { sheet: nextSheet, row, from, count, showGroup } of flow.placements) {
      while (sheet < nextSheet) { begin(true); sheet++ }
      const { it, labels, values, narrative, valueX } = row
      const { leading, padding } = spacing[nextSheet]
      if (showGroup) groupTitle(it.group)
      if (it.emphasis) box(M, y, CW, count * leading + padding, '#f8f6fb')
      for (let j = 0; j < count; j++) {
        const index = from + j, top = y + Math.floor(padding / 2) + j * leading
        if (labels[index]) text(labels[index], M + 8, top, 15, narrative ? deep : mute, narrative || !!it.emphasis)
        const v = values[narrative ? index - labels.length : index]
        if (v) text(v.s, valueX, top, v.size, it.warning ? warning : v.size === 14 ? mute : ink, !!it.emphasis && v.size === 16)
      }
      y += count * leading + padding; box(M, y - 1, CW, 1, line)
    }
  }
  const charts = data.sections.flatMap(part => part.charts || [])
  const overview = data.sections.find(part => part.number === '01')
  if (!overview) drawChartSection(charts)
  for (const part of data.sections) {
    section = part
    if (part === overview || part.items.length) {
      begin()
      if (part === overview) headline()
      drawRows(part.items)
    }
    if (part === overview) drawChartSection(charts)
  }
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(data.generatedAt || '')
  const footer = date ? '估价日期  ' + date[1] + '年' + Number(date[2]) + '月' + Number(date[3]) + '日' : data.valuationSnapshot.target?.type === 'house' ? '' : '估价日期待确认'
  pages.forEach((p, i) => {
    page = p
    box(M, 1002, CW, 1, line)
    if (footer) text(footer, M, 1016, 13, mute)
    const notice = containsAi ? '含人工智能生成内容，仅供参考，请结合人工核实' : '估价结果仅供参考，请结合人工核实'
    text(notice, M + 221, 1016, 13, mute)
    const counter = (i + 1) + ' / ' + pages.length
    ctx.font = font(13, true, false)
    text(counter, W - M - Math.ceil(ctx.measureText(counter).width), 1016, 13, deep, true)
  })
  return pages
}
module.exports = { valuationPages }
