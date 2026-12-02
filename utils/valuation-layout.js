// Measured rows paginate even unusually long historical opinions without
// shrinking type or clipping content. Ordinary snapshots use one A4 per section.
const W = 750, H = 1061, M = 42, CW = W - M * 2, END = 990
const ink = '#221f36', deep = '#3a315b', mute = '#625d72', line = '#dad7e3', tint = '#f1eff7', warning = '#86521c'
function valuationPages(ctx, data, font) {
  const pages = []
  let page, y, section, step, pad
  function box(x, top, w, h, fill) { page.commands.push({ type: 'rect', x, y: top, w, h, fill, radius: 0 }) }
  function text(t, x, top, size, color = ink, bold = false) { page.commands.push({ type: 'text', text: String(t), x, y: top, size, color, bold }) }
  function wrap(value, width, size, bold = false) {
    ctx.font = font(size, bold, false)
    const result = []
    for (const paragraph of String(value || '').split(/\r?\n/)) {
      // Keep dates, amounts, evidence IDs and closing punctuation together.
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
    box(M, 30, 5, 18, deep)
    text(data.reportKind, M + 13, 31, 14, deep, true)
    if (data.isDemo) text('演示数据 · 仅用于功能验证', W - M - 170, 31, 14, warning, true)
    box(M, 58, CW, 1, line)
    text(section.number, M, 75, 26, '#7a7290', true)
    const headingX = section.number === '附录' ? M + 69 : M + 56
    text((section.heading || section.title) + (continued ? '（续）' : ''), headingX, 73, 29, deep, true)
    y = 119
  }
  function headline() {
    const address = wrap(data.subtitle || data.title, CW, 16)
    for (const s of address) {
      if (y + 24 > END) begin(true)
      text(s, M, y, 16, mute); y += 23
    }
    y += 9
    const titles = ['当前采用单价（元/㎡）', '采用总价'], summary = data.valuationSummary
    const report = data.valuationSnapshot
    const wan = report.target && report.target.type === 'house' && report.totalPriceYuan >= 10000
    const values = [summary.unitPrice.replace(/\B(?=(\d{3})+(?!\d))/g, ','), wan ? (report.totalPriceYuan / 10000).toFixed(2) + ' 万元' : summary.totalPrice]
    const details = [summary.source, wan ? summary.totalPrice + ' · ' + summary.status : summary.status]
    const half = CW / 2, sizes = values.map(v => String(v).length > 13 ? 24 : 32)
    const wrapped = values.map((v, i) => wrap(v, half - 32, sizes[i], true))
    const height = 80 + Math.max(...wrapped.map((ls, i) => ls.length * (sizes[i] + 4)))
    if (y + height > END) begin(true)
    box(M, y, CW, height, deep)
    for (let i = 0; i < 2; i++) {
      const x = M + i * half + 16
      text(titles[i], x, y + 14, 15, '#e2dcf3')
      wrapped[i].forEach((s, n) => text(s, x, y + 38 + n * (sizes[i] + 4), sizes[i], '#ffffff', true))
      text(details[i], x, y + height - 28, 14, '#e2dcf3')
    }
    y += height + 9
    const width = CW / 4
    const keyRows = data.keyFacts.map(([label, v]) => ({ label, values: wrap(v, width - 20, 16, true) }))
    const h = 45 + Math.max(...keyRows.map(it => it.values.length)) * 21
    if (y + h > END) begin(true)
    box(M, y, CW, h, tint)
    keyRows.forEach((it, i) => {
      const x = M + i * width + 10
      text(it.label, x, y + 11, 14, mute)
      it.values.forEach((s, n) => text(s, x, y + 36 + n * 21, 16, deep, true))
    })
    y += h + 5
  }
  const labelWidth = 163, valWidth = CW - labelWidth - 12
  function shape(it) {
    const labels = wrap(it.label, labelWidth - 16, 15)
    const values = wrap(it.value, valWidth, 15).map(s => ({ s, size: 15 }))
    if (it.note) values.push(...wrap(it.note, valWidth, 12).map(s => ({ s, size: 12 })))
    return { labels, values, n: Math.max(labels.length, values.length) }
  }
  function groupTitle(title) {
    box(M, y + 8, 3, 17, '#726291')
    text(title, M + 10, y + 7, 16, deep, true)
    box(M, y + 32, CW, 1, line)
    y += 34
  }
  function drawSection() {
    begin()
    if (section.number === '01') headline()
    const rows = section.items.map(it => ({ it, ...shape(it) }))
    const groups = new Set(section.items.map(it => it.group))
    const slots = rows.reduce((n, row) => n + row.n, 0)
    // Use extra leading and row padding when content fits, retain a legible
    // minimum for a full page, then continue rather than truncate.
    const free = END - y - groups.size * 34
    step = Math.max(19, Math.min(25, Math.floor((free - rows.length * 10) / Math.max(1, slots))))
    pad = Math.max(7, Math.min(26, Math.floor((free - slots * step) / Math.max(1, rows.length))))
    let lastGroup = ''
    for (const { it, labels, values, n } of rows) {
      const freshGroup = it.group !== lastGroup
      const required = n * step + pad
      if (y + (freshGroup ? 34 : 0) + Math.min(required, 3 * step + pad) > END) { begin(true); lastGroup = '' }
      if (it.group !== lastGroup) { groupTitle(it.group); lastGroup = it.group }
      for (let i = 0; i < n;) {
        if (y + step + pad > END) { begin(true); groupTitle(it.group) }
        const count = Math.min(n - i, Math.max(1, Math.floor((END - y - pad) / step)))
        for (let j = 0; j < count; j++) {
          const idx = i + j, top = y + Math.floor(pad / 2) + j * step
          if (labels[idx]) text(labels[idx], M + 5, top, 15, mute)
          else if (j === 0 && i > 0) text('（续）', M + 5, top, 14, mute)
          const v = values[idx]
          if (v) text(v.s, M + labelWidth, top, v.size, it.warning ? warning : v.size === 12 ? mute : ink)
        }
        y += count * step + pad; box(M, y - 1, CW, 1, line); i += count
      }
    }
  }
  for (section of data.sections) drawSection()
  pages.forEach((p, i) => {
    page = p
    box(M, 1002, CW, 1, line)
    const id = data.valuationId || '未记录'
    const footer = id + '   /   ' + data.generatedAt
    wrap(footer, CW - 68, 12).slice(0, 2).forEach((s, n) => text(s, M, 1013 + n * 15, 12, mute))
    text((i + 1) + ' / ' + pages.length, W - M - 48, 1013, 13, deep, true)
  })
  return pages
}
module.exports = { valuationPages }
