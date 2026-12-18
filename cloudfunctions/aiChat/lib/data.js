const crypto = require('crypto')
const { usesResidentialGuide } = require('./residential-guide')

const PAGE_SIZE = 100
const MAX_HOUSES = 500
const MAX_EVIDENCE = 100
const ATTRIBUTES = ['ceilingHeightM', 'floor', 'totalFloors', 'rooms', 'orientation', 'decoration', 'elevator', 'buildYear', 'occupancy', 'deliveryStatus']
const SOLD = new Set(['成交', '已成交', '已售', '已售出', '拍卖成交', '交易成功', 'sold', 'completed', 'auction_sold'])
const UNSOLD = new Set(['未成交', '流拍', '已流拍', '撤拍', '已撤拍', '中止', '终止', 'cancelled', 'unsold', 'failed'])

function error(code, message) {
  return Object.assign(new Error(message), { code })
}

function firstPresent() {
  for (let i = 0; i < arguments.length; i++) {
    if (arguments[i] !== undefined && arguments[i] !== null) return arguments[i]
  }
  return undefined
}

function scalar(value) {
  if (value && typeof value === 'object') {
    for (const key of ['$numberInt', '$numberLong', '$numberDouble', '$numberDecimal', '$date']) {
      if (Object.prototype.hasOwnProperty.call(value, key)) return scalar(value[key])
    }
  }
  return value
}

function text(value, max = 120) {
  const result = scalar(value)
  return typeof result === 'string' || typeof result === 'number' ? String(result).trim().slice(0, max) : ''
}

// Monetary output is always yuan; only the legacy total_price/total_wan fields
// default to ten-thousand yuan. A unit-price field never uses that default.
function number(value, defaultUnit = 'yuan') {
  const raw = scalar(value)
  if (typeof raw === 'number') return Number.isFinite(raw) && raw > 0 ? raw * (defaultUnit === 'wan' ? 10000 : 1) : null
  if (typeof raw !== 'string') return null
  const match = raw.trim().replace(/[,，\s]/g, '').match(/^(\d+(?:\.\d+)?)\s*(万|亿)?(?:元|圆)?(?:(?:\/(?:㎡|m²|平米|平方米|平))(?:\/月)?|(?:㎡|m²|平米|平方米)|\/月)?$/i)
  if (!match) return null
  const multiplier = match[2] === '亿' ? 1e8 : match[2] === '万' ? 1e4 : (/元|圆/.test(raw) ? 1 : defaultUnit === 'wan' ? 1e4 : 1)
  const result = Number(match[1]) * multiplier
  return Number.isFinite(result) && result > 0 ? result : null
}

function firstNumber(values, defaultUnit = 'yuan') {
  for (const value of values) {
    const result = number(value, defaultUnit)
    if (result !== null) return result
  }
  return null
}

function firstText(values) {
  for (const value of values) {
    const result = text(value)
    if (result) return result
  }
  return ''
}

function cityName(value) { return text(value).replace(/市$/, '') }
function propertyClass(value) {
  const property = text(value)
  if (/商业|商铺|办公|写字楼|厂房|工业/.test(property)) return 'commercial'
  if (/住宅|别墅/.test(property)) return 'residential'
  if (/公寓/.test(property)) return 'apartment'
  return null
}
function average(values) { return values.length ? values.reduce((sum, n) => sum + n, 0) / values.length : null }
function firstQuartile(values) {
  if (!values.length) return null
  const sorted = values.slice().sort((a, b) => a - b)
  const index = (sorted.length - 1) / 4
  const lower = Math.floor(index)
  return sorted[lower] + (sorted[Math.ceil(index)] - sorted[lower]) * (index - lower)
}
function median(values) {
  if (!values.length) return null
  const sorted = values.slice().sort((a, b) => a - b)
  const middle = (sorted.length - 1) / 2
  const lower = Math.floor(middle)
  return sorted[lower] + (sorted[Math.ceil(middle)] - sorted[lower]) * (middle - lower)
}
function distance(value) {
  const raw = scalar(value)
  if (raw === undefined || raw === null || raw === '') return null
  const match = String(raw).replace(/,/g, '').match(/[\d.]+/)
  if (!match) return null
  let result = Number(match[0])
  if (!Number.isFinite(result) || result <= 0) return null
  if (/公里|km/i.test(String(raw))) result *= 1000
  return result
}
function firstDistance(items) {
  const values = (Array.isArray(items) ? items : []).map(item => distance(item && item.dist)).filter(value => value !== null)
  return values.length ? Math.min(...values) : null
}
function safeUrl(value) {
  try {
    const url = new URL(text(value, 2048))
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.toString() : ''
  } catch (_) { return '' }
}
// Only a known city-specific provider host or an explicit city is sufficient
// to contradict the parent community. Uncertain provenance stays visible.
const SOURCE_CITIES = { zh: '珠海', zs: '中山', sz: '深圳', gz: '广州', dg: '东莞', fs: '佛山', hz: '惠州', jm: '江门', bj: '北京', sh: '上海' }
function sourceCity(row) {
  const url = safeUrl(row.source_url || row.sourceUrl || row.url)
  const host = url && new URL(url).hostname.match(/^([a-z]+)\.(?:ke|lianjia)\.com$/i)
  return host && SOURCE_CITIES[host[1]] || ''
}
function foreignSource(row, expectedCity) {
  return [cityName(row.city), sourceCity(row)].some(value => value && value !== expectedCity)
}
function isoDate(value) {
  const raw = scalar(value)
  if (raw === undefined || raw === null || raw === '') return null
  const calendar = /^(\d{4})[.\/-](\d{1,2})[.\/-](\d{1,2})$/.exec(String(raw).trim())
  if (calendar) {
    const day = calendar[1] + '-' + calendar[2].padStart(2, '0') + '-' + calendar[3].padStart(2, '0')
    const date = new Date(day + 'T00:00:00Z')
    return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === day ? day : null
  }
  const parsed = typeof raw === 'number' || /^\d{10,13}$/.test(String(raw)) ? new Date(Number(raw) * (Number(raw) < 1e12 ? 1000 : 1)) : new Date(raw)
  return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString().slice(0, 10)
}

