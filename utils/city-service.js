const regions = require('./region.js')
const CACHE_KEY = 'cityCoverage:v1'
const CACHE_TTL = 6 * 60 * 60 * 1000
const DEFAULT_CITY = '珠海'
const CLOSED_MESSAGE = '该城市正在完善房产数据，敬请期待'
const labels = { open: '已开放', partial: '部分开放', closed: '暂未开放' }

function clean(value) {
  if (typeof value !== 'string') return ''
  return value.replace(/\b(?:undefined|null|nan)\b|\[object Object\]/gi, '').trim()
}

function cityName(value) {
  return clean(value).replace(/市$/, '')
}

const byName = new Map()
regions.forEach((province, pIndex) => {
  province.cities.forEach(city => {
    const name = cityName(city.name)
    byName.set(name, { name, province: province.name, pIndex, districts: city.districts })
  })
})

function normalizeLocation(loc) {
  const city = cityName(loc && loc.city)
  const entry = byName.get(city)
  if (!entry) return null
  // 旧版本只改城市，可能残留上一城市的省、区及小区。
  const district = clean(loc.district)
  const mismatch = (clean(loc.province) && clean(loc.province) !== entry.province) ||
    (district && entry.districts.length && !entry.districts.includes(district))
  return {
    province: entry.province, city,
    district: mismatch ? '' : district,
    estate: mismatch ? '' : clean(loc.estate),
    community: mismatch ? '' : clean(loc.community),
    buildingCount: !mismatch && /^\d+$/.test(loc.buildingCount) ? String(loc.buildingCount) : ''
  }
}

function scope(loc) {
  return JSON.stringify(loc ? [loc.city, loc.district, loc.estate, loc.community] : [])
}

function locationTitle(loc) {
  if (!loc) return ''
  return [cityName(loc.province) === loc.city ? '' : loc.province, loc.city, loc.district].filter(Boolean).join(' ')
}

function coverageFor(name, counts) {
  const city = cityName(name)
  const { houses = 0, communities = 0 } = counts[city] || {}
  const status = !houses ? 'closed' : communities ? 'open' : 'partial'
  const hint = status === 'open' ? '可浏览房源、评估小区' :
    status === 'partial' ? '可浏览房源，小区评估暂未开放' : CLOSED_MESSAGE
  return { name: city, houses, communities, status, label: labels[status], hint }
}

function sortedCities(counts, pIndex) {
  const rank = { open: 0, partial: 1, closed: 2 }
  return Array.from(byName.values()).filter(c => pIndex == null || c.pIndex === pIndex)
    .map(c => coverageFor(c.name, counts))
    .sort((a, b) => rank[a.status] - rank[b.status] || b.houses - a.houses)
}

// 房源统计全部记录；评估小区排除空名并在城市内去重。
async function queryCounts() {
  const db = wx.cloud.database()
  const $ = db.command.aggregate
  const [listings, catalogue] = await Promise.all([
    db.collection('houses').aggregate()
      .group({ _id: '$city', count: $.sum(1) }).limit(500).end(),
    db.collection('communities').aggregate()
      .group({ _id: { city: '$city', name: $.trim({ input: $.ifNull(['$community', '']) }) } })
      .match({ '_id.name': db.command.nin(['', 'null', 'undefined']) })
      .group({ _id: '$_id.city', count: $.sum(1) }).limit(500).end()
  ])
  const counts = {}
  for (const [key, result] of [['houses', listings], ['communities', catalogue]]) {
    if (!Array.isArray(result.list)) throw new Error('城市统计读取失败')
    for (const row of result.list) {
      const name = cityName(row._id)
      if (!byName.has(name)) continue
      if (!counts[name]) counts[name] = { houses: 0, communities: 0 }
      counts[name][key] += row.count
    }
  }
  return counts
}

let pending
let cache
function loadCoverage() {
  if (pending) return pending
  if (!cache) {
    try { cache = wx.getStorageSync(CACHE_KEY) } catch (_) {}
  }
  if (cache && cache.counts && Date.now() - cache.time < CACHE_TTL) return Promise.resolve(cache)
  pending = queryCounts().then(counts => {
    cache = { counts, time: Date.now() }
    try { wx.setStorageSync(CACHE_KEY, cache) } catch (_) {}
    return cache
  }).catch(error => {
    if (cache && cache.counts) return { ...cache, stale: true }
    throw error
  }).finally(() => { pending = null })
  return pending
}

module.exports = {
  DEFAULT_CITY, CLOSED_MESSAGE, regions, byName, clean, cityName, normalizeLocation,
  scope, locationTitle, coverageFor, sortedCities, loadCoverage
}
