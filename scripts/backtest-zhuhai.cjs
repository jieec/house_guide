// Replay dated Zhuhai transactions through the deployed code paths, offline.
// Usage and sample provenance are documented in docs/valuation-review.md.
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const root = path.resolve(__dirname, '..')
const dataLib = require('../cloudfunctions/aiChat/lib/data')
const baseline = require('../cloudfunctions/aiChat/lib/baseline')
const original = '5b219d5c5593436d5cf84aad88676bce6daae32a'
const { scalar, number, isSold, dealUnitPrice } = dataLib
const readLines = file => fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(s => s.trim()).map(s => JSON.parse(s))

function day(raw) {
  const s = String(scalar(raw) || '').trim().replace(/\./g, '-')
  if (!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(s)) return null
  const d = new Date(s.slice(0, 10) + 'T00:00:00Z')
  return Number.isFinite(+d) && d.toISOString().startsWith(s.slice(0, 10)) ? s.slice(0, 10) : null
}

function collectSales(communities, houses = []) {
  const ids = new Set(), fingerprints = new Map(), sales = [], counts = { crossCity: 0, duplicate: 0, unusable: 0 }
  const local = communities.filter(c => String(c.city).replace(/市$/, '') === '珠海')
  const byId = new Map(local.map(c => [c._id, c]))
  const byName = new Map()
  for (const c of local) byName.set(c.community, byName.has(c.community) ? null : c)
  function add(c, row, embedded) {
    if (!row || typeof row !== 'object') return
    const url = String(row.url || row.source_url || row.sourceUrl || '')
    const host = /^https?:\/\/([a-z]+)\.(?:ke|lianjia)\.com\//i.exec(url)
    if ((row.city && String(row.city).replace(/市$/, '') !== '珠海') || (host && host[1] !== 'zh' && !['www', 'm'].includes(host[1]))) { counts.crossCity++; return }
    const kind = [c.propertyType, row.property_type, row.propertyType, row.transactionType, row.transaction_type, row.category, row.status, row.auction_status, row.trade_status, row.transactionStatus, row.transaction_status].join(' ')
    if (/商业|办公|厂房|商铺|车位|工业|拍卖|法拍|auction|未成交|流拍|撤拍|未售|中止|终止|未签|unsold|cancelled|failed/i.test(kind)) return
    const date = day(row.date || row.deal_date || row.dealDate || row.sold_at)
    const title = String(row.title || '')
    const area = number(row.areaSqm || row.area_sqm || row.area) || Number((title.match(/(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡)/) || [])[1])
    const unit = dealUnitPrice({ ...row, areaSqm: area }, embedded)
    if (!date || !unit) { counts.unusable++; return }
    const sourceId = url ? url.split(/[?#]/)[0] : row._id
    const fingerprint = area && [c.community, date, area, Math.round(unit)].join('|')
    const previous = fingerprint && fingerprints.get(fingerprint)
    if (sourceId && ids.has(sourceId) || previous && (!sourceId || previous === 'no-id')) {
      counts.duplicate++
      if (sourceId) ids.add(sourceId)
      return
    }
    if (sourceId) ids.add(sourceId)
    if (fingerprint) fingerprints.set(fingerprint, sourceId || 'no-id')
    const rooms = row.rooms || row.house_type || (title.match(/\d+室(?:\d+厅)?/) || [])[0]
    sales.push({ community: c, date, area: area || null, unit, rooms: rooms || '', raw: row, url })
  }
  for (const c of local) {
    for (const r of (c.deals || {}).recent || []) add(c, r, true)
    for (const r of (c.price || {}).dealRecords || []) add(c, r, true)
  }
  for (const r of houses) {
    if (String(r.city).replace(/市$/, '') !== '珠海' || !isSold(r)) continue
    const id = r.communityId || r.community_id
    const c = id ? byId.get(id) : byName.get(r.community)
    if (c && (!r.community || r.community === c.community)) add(c, r, false)
  }
  return { sales, counts, communities: local.length }
}

// Only per-transaction facts enter the replay. The undated/current market
// aggregates in an export may already contain the outcome being predicted.
function historyDb(subject, previous) {
  const c = subject.community
  const house = { _id: 'holdout', community: c.community, community_id: c._id, city: c.city, area_sqm: subject.area,
    rooms: subject.rooms, floor: subject.raw.floor, total_floors: subject.raw.totalFloors || subject.raw.total_floors,
    ceilingHeightM: subject.raw.ceilingHeightM ?? subject.raw.floor_height_m ?? subject.raw.floorHeightM,
    managementGrade: subject.raw.managementGrade || subject.raw.management_grade,
    propertyType: subject.raw.propertyType || subject.raw.property_type || c.propertyType }
  const community = { _id: c._id, community: c.community, city: c.city, propertyType: c.propertyType,
    // Carry only attributes recorded alongside this transaction.
    base: { parking: subject.raw.parking, totalHouseHoldNum: subject.raw.householdCount },
    categories: { school: [{ dist: subject.raw.schoolDistance }] },
    deals: { recent: previous.slice().sort((a, b) => b.date.localeCompare(a.date)).map(s => ({
      ...s.raw, unit_price: s.unit, date: s.date, area_sqm: s.area, rooms: s.rooms
    })) } }
  return { collection(name) {
    const cursor = { doc: () => ({ get: async () => ({ data: name === 'communities' ? community : house }) }),
      where: () => cursor, orderBy: () => cursor, skip: () => cursor, limit: () => cursor, get: async () => ({ data: [] }) }
    return cursor
  } }
}

function scores(rows, key) {
  if (!rows.length) return null
  const deviations = rows.map(r => (r[key] / r.actual - 1) * 100)
  const avg = list => list.reduce((a, b) => a + b, 0) / list.length
  const round = n => Math.round(n * 100) / 100
  return { n: rows.length, biasPct: round(avg(deviations)), mapePct: round(avg(deviations.map(Math.abs))),
    maeYuanPerSqm: round(avg(rows.map(r => Math.abs(r[key] - r.actual)))) }
}

async function replay(sample, start, end, old) {
  if (!start || !end || day(start) !== start || day(end) !== end || start > end) throw Error('请填写有效的起止日期 YYYY-MM-DD')
  const inWindow = sample.sales.filter(s => s.date >= start && s.date <= end)
  const volume = new Map()
  for (const s of inWindow) volume.set(s.community._id, (volume.get(s.community._id) || 0) + 1)
  const top = new Set([...volume].sort((a,b) => b[1]-a[1] || String(a[0]).localeCompare(String(b[0]))).slice(0,20).map(([id]) => id))
  const cases = inWindow.filter(s => top.has(s.community._id))
  const rows = []
  for (const s of cases) {
    const previous = sample.sales.filter(p => p.community._id === s.community._id && p.date < s.date)
    const db = historyDb(s, previous)
    const request = {targetType: 'house', houseId: 'holdout', communityId: s.community._id}
    const prices = []
    for (const v of [old, { ...dataLib, ...baseline }]) {
      const ctx = await v.loadValuationData(db, request, new Date(s.date + 'T00:00:00Z'))
      prices.push(v.computeBaseline(ctx).unitPrice)
    }
    if (!prices.every(p => p > 0)) continue
    const bedrooms = String(s.rooms).match(/^(\d+)(?:室|$)/)
    const school = s.raw.schoolCatchment
    rows.push({ community: s.community.community, date: s.date, source: s.url, actual: s.unit, old: prices[0], current: prices[1],
      rooms: bedrooms ? bedrooms[1] + '室' : '未知', floor: String(s.raw.floor || '未知'), parking: s.raw.parking || '未知',
      school: school === true ? '已核实学区' : school === false ? '已核实非学区' : '未知' })
  }
  const groups = {}
  for (const dimension of ['rooms', 'floor', 'parking', 'school']) {
    groups[dimension] = {}
    for (const key of new Set(rows.map(row => row[dimension]))) {
      const group = rows.filter(row => row[dimension] === key)
      groups[dimension][key] = { old: scores(group,'old'), current: scores(group,'current') }
    }
  }
  return { start, end, communitiesScanned: sample.communities, filtered: sample.counts, latestRecordedSale: sample.sales.map(s => s.date).sort().pop() || null,
    periodSales: inWindow.length, topCommunities: top.size, selected: cases.length, paired: rows.length, unpriced: cases.length - rows.length,
    old: scores(rows,'old'), current: scores(rows,'current'), groups, rows }
}

async function main() {
  const [communityFile, start, end, houseFile] = process.argv.slice(2)
  if (!communityFile || !start || !end) throw Error('node scripts/backtest-zhuhai.cjs 小区.jsonl 起始日期 结束日期 [已成交房源.jsonl]')
  const sample = collectSales(readLines(communityFile), houseFile ? readLines(houseFile) : [])
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'house-guide-baseline-'))
  try {
    for (const file of ['data','baseline']) {
      const code = execFileSync('git', ['show', original + ':cloudfunctions/aiChat/lib/' + file + '.js'], { cwd: root })
      fs.writeFileSync(path.join(dir,file + '.js'),code)
    }
    const old = { ...require(path.join(dir,'data.js')), ...require(path.join(dir,'baseline.js')) }
    console.log(JSON.stringify(await replay(sample,start,end,old),null,2))
  } finally { fs.rmSync(dir,{recursive:true,force:true}) }
}
if (require.main === module) main().catch(e => { console.error(e.message); process.exitCode = 1 })
module.exports = { collectSales, replay }