async function getDocument(db, collection, id) {
  let result
  try { result = await db.collection(collection).doc(id).get() } catch (cause) {
    if (/not.?exist|not.?found|不存在/i.test(String(cause && (cause.errMsg || cause.message)))) throw error('TARGET_NOT_FOUND', '未找到评估目标或关联小区')
    throw error('DATA_QUERY_FAILED', '读取评估目标失败')
  }
  if (!result || !result.data || Array.isArray(result.data)) throw error('TARGET_NOT_FOUND', '未找到评估目标或关联小区')
  return result.data
}

async function readHouses(db, community, warnings) {
  const result = []
  const normalized = cityName(community.city)
  const cities = [...new Set([community.city, normalized, normalized + '市'])]
  const queries = db.command && typeof db.command.in === 'function'
    ? [{ city: db.command.in(cities), community: community.community }]
    : cities.map(city => ({ city, community: community.community }))
  for (const query of queries) {
    for (let offset = 0; offset <= MAX_HOUSES; offset += PAGE_SIZE) {
      const remaining = MAX_HOUSES - result.length
      const limit = Math.min(PAGE_SIZE, remaining + 1)
      let page
      try {
        let collection = db.collection('houses').where(query)
        // Stable pagination avoids repeated/omitted records while samples are
        // ordered for the prompt by their actual evidence dates afterwards.
        if (typeof collection.orderBy === 'function') collection = collection.orderBy('_id', 'asc')
        page = await collection.skip(offset).limit(limit).get()
      } catch (_) { throw error('DATA_QUERY_FAILED', '读取市场样本失败') }
      const rows = page && Array.isArray(page.data) ? page.data : []
      result.push(...rows.slice(0, remaining))
      if (rows.length > remaining) {
        warnings.push('市场房源样本超过500条，本次只使用前500条，不能视作完整市场统计')
        return result
      }
      if (rows.length < limit) break
    }
  }
  return result
}

