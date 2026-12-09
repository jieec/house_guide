// A4 canvas coordinates. Content is measured before pagination so long comments
// and historical reports retain a legible type size.
const { planChartAtlas } = require('./valuation-chart-atlas.js')
const { planCompactBody } = require('./valuation-compact-body.js')
const { assignValuationSheets } = require('./valuation-sheets.js')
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
  const overview = data.sections.find(part => part.number === '01')
  const firstSection = overview || data.sections.find(part => part.items.length)
  const fullHeight = END - BODY_TOP
  const atlas = planChartAtlas(ctx, font, data.sections.flatMap(part => part.charts || []),
    data.sections.flatMap(part => part.dateCharts || []), CW, fullHeight)
  function place(block) {
    for (const command of block.commands) {
      page.commands.push({ ...command, x: M + command.x, y: y + command.y })
    }
  }
  if (firstSection) {
    section = firstSection
    begin()
    if (overview) headline()
    const bodyOptions = { width: CW, firstHeight: Math.max(0, END - y), pageHeight: fullHeight, firstTitle: firstSection.title }
    let body = planCompactBody(ctx, font, data.sections, bodyOptions)
    if (pages.length - 1 + body.length + atlas.length > 6) {
      body = planCompactBody(ctx, font, data.sections, { ...bodyOptions, density: 0.92 })
    }
    for (const [i, block] of body.entries()) {
      if (i) {
        const continuation = body[i - 1].sections?.includes(block.title)
        section = data.sections.find(part => part.title === block.title) || firstSection
        begin(continuation)
      }
      page.sections = block.sections || [section.title]
      place(block)
    }
  }
  // Keep a continuous chart section after the opening sheet. Detail sheets
  // are composed first so the body can use its full space across sections.
  const remainingBody = pages.splice(1)
  section = { title: '市场图表' }
  for (const [i, chartPage] of atlas.entries()) {
    begin(i > 0)
    place(chartPage)
  }
  pages.push(...remainingBody)
  const sheetCount = assignValuationSheets(pages)
  const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(data.generatedAt || '')
  const footer = date ? '估价日期  ' + date[1] + '年' + Number(date[2]) + '月' + Number(date[3]) + '日' : data.valuationSnapshot.target?.type === 'house' ? '' : '估价日期待确认'
  pages.forEach(p => {
    page = p
    box(M, 1002, CW, 1, line)
    if (footer) text(footer, M, 1016, 13, mute)
    const notice = containsAi ? '含人工智能生成内容，仅供参考，请结合人工核实' : '估价结果仅供参考，请结合人工核实'
    text(notice, M + 221, 1016, 13, mute)
    const counter = (p.sheet + 1) + ' / ' + sheetCount
    ctx.font = font(13, true, false)
    text(counter, W - M - Math.ceil(ctx.measureText(counter).width), 1016, 13, deep, true)
  })
  return pages
}
module.exports = { valuationPages }
