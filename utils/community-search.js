const { clean, cityName } = require('./city-service.js')

function normalizeResult(item, city) {
  const community = clean(item && item.community)
  if (!community || cityName(item.city) !== city) return null
  const district = clean(item.district)
  const base = { ...item.base, address: clean(item.base && item.base.address) }
  return {
    ...item, community, city, district, province: clean(item.province), base,
    summary: clean(item.summary), displayAddress: [city, district, base.address].filter(Boolean).join(' ')
  }
}

function reset(page) {
  page._searchSeq = (page._searchSeq || 0) + 1
  page.setData({ searching: false, searchResults: [], searchError: false, searchEmpty: false })
}

async function search(page) {
  const { city, keyword, coverage } = page.data
  if (!keyword || !city || !coverage || coverage.status !== 'open') return
  const seq = page._searchSeq
  page.setData({ searching: true, searchError: false, searchEmpty: false })
  try {
    const db = wx.cloud.database()
    const regexp = keyword.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&')
    const result = await db.collection('communities')
      .where({ city, community: db.RegExp({ regexp, options: 'i' }) })
      .limit(12).get()
    if (page._disposed || seq !== page._searchSeq) return
    const rows = result.data.map(item => normalizeResult(item, city)).filter(Boolean)
    page.setData({ searchResults: rows, searching: false, searchEmpty: !rows.length })
  } catch (_) {
    if (page._disposed || seq !== page._searchSeq) return
    page.setData({ searchResults: [], searching: false, searchError: true })
  }
}

function selected(page, event) {
  const item = page.data.searchResults[event.currentTarget.dataset.index]
  if (!item || !clean(item.community)) return null
  if (!page.data.demoMode && (page.data.coverage?.status !== 'open' || cityName(item.city) !== page.data.city)) return null
  return item
}

module.exports = { normalizeResult, reset, search, selected }