function tradeStatuses(row) {
  return [row.transactionStatus, row.transaction_status, row.status, row.trade_status, row.auction_status].map(value => text(value).toLowerCase()).filter(Boolean)
}
function isSold(row) {
  const statuses = tradeStatuses(row)
  return !statuses.some(status => UNSOLD.has(status)) && statuses.some(status => SOLD.has(status))
}
function isAuction(row) {
  return /法拍|拍卖|auction/i.test([row.category, row.transactionType, row.transaction_type].map(value => text(value)).join(' '))
}
// 贝壳逐笔成交的结构化数值有时只出现在「小区 2室2厅 91.31平米」标题里。
function layoutFromTitle(row) {
  return /(?:^|\s)(\d{1,2})室(?:\d+厅)?\s+(\d+(?:\.\d+)?)\s*(?:平米|平方米|㎡|m²)(?:$|\s)/i.exec(text(row.title, 200))
}
function bedroomCount(value) {
  const digits = { 一: '1', 二: '2', 两: '2', 三: '3', 四: '4', 五: '5', 六: '6', 七: '7', 八: '8', 九: '9' }
  const raw = text(value).replace(/\s/g, '').replace(/[一二两三四五六七八九]/g, c => digits[c])
  const match = /^(\d{1,2})(?:(?:居室?|室|房)(?:\d+厅)?(?:\d+卫)?)?$/.exec(raw)
  return match && Number(match[1]) > 0 ? Number(match[1]) : null
}
function area(row) {
  const size = firstNumber([row.areaSqm, row.area_sqm, row.area])
  if (size) return size
  const layout = layoutFromTitle(row)
  return layout ? number(layout[2]) : null
}
function buildingHeight(value) {
  const m = /^(\d+(?:\.\d+)?)\s*(?:米|m)?$/i.exec(text(value))
  return m && Number(m[1]) > 0 && Number(m[1]) <= 20 ? Number(m[1]) : null
}
function dealUnitPrice(row, embedded) {
  const direct = firstNumber([row.deal_unit_price, row.dealUnitPrice, row.sold_unit_price, ...(embedded ? [row.unit_price, row.unit] : [])])
  if (direct) return direct
  const total = firstNumber([row.deal_price_yuan, row.deal_total_price_yuan, row.deal_price, row.sold_price_yuan]) || firstNumber([row.deal_total_wan, row.total_wan, row.deal_total_price], 'wan')
  const size = area(row)
  return total && size ? total / size : null
}
function listingUnitPrice(row) {
  const direct = firstNumber([row.listing_unit_price, row.unit_price])
  if (direct) return direct
  const total = firstNumber([row.listing_price_yuan, row.total_price_yuan]) || firstNumber([row.total_price, row.total_wan], 'wan')
  const size = area(row)
  return total && size ? total / size : null
}

function attributes(row) {
  const aliases = {
    ceilingHeightM: ['ceilingHeightM', 'floorHeightM', 'floor_height_m'], floor: ['floor'], totalFloors: ['totalFloors', 'total_floors'], rooms: ['rooms', 'house_type', 'house_types'],
    orientation: ['orientation', 'direction'], decoration: ['decoration', 'decoration_type'],
    elevator: ['elevator'], buildYear: ['buildYear', 'build_year'], occupancy: ['occupancy', 'occupancyStatus'],
    deliveryStatus: ['deliveryStatus', 'vacateStatus', 'auction_clearance']
  }
  const result = {}
  for (const key of ATTRIBUTES) {
    const value = aliases[key].map(alias => scalar(row[alias])).find(v => v !== undefined && v !== null && v !== '')
    if (key === 'ceilingHeightM') {
      const metres = buildingHeight(value)
      if (metres) result[key] = metres
    } else if (typeof value === 'boolean' || typeof value === 'number') result[key] = value
    else if (typeof value === 'string') result[key] = value.slice(0, key === 'deliveryStatus' ? 200 : key === 'orientation' ? 60 : 120)
  }
  if (result.rooms === undefined) {
    const layout = layoutFromTitle(row)
    if (layout) result.rooms = Number(layout[1])
  }
  if (typeof result.floor === 'string') {
    const combined = /^(第?\d{1,3}层?|[高中低]楼?层)\s*[（(]共\s*(\d{1,3})层[）)]$/.exec(result.floor.trim())
    if (combined) {
      result.floor = combined[1]
      if (result.totalFloors === undefined && Number(combined[2]) > 0) result.totalFloors = Number(combined[2])
    }
  }
  return result
}

function residentialDetails(row) {
  // Only explicit source values in the guide's categories are usable. No
  // defaults from the target, the community summary, or listing free text.
  const result = {}
  const choices = [
    ['structure', firstPresent(row.structure, row.buildingStructure, row.building_structure), ['砖木', '砖木结构', '砖混', '砖混结构', '钢筋混凝土', '钢筋混凝土结构']],
    ['managementGrade', firstPresent(row.managementGrade, row.management_grade), ['完善', '较完善', '一般', '无']],
    ['streetNoise', firstPresent(row.streetNoise, row.street_noise), ['不临街安静', '临街不安静']],
    ['layoutQuality', firstPresent(row.layoutQuality, row.layout_quality), ['合理', '不合理']],
    ['roofType', firstPresent(row.roofType, row.roof_type), ['坡屋面', '坡屋顶', '平屋面', '平屋顶']]
  ]
  for (const [key, raw, allowed] of choices) {
    const value = scalar(raw)
    if (typeof value !== 'string') continue
    const category = key === 'streetNoise' ? value.replace(/[\s，,、]/g, '') : value.trim()
    if (allowed.includes(category)) result[key] = category
  }
  const hasBasement = scalar(firstPresent(row.hasBasement, row.has_basement))
  const privateYard = scalar(firstPresent(row.privateYard, row.private_yard))
  if (typeof hasBasement === 'boolean') result.hasBasement = hasBasement
  if (typeof privateYard === 'boolean') result.privateYard = privateYard
  return result
}

