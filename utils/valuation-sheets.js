// A very long saved report can outgrow six portrait A4 panels even after
// compact typesetting. Keep the first page independent, then group panels of
// the same kind on larger sheets at their original physical font size.
function assignValuationSheets(pages) {
  const limit = 6
  if (pages.length <= limit) {
    pages.forEach((page, i) => { page.sheet = i })
    return pages.length
  }
  const runs = []
  for (const [i, page] of pages.entries()) {
    const kind = i === 0 ? 'opening' : page.section === '市场图表' ? 'charts' : 'details'
    let run = runs[runs.length - 1]
    if (!run || run.kind !== kind) {
      run = { kind, pages: [], sheets: 1 }
      runs.push(run)
    }
    run.pages.push(page)
  }
  for (let used = runs.length; used < limit; used++) {
    const largest = runs.reduce((candidate, run) =>
      run.pages.length / run.sheets > candidate.pages.length / candidate.sheets ? run : candidate)
    largest.sheets++
  }
  let sheet = 0
  for (const run of runs) {
    run.pages.forEach((page, i) => { page.sheet = sheet + Math.floor(i * run.sheets / run.pages.length) })
    sheet += run.sheets
  }
  return sheet
}
module.exports = { assignValuationSheets }
