// A4 body rows are measured against their actual column width. Short facts can
// share a line in pairs; long descriptions and comparable records get the full width.
const colors = {
  ink: '#302b3a', muted: '#605968', accent: '#473c5e', rule: '#dedbe3',
  group: '#f0edf5', highlight: '#f8f6fa', warning: '#784915'
}

function planCompactBody(ctx, font, sections, { width, firstHeight, pageHeight, firstTitle, density = 1 }) {
  const size = px => Math.max(1, Math.round(px * density))
  const labelSize = size(13), bodySize = size(14), noteSize = size(12)
  const lineHeight = size(17), pad = size(3), inset = size(7), gutter = size(12)
  const groupHeight = size(22), sectionHeight = size(31)
  const half = (width - gutter) / 2
  const cache = new Map()
  const pages = []
  let page, y, pageLimit, activeSection, activeGroup
  function measure(value, point, bold) {
    const key = point + '/' + Number(bold) + '/' + value
    if (cache.has(key)) return cache.get(key)
    ctx.font = font(point, bold, false)
    const result = ctx.measureText(value).width
    cache.set(key, result)
    return result
  }
  function wrap(value, available, point, bold = false) {
    if (!value) return []
    const lines = []
    for (const paragraph of String(value).split(/\r?\n/)) {
      const tokens = paragraph.match(/(?:[A-Za-z0-9]+(?:[._,:/%–−-][A-Za-z0-9]+)*%?|[^\s])(?:[，。、；：！？）％”》】]*)|\s+/gu) || []
      let line = '', length = 0
      function append(part, w) {
        if (line && length + w > available) {
          lines.push(line.trimEnd())
          line = ''; length = 0
        }
        if (!line && !part.trim()) return
        line += part; length += w
      }
      for (const token of tokens) {
        const tokenWidth = measure(token, point, bold)
        if (tokenWidth <= available) append(token, tokenWidth)
        else for (const ch of token) append(ch, measure(ch, point, bold))
      }
      lines.push(line.trimEnd())
    }
    return lines
  }
  function text(value, x, top, point, color, bold = false) {
    page.commands.push({ type: 'text', text: value, x, y: top, size: point, color, bold })
  }
  function rect(x, top, w, h, fill) {
    page.commands.push({ type: 'rect', x, y: top, w, h, fill, radius: 0 })
  }
  function nextPage(section, continued) {
    page = { commands: [], title: section.title, heading: section.heading || section.title,
      number: section.number, continued, height: 0, sections: [] }
    pages.push(page)
    pageLimit = pages.length === 1 ? firstHeight : pageHeight
    y = 0
    activeSection = null
    activeGroup = null
  }
  function cell(row, available, labelWidth) {
    const bold = !!row.emphasis
    const label = wrap(row.label, labelWidth - inset, labelSize, bold)
    const valueWidth = available - labelWidth - 2 * inset
    const values = wrap(row.value, valueWidth, bodySize, bold)
    const detail = wrap(row.note, valueWidth, noteSize)
    // Put a short explanatory note after the value when both fit, avoiding
    // a second line for units, sample counts and budget annotations.
    let inlineNote = false, noteX = 0
    if (values.length === 1 && detail.length === 1) {
      noteX = measure(values[0], bodySize, bold) + gutter
      inlineNote = noteX + measure(detail[0], noteSize, false) <= valueWidth
    }
    return { row, label, labelWidth, values, detail, inlineNote, noteX,
      lines: Math.max(label.length, values.length + (inlineNote ? 0 : detail.length), 1) }
  }
  function paintCell(c, x, top, w, from, count) {
    const bodyX = x + inset + c.labelWidth, row = c.row
    if (row.emphasis) rect(x, top, w, count * lineHeight + pad, colors.highlight)
    // Keep text commands for each field consecutive, which also preserves the
    // reading order for multi-line values in the text layer of the export.
    function print(lines, lineOffset, fieldX, point, color, bold) {
      const begin = Math.max(0, from - lineOffset)
      const end = Math.min(lines.length, from + count - lineOffset)
      for (let i = begin; i < end; i++) {
        const at = top + Math.floor(pad / 2) + (i + lineOffset - from) * lineHeight
        if (lines[i]) text(lines[i], fieldX, at + (point < bodySize ? 1 : 0), point, color, bold)
      }
    }
    print(c.label, 0, x + inset, labelSize, colors.muted, !!row.emphasis)
    print(c.values, 0, bodyX, bodySize, row.warning ? colors.warning : colors.ink, row.emphasis)
    print(c.detail, c.inlineNote ? 0 : c.values.length, bodyX + (c.inlineNote ? c.noteX : 0), noteSize, colors.muted)
    rect(x, top + count * lineHeight + pad - 1, w, .6, colors.rule)
  }
  function needsSectionHeading(section) {
    return activeSection !== section && (y > 0 || pages.length === 1 && firstTitle && firstTitle !== section.title)
  }
  function paintHeaders(section, group) {
    if (activeSection !== section) {
      if (needsSectionHeading(section)) {
        rect(0, y + size(8), size(3), size(18), colors.accent)
        text([section.number, section.heading || section.title].filter(Boolean).join('  '),
          size(10), y + size(5), size(19), colors.accent, true)
        y += sectionHeight
      }
      page.sections.push(section.title)
      activeSection = section
      activeGroup = null
    }
    if (activeGroup !== group) {
      rect(0, y + 1, width, groupHeight - size(3), colors.group)
      text(group, inset, y + size(3), size(14), colors.accent, true)
      y += groupHeight
      activeGroup = group
    }
  }
  function paintRow(section, group, cells) {
    const n = Math.max(...cells.map(c => c.lines))
    const w = cells.length === 1 ? width : half
    let from = 0
    while (from < n) {
      const header = (needsSectionHeading(section) ? sectionHeight : 0) +
        (activeSection === section && activeGroup === group ? 0 : groupHeight)
      const remainingHeight = pageLimit - y - header - pad
      const linesHere = Math.floor(remainingHeight / lineHeight)
      // Keep ordinary records intact; paragraphs taller than one body page
      // can continue, with their group repeated at the top.
      const fitsOnFreshPage = groupHeight + (n - from) * lineHeight + pad <= pageHeight
      if (linesHere < 1 || (n - from > linesHere && fitsOnFreshPage)) {
        nextPage(section, activeSection === section || from > 0)
        continue
      }
      paintHeaders(section, group)
      const count = Math.min(n - from, linesHere)
      for (let j = 0; j < cells.length; j++) paintCell(cells[j], j * (half + gutter), y, w, from, count)
      if (cells.length > 1) rect(half + gutter / 2, y + 2, .6, count * lineHeight + pad - 4, colors.rule)
      y += count * lineHeight + pad
      page.height = y
      from += count
    }
  }
  for (const section of sections) {
    const items = section.items || []
    if (!items.length) continue
    if (!page) nextPage(section, false)
    for (let start = 0; start < items.length;) {
      const group = items[start].group
      let end = start + 1
      while (end < items.length && items[end].group === group) end++
      const rows = items.slice(start, end)
      const widestLabel = rows.reduce((w, r) => Math.max(w, measure(String(r.label || ''), labelSize, !!r.emphasis)), 0) + inset
      const fullLabel = Math.min(width * .25, Math.max(size(76), widestLabel))
      const halfLabel = Math.min(half * .35, fullLabel)
      const fullCells = rows.map(row => cell(row, width, fullLabel))
      const halfCells = rows.map(row => cell(row, half, halfLabel))
      // Select pairs only when a pair saves space. Compare all adjacent
      // candidates in a group so one long description doesn't waste its neighbor.
      const costs = new Array(rows.length + 1).fill(0), pairs = []
      for (let i = rows.length - 1; i >= 0; i--) {
        costs[i] = fullCells[i].lines * lineHeight + pad + costs[i + 1]
        if (i + 1 >= rows.length) continue
        const pairLines = Math.max(halfCells[i].lines, halfCells[i + 1].lines)
        const paired = pairLines * lineHeight + pad + costs[i + 2]
        if (pairLines <= 3 && paired < costs[i]) { pairs[i] = true; costs[i] = paired }
      }
      for (let i = 0; i < rows.length; ) {
        const pair = pairs[i]
        paintRow(section, group, pair ? halfCells.slice(i, i + 2) : [fullCells[i]])
        i += pair ? 2 : 1
      }
      start = end
    }
  }
  return pages
}

module.exports = { planCompactBody }