function residentialComparable(row, propertyType) {
  const details = { propertyType, ...residentialDetails(row) }
  const fields = attributes(row)
  const floor = /^第?(\d{1,3})(?:层)?$/.exec(text(fields.floor))
  const totalFloors = /^共?(\d{1,3})(?:层)?$/.exec(text(fields.totalFloors))
  if (floor && Number(floor[1]) > 0 && (!totalFloors || Number(floor[1]) <= Number(totalFloors[1]))) details.floor = Number(floor[1])
  if (totalFloors && Number(totalFloors[1]) > 0) details.totalFloors = Number(totalFloors[1])
  const orientation = /^([北西东南])向?$/.exec(text(fields.orientation))
  if (orientation) details.orientation = orientation[1] + '向'
  const decoration = text(fields.decoration)
  if (['毛坯', '普通装修', '精装', '精装修', '豪装', '豪华装修'].includes(decoration)) details.decoration = decoration
  const buildYear = /^(\d{4})(?:年)?$/.exec(text(fields.buildYear))
  if (buildYear && Number(buildYear[1]) >= 1800 && Number(buildYear[1]) <= 2200) details.buildYear = Number(buildYear[1])
  if (typeof fields.elevator === 'boolean') details.elevator = fields.elevator
  return details
}

function applyOverrides(target, overrides) {
  if (!overrides) return
  if (typeof overrides !== 'object' || Array.isArray(overrides)) throw error('INVALID_INPUT', '补录属性格式错误')
  for (const key of Object.keys(overrides)) {
    if (!['areaSqm', ...ATTRIBUTES].includes(key)) throw error('INVALID_INPUT', '不支持的补录属性：' + key)
    const value = scalar(overrides[key])
    if (key === 'areaSqm') {
      if (target.type !== 'house') throw error('INVALID_INPUT', '小区参考估值不能补录单套面积')
      const size = number(value)
      if (!size || size > 1000000) throw error('INVALID_INPUT', '补录面积必须为有效正数')
      target.areaSqm = size
      target.overrides.areaSqm = { value: size, source: 'user_override' }
    } else {
      const maxLength = key === 'deliveryStatus' ? 200 : key === 'orientation' ? 60 : 120
      if (!['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value)) || (typeof value === 'string' && (!value.trim() || value.length > maxLength))) throw error('INVALID_INPUT', '补录属性值无效：' + key)
      target.attributes[key] = value
      target.overrides[key] = { value, source: 'user_override' }
    }
  }
}

function validateFloors(target) {
  const asNumber = value => typeof value === 'number' ? value : typeof value === 'string' && /^-?\d+(?:层)?$/.test(value.trim()) ? Number(value.replace(/层$/, '')) : null
  const floor = asNumber(target.attributes.floor)
  const totalFloors = asNumber(target.attributes.totalFloors)
  if (floor !== null && totalFloors !== null && (totalFloors < 1 || floor > totalFloors)) {
    const overridden = target.overrides.floor || target.overrides.totalFloors
    throw error(overridden ? 'INVALID_INPUT' : 'INSUFFICIENT_DATA', '房源楼层不能超过总楼层，请核对原始记录或补录属性')
  }
}

async function loadValuationData(db, request, now = new Date()) {
  if (!request || !['house', 'community'].includes(request.targetType)) throw error('INVALID_INPUT', 'targetType必须为house或community')
  const targetId = request.targetType === 'house' ? request.houseId : request.communityId
  if (typeof targetId !== 'string' || !targetId.trim() || targetId.length > 128) throw error('INVALID_INPUT', '缺少有效目标ID')
  let house = null
  let community
  if (request.targetType === 'house') {
    house = await getDocument(db, 'houses', targetId)
    const linkedId = firstText([house.communityId, house.community_id])
    if (request.communityId && linkedId && request.communityId !== linkedId) throw error('TARGET_MISMATCH', '房源与小区不匹配')
    if (request.communityId || linkedId) community = await getDocument(db, 'communities', request.communityId || linkedId)
    else {
      if (!text(house.city) || !text(house.community)) throw error('COMMUNITY_REQUIRED', '房源缺少关联小区信息')
      let match
      try { match = await db.collection('communities').where({ community: house.community }).limit(100).get() } catch (_) { throw error('DATA_QUERY_FAILED', '查找关联小区失败') }
      const matches = (match.data || []).filter(item => cityName(item.city) === cityName(house.city))
      if (matches.length !== 1 || (match.data || []).length >= 100) throw error(matches.length ? 'AMBIGUOUS_COMMUNITY' : 'COMMUNITY_REQUIRED', '无法唯一确定房源关联小区')
      community = matches[0]
    }
    if ((house.city && cityName(house.city) !== cityName(community.city)) || (house.community && text(house.community) !== text(community.community))) throw error('TARGET_MISMATCH', '房源与小区不匹配')
  } else community = await getDocument(db, 'communities', targetId)
  const communityId = text(community._id) || request.communityId || firstText([house && house.communityId, house && house.community_id])
  if (!text(community.city) || !text(community.community)) throw error('INSUFFICIENT_DATA', '小区缺少城市或名称')
  const base = community.base || {}, price = community.price || {}, reference = community.reference || {}
  const warnings = []
  const foreignCommunityPage = foreignSource(community.beike || {}, cityName(community.city))
  const beike = foreignCommunityPage ? {} : community.beike || {}
  if (foreignCommunityPage) warnings.push('小区贝壳页面属于其他城市，已排除该页面的价格和楼盘资料')
  const target = {
    type: request.targetType, id: targetId, communityId, name: text(community.community), city: cityName(community.city), district: text(community.district),
    propertyType: firstText([house && house.propertyType, house && house.property_type, base.propertyType, community.propertyType, base.shipType]),
    areaSqm: house ? area(house) : null, attributes: attributes(house || {}), overrides: {},
    listingUnitPrice: house && !isAuction(house) && !isSold(house) ? listingUnitPrice(house) : null
  }
  const residential = usesResidentialGuide(target)
  if (house && residential) Object.assign(target.attributes, residentialDetails(house))
  applyOverrides(target, request.overrides)
  validateFloors(target)
  const targetClass = propertyClass(target.propertyType)
  const communityClass = propertyClass(firstText([base.propertyType, community.propertyType, base.shipType]))
  const useCommunitySummary = !targetClass || !communityClass || targetClass === communityClass
  if (!useCommunitySummary) warnings.push('目标物业类型与小区汇总口径不同，未采用小区汇总参考价和租金')
  const rows = await readHouses(db, community, warnings)
  const evidence = []
  const seen = new Set()
  const transactionFingerprints = new Set()
  const today = now.toISOString().slice(0, 10)
  function sameTargetSale(kind, unitPrice, row, date) {
    if (!house || !isSold(house) || kind !== (isAuction(house) ? 'auction_deal' : 'sale_deal')) return false
    const houseUrl = safeUrl(house.source_url || house.sourceUrl || house.url)
    const rowUrl = safeUrl(row.source_url || row.sourceUrl || row.url)
    if (houseUrl && rowUrl) return houseUrl === rowUrl
    return Boolean(date && date === isoDate(house.deal_date || house.dealDate || house.sold_at) &&
      area(row) && area(row) === area(house) && unitPrice === dealUnitPrice(house, false))
  }
  function add(kind, unitPrice, row, origin, dateValue, index) {
    if (!unitPrice) return
    if (foreignSource(row, target.city)) {
      warnings.push('已排除来源城市与目标小区不一致的价格证据')
      return
    }
    const date = isoDate(dateValue)
    if (date && date > today) { warnings.push('已排除日期晚于评估日的证据'); return }
    const identity = text(row._id) || text(row.id) || origin + ':' + index
    if (house && (identity === targetId || sameTargetSale(kind, unitPrice, row, date))) return
    const key = kind + ':' + identity
    if (seen.has(key)) return
    if (kind === 'sale_deal' || kind === 'auction_deal') {
      const size = area(row)
      // The same transaction can be present in both legacy embedded arrays.
      // Deduplication requires date, area and price; an unknown date alone is
      // never treated as proof that two records describe the same transaction.
      if (date && size) {
        const fingerprint = [kind, date, size, unitPrice].join(':')
        if (transactionFingerprints.has(fingerprint)) return
        transactionFingerprints.add(fingerprint)
      }
    }
    seen.add(key)
    const item = {
      id: 'ev_' + crypto.createHash('sha256').update(key).digest('hex').slice(0, 20), kind, unitPrice,
      areaSqm: area(row), date, source: firstText([row.source, origin]), url: safeUrl(row.source_url || row.sourceUrl || row.url),
      sourceRecordId: identity
    }
    if (kind === 'sale_deal' || kind === 'listing') {
      const fields = attributes(row)
      const bedrooms = bedroomCount(fields.rooms)
      if (bedrooms) item.bedrooms = bedrooms
      if (typeof fields.floor === 'number' || /^(?:第?-?\d{1,3}层?|[高中低]楼?层)$/.test(text(fields.floor))) item.floor = fields.floor
      if (fields.ceilingHeightM) item.ceilingHeightM = fields.ceilingHeightM
      const grade = residentialDetails(row).managementGrade
      if (grade) item.managementGrade = grade
    }
    if (residential && kind === 'sale_deal') {
      const propertyType = firstText([row.propertyType, row.property_type])
      if (usesResidentialGuide({ type: 'house', propertyType })) item.comparisonAttributes = residentialComparable(row, propertyType)
    }
    evidence.push(item)
  }
  rows.forEach((row, index) => {
    if (text(row._id) === targetId && house) return
    const linkedCommunity = firstText([row.communityId, row.community_id])
    if (linkedCommunity && linkedCommunity !== communityId) return
    const rowClass = propertyClass(row.propertyType || row.property_type)
    if (targetClass && rowClass && targetClass !== rowClass) { warnings.push('已排除物业类型与目标不一致的市场样本'); return }
    if (!rowClass) warnings.push('部分房源缺少物业类型，需核实可比性')
    const auction = isAuction(row)
    if (isSold(row)) {
      add(auction ? 'auction_deal' : 'sale_deal', dealUnitPrice(row, false), row, 'houses', row.deal_date || row.dealDate || row.sold_at, index)
    } else if (!auction && /租房|rental|rent/i.test(text(row.category))) {
      const rent = firstNumber([row.rent_per_sqm, row.rentPerSqm]) || (area(row) && firstNumber([row.rent_month]) ? firstNumber([row.rent_month]) / area(row) : null)
      add('rent', rent, row, 'houses', row.updated_at || row.created_at, index)
    } else if (!auction && /二手房|listing|resale/i.test(text(row.category)) && ![row.status, row.trade_status].some(status => UNSOLD.has(text(status).toLowerCase()))) {
      add('listing', listingUnitPrice(row), row, 'houses', row.updated_at || row.created_at, index)
    }
  })
  // These arrays explicitly represent closed transactions, unlike generic house
  // listings. Generic unit_price is valid only inside these transaction arrays.
  const dealSummary = community.deals || {}
  const recentRows = Array.isArray(dealSummary.recent) ? dealSummary.recent : []
  const embedded = [
    { rows: recentRows, origin: 'communities.deals.recent' },
    { rows: price.dealRecords, origin: 'communities.price.dealRecords' }
  ]
  embedded.forEach(group => (Array.isArray(group.rows) ? group.rows : []).slice(0, 100).forEach((row, index) => {
    if (!row || typeof row !== 'object') return
    const rowClass = propertyClass(row.propertyType || row.property_type)
    if (targetClass && rowClass && targetClass !== rowClass) return
    if (!useCommunitySummary && !rowClass) return
    if (tradeStatuses(row).some(status => UNSOLD.has(status))) return
    add(isAuction(row) ? 'auction_deal' : 'sale_deal', dealUnitPrice(row, true), row, group.origin, row.date || row.deal_date, index)
  }))
  const communityAvg = useCommunitySummary ? firstNumber([price.price, community.ajk_avg_price, beike.avg_price]) : null
  const filingPrice = useCommunitySummary ? firstNumber([reference.beian_price, reference.filingPrice]) : null
  add('community_reference', communityAvg, { _id: communityId, source: 'community_reference', url: beike.url }, 'communities', community.beike_updated_at || community.updatedAt || community.updated_at, 0)
  add('filing_reference', filingPrice, { _id: communityId, source: 'filing_reference', url: reference.source_url }, 'communities.reference', reference.updatedAt || reference.updated_at, 0)
  evidence.sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.id.localeCompare(b.id))
  const perKind = new Map()
  for (const item of evidence) {
    if (!perKind.has(item.kind)) perKind.set(item.kind, [])
    perKind.get(item.kind).push(item)
  }
  const targetBedrooms = residential ? bedroomCount(target.attributes.rooms) : null
  function sameRoom(kind) {
    return targetBedrooms ? (perKind.get(kind) || []).filter(item =>
      item.bedrooms === targetBedrooms && (kind !== 'sale_deal' || item.date)) : []
  }
  const matchedSales = sameRoom('sale_deal')
  const matchedListings = sameRoom('listing')
  // Explicit equal measurements/grades refine same-bedroom sales. Missing facts
  // never imply a poor property or an automatic price adjustment.
  const criteria = ['ceilingHeightM', 'managementGrade'].filter(key => target.attributes[key] !== undefined)
  const countMatches = item => criteria.filter(key => item[key] === target.attributes[key]).length
  const best = matchedSales.reduce((max, item) => Math.max(max, countMatches(item)), 0)
  const comparableSales = matchedSales.filter(item => countMatches(item) === best).slice(0, 24)
  const comparableIds = new Set(comparableSales.map(item => item.id))
  const roomComparison = {
    targetBedrooms, matchedCount: matchedSales.length, usedCount: comparableSales.length,
    scope: comparableSales.length ? 'same_bedrooms' : 'community', evidenceIds: [...comparableIds],
    matchedListingCount: matchedListings.length,
    matchedAttributes: criteria.filter(key => comparableSales.some(item => item[key] === target.attributes[key]))
  }
  if (targetBedrooms && !comparableSales.length) warnings.push('未取得同小区同居室且日期明确的普通成交，成交口径回退到小区')
  if (comparableSales.length > 0 && comparableSales.length < 3) warnings.push('同居室可比成交少于3笔，样本代表性有限')
  if (comparableSales.length) {
    perKind.set('sale_deal', [...comparableSales, ...perKind.get('sale_deal').filter(item => !comparableIds.has(item.id))])
  }
  if (matchedListings.length) perKind.set('listing', [...matchedListings, ...perKind.get('listing').filter(item => item.bedrooms !== targetBedrooms)])
  // Keep each evidence class represented, instead of filling the prompt entirely
  // with listings and accidentally dropping transaction/reference evidence.
  const selected = []
  for (const kind of ['sale_deal', 'auction_deal', 'listing', 'rent', 'community_reference', 'filing_reference']) selected.push(...(perKind.get(kind) || []).slice(0, kind.includes('reference') ? 1 : 24))
  if (selected.length > MAX_EVIDENCE || selected.length < evidence.length) warnings.push('模型证据已按类别和日期截取，不代表全部市场记录')
  const finalEvidence = selected.slice(0, MAX_EVIDENCE)
  const byKind = kind => finalEvidence.filter(item => item.kind === kind).map(item => item.unitPrice)
  const sales = byKind('sale_deal'), auctionDeals = byKind('auction_deal'), listings = byKind('listing'), rents = byKind('rent')
  // The prompt shows a bounded set of examples. Compute P25 from every eligible
  // listing in the bounded database read, without substituting the listing mean.
  const allListingSamples = (perKind.get('listing') || []).map(item => item.unitPrice)
  const listingSamples = matchedListings.length ? matchedListings.map(item => item.unitPrice) : allListingSamples
  const normalSales = comparableSales.length ? comparableSales.map(item => item.unitPrice) : sales
  const summaryCount = number(dealSummary.count)
  const summaryUnitPrice = number(dealSummary.avg_unit_price)
  const summaryDate = isoDate(dealSummary.latest_date)
  // The upstream transaction feed provides its own aggregate. It can cover
  // more deals than the available examples, but it does not create evidence IDs.
  const foreignSummary = foreignSource(dealSummary, target.city) ||
    (foreignCommunityPage && /beike|贝壳/i.test(text(dealSummary.source))) ||
    recentRows.some(row => row && foreignSource(row, target.city))
  const summaryHasExcludedRows = recentRows.some(row => {
    if (!row || typeof row !== 'object') return true
    const date = isoDate(row.date || row.deal_date)
    const rowClass = propertyClass(row.propertyType || row.property_type)
    return isAuction(row) || tradeStatuses(row).some(status => UNSOLD.has(status)) ||
      (date && date > today) || (targetClass && rowClass && targetClass !== rowClass) ||
      (house && (text(row._id) || text(row.id)) === targetId) ||
      sameTargetSale('sale_deal', dealUnitPrice(row, true), row, date)
  })
  const useDealSummary = !matchedSales.length && useCommunitySummary && Number.isSafeInteger(summaryCount) && summaryCount > 0 &&
    summaryUnitPrice !== null && (!summaryDate || summaryDate <= today) && !summaryHasExcludedRows &&
    !foreignSummary && !isAuction(dealSummary) && !/法拍|拍卖|auction/i.test(text(dealSummary.source))
  if (summaryCount && foreignSummary) warnings.push('成交汇总包含异地来源，未纳入成交均价')
  if (finalEvidence.some(item => item.kind === 'sale_deal' && !item.url)) warnings.push('部分成交缺少原始链接，来源需核实')
  if (summaryDate && summaryDate > today) warnings.push('已排除日期晚于评估日的成交汇总')
  const acceptedCommunityAvg = finalEvidence.find(item => item.kind === 'community_reference')
  const acceptedFiling = finalEvidence.find(item => item.kind === 'filing_reference')
  const communityBase = community.base || {}
  const communityGrade = community.grade || {}
  const communityCategories = community.categories || {}
  const communityFacts = {
    address: firstText([communityBase.address, community.address]),
    areaLocation: text(beike.location),
    buildYear: firstText([communityBase.completionTime, community.buildYear, beike.build_year]),
    buildType: firstText([communityBase.buildType, beike.build_type]),
    developer: firstText([communityBase.developer, beike.developer]),
    plotRatio: firstText([communityBase.plotRatio, beike.plot_ratio]),
    greeningRate: firstText([communityBase.landscapingRatio, beike.greening_rate]),
    propertyCompany: firstText([communityBase.propertyCompany, beike.property_company]),
    propertyFee: firstText([communityBase.propertyMoney, beike.property_fee]),
    householdCount: firstText([communityBase.totalHouseHoldNum, beike.household_count]),
    buildingCount: firstText([communityBase.buildingCount, beike.building_count]),
    parking: text(communityBase.parking, 80)
  }
  const market = {
    roomComparison,
    listingAvg: average(listings) || (useCommunitySummary ? firstNumber([price.listingPrice]) : null),
    listingP25: firstQuartile(listingSamples),
    listingMedian: median(listingSamples),
    listingSampleCount: listingSamples.length,
    recentDealAvg: useDealSummary ? summaryUnitPrice : average(normalSales),
    recentDealSource: comparableSales.length ? 'same_bedroom_sale_evidence' : useDealSummary ? 'community_deal_summary' : sales.length ? 'individual_sale_evidence' : null,
    rentPerSqm: average(rents) || (useCommunitySummary ? firstNumber([price.rentPerSqm, price.rent, community.rentals && community.rentals.avg_unit_rent]) : null),
    auctionDealAvg: average(auctionDeals), communityAvg: acceptedCommunityAvg ? acceptedCommunityAvg.unitPrice : average(allListingSamples),
    communityAvgSource: acceptedCommunityAvg ? 'community_reference' : allListingSamples.length ? 'listing_average' : null,
    householdCount: communityFacts.householdCount,
    filingPrice: acceptedFiling ? acceptedFiling.unitPrice : null, gongdiPrice: useCommunitySummary ? firstNumber([reference.gongdi_price]) : null, dealCount: useDealSummary ? summaryCount : normalSales.length,
    parking: communityBase.parking ? text(communityBase.parking, 80) : '',
    gradeScore: firstNumber([communityGrade.score]),
    stationDistance: firstDistance(communityCategories.station),
    schoolDistance: firstDistance(communityCategories.school),
    mallDistance: firstDistance(communityCategories.mall),
    parkDistance: firstDistance(communityCategories.park),
    hospitalDistance: firstDistance(communityCategories.hospital)
  }
  const missingFields = []
  if (target.type === 'house') {
    if (!target.areaSqm) missingFields.push('areaSqm')
    for (const key of ['floor', 'totalFloors', 'rooms', 'orientation', 'decoration']) if (target.attributes[key] === undefined) missingFields.push(key)
    if (isAuction(house)) {
      for (const key of ['occupancy', 'deliveryStatus']) if (target.attributes[key] === undefined) missingFields.push(key)
    }
  }
  if (!target.propertyType) missingFields.push('propertyType')
  if (!sales.length) missingFields.push('saleDeals')
  if (!market.listingP25 && !market.communityAvg && !market.recentDealAvg) missingFields.push('marketPriceReference')
  if (finalEvidence.some(item => !item.date)) warnings.push('部分证据没有可验证日期，需核实数据时效')
  if (market.listingAvg && !listings.length) warnings.push('挂牌均价来自小区汇总，缺少逐条挂牌证据')
  if (market.rentPerSqm && !rents.length) warnings.push('租金来自小区汇总，缺少逐条租赁证据')
  return {
    target, market, communityFacts, evidence: finalEvidence, missingFields, warnings: [...new Set(warnings)],
    dataQuality: { level: sales.length >= 3 && !missingFields.length && !warnings.length ? 'sufficient' : 'limited', saleDealCount: sales.length, auctionDealCount: auctionDeals.length, listingCount: listings.length, rentCount: rents.length, scannedHouseCount: rows.length, evidenceCount: finalEvidence.length, asOfDate: today, missingFieldCount: missingFields.length }
  }
}

module.exports = { loadValuationData, number, scalar, isSold, dealUnitPrice }
