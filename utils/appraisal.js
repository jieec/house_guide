/**
 * 小程序资产评估模块（V5）
 * ------------------------------------------------------------
 * 设计原则：
 * 1. 纯函数，不依赖 wx / 云数据库 / 页面状态，方便前端、云函数、Node 回测共用。
 * 2. V4 保留为法拍轨底价和历史对照；V5 增加市场轨与特征修正。
 * 3. 支持 dual（市场/法拍双轨）和 constrained（锚定参考价 ±5%）两种输出。
 * 4. 收益法只作为参考，不参与最终评估价。
 *
 * 用法：
 *   const appraisal = require('../../utils/appraisal.js')
 *   const result = appraisal.appraise({
 *     doc, sales, rents, auctionDeals,
 *     unit: { floor: 8, totalFloor: 19, area: 153.26 },
 *     options: { mode: 'dual' } // 或 'constrained'
 *   })
 */

function first() {
  for (let i = 0; i < arguments.length; i++) {
    const v = arguments[i]
    if (v !== undefined && v !== null && v !== '') return v
  }
  return ''
}

function unwrap(v) {
  if (v && typeof v === 'object') {
    for (const k of ['$numberInt', '$numberDouble', '$numberLong', '$numberDecimal']) {
      if (v[k] !== undefined) return v[k]
    }
  }
  return v
}

function num(v) {
  const n = parseFloat(String(unwrap(v) == null ? '' : unwrap(v)).replace(/[^\d.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

function avg(list) {
  const valid = (list || []).map(num).filter(v => v > 0)
  return valid.length ? valid.reduce((s, v) => s + v, 0) / valid.length : 0
}

function percentile(list, q) {
  const valid = (list || []).map(num).filter(v => v > 0).sort((a, b) => a - b)
  if (!valid.length) return 0
  if (valid.length === 1) return valid[0]
  const pos = (valid.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.min(lo + 1, valid.length - 1)
  return valid[lo] + (valid[hi] - valid[lo]) * (pos - lo)
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

function parseDist(d) {
  d = unwrap(d)
  if (d === null || d === undefined || d === '') return 0
  const s = String(d).trim()
  const m = s.match(/[\d.]+/)
  if (!m) return 0
  let n = parseFloat(m[0])
  if (s.indexOf('公里') >= 0 || /km/i.test(s)) n *= 1000
  return Number.isFinite(n) ? n : 0
}

function minDistance(items) {
  let best = Infinity
  ;(items || []).forEach(it => {
    const d = parseDist(it && it.dist)
    if (d > 0) best = Math.min(best, d)
  })
  return Number.isFinite(best) ? best : 0
}

// ===== V5 特征权重 =====
const FEATURE_WEIGHTS = { floor: 0.30, parking: 0.15, location: 0.55, max: 0.05 }

function floorPositionScore(floor, totalFloor) {
  floor = num(floor); totalFloor = num(totalFloor)
  if (!floor || !totalFloor || floor > totalFloor) return 0
  const p = floor / totalFloor
  if (p < 0.20) return -0.80
  if (p < 0.35) return -0.55
  if (p < 0.50) return -0.25
  if (p < 0.75) return 0.15
  if (p < 0.90) return 0.50
  return 0.10 // 顶楼略扣，避免顶楼溢价
}

function parkingScore(parking, householdCount) {
  const s = String(unwrap(parking) || '')
  const m = s.match(/(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)/)
  const count = /^(\d+)(?:个|位)?\s*[（(]/.exec(s.replace(/,/g, ''))
  const households = /^(\d+)户?$/.exec(String(unwrap(householdCount) || '').trim().replace(/,/g, ''))
  const ratio = count && households && Number(households[1]) > 0 ? Number(count[1]) / Number(households[1]) :
    m && Number(m[2]) > 0 ? Number(m[1]) / Number(m[2]) : null
  if (ratio === null || !Number.isFinite(ratio) || ratio < 0) return 0
  if (ratio >= 1.2) return 0.80
  if (ratio >= 1.0) return 0
  if (ratio >= 0.8) return -0.20
  if (ratio >= 0.5) return -0.60
  return -1.0
}

function locationScore(grade, categories) {
  const cat = categories || {}
  const g = num(grade && grade.score)
  let s = g ? (g - 7.5) / 2.5 : 0

  const station = minDistance(cat.station)
  if (station) {
    if (station <= 500) s += 0.30
    else if (station <= 1000) s += 0.15
    else if (station > 1500) s -= 0.15
  }
  const school = minDistance(cat.school)
  if (school && school <= 300) s += 0.15
  else if (school && school <= 800) s += 0.075
  const mall = minDistance(cat.mall)
  if (mall && mall <= 500) s += 0.15
  else if (mall && mall <= 1000) s += 0.075
  const park = minDistance(cat.park)
  if (park && park <= 300) s += 0.10
  const hospital = minDistance(cat.hospital)
  if (hospital && hospital <= 1000) s += 0.10
  return clamp(s, -1, 1)
}

function buildFeature(unit, base, grade, categories) {
  const floorMatch = /^第?(-?\d{1,3})(?:层)?$/.exec(String(unit && unit.floor || '').trim())
  const totalMatch = /^共?(\d{1,3})(?:层)?$/.exec(String(unit && unit.totalFloor || '').trim())
  const floor = floorMatch ? Number(floorMatch[1]) : 0
  const totalFloor = totalMatch ? Number(totalMatch[1]) : 0
  const floorScore = floorPositionScore(floor, totalFloor)
  const parking = (base && base.parking) || (unit && unit.parkingRatio) || ''
  const parkScore = parkingScore(parking, base && base.totalHouseHoldNum)
  const locScore = locationScore(grade, categories)
  const combined = clamp(
    FEATURE_WEIGHTS.floor * floorScore +
    FEATURE_WEIGHTS.parking * parkScore +
    FEATURE_WEIGHTS.location * locScore,
    -1, 1
  )
  const adjustment = combined * FEATURE_WEIGHTS.max
  return {
    floor, totalFloor, floorScore,
    parking, parkingScore: parkScore,
    locationScore: locScore, combined,
    adjustment,
    adjustmentPct: (adjustment * 100).toFixed(1) + '%',
    floorText: floor && totalFloor ? floor + '/' + totalFloor : '未填',
    locationText: locScore ? (locScore * 100).toFixed(0) : '中性'
  }
}

// ===== V4：法拍轨底价 =====
function buildV4Base(input) {
  const doc = input.doc || {}
  const price = doc.price || {}
  const bk = doc.beike || {}
  const deals = doc.deals || {}
  const sales = input.sales || []

  const salePrices = sales.map(it => num(it.unit_price)).filter(v => v > 0)
  const communityAvg = num(first(price.price, doc.ajk_avg_price, bk.avg_price, avg(salePrices)))
  const listingP25 = percentile(salePrices, 0.25)
  const listingMedian = percentile(salePrices, 0.5)
  const listingAvg = num(first(price.listingPrice, avg(salePrices)))
  const dealCount = num(deals.count)
  const dealAvg = num(deals.avg_unit_price)
  const auctionPrices = (input.auctionDeals || []).map(it => num(first(it.deal_unit_price, it.unit_price))).filter(v => v > 0)
  const recentAvg = num(first(dealAvg, price.recentDealPrice, price.dealPrice, avg(auctionPrices)))

  let unitPrice = 0
  if (dealCount >= 3 && recentAvg > 0) {
    unitPrice = recentAvg * 0.8 + listingP25 * 0.95 * 0.2
  } else if (dealCount >= 1 && recentAvg > 0) {
    unitPrice = recentAvg * 0.5 + listingP25 * 0.95 * 0.5
  } else if (listingP25 > 0) {
    unitPrice = listingP25 * 0.95
  } else if (communityAvg > 0) {
    unitPrice = communityAvg * 0.85
  }

  return {
    unitPrice, communityAvg, listingP25, listingMedian, listingAvg,
    listingCount: salePrices.length, dealCount, dealAvg, recentAvg
  }
}

// ===== 主函数 =====
function appraise(input) {
  input = input || {}
  const doc = input.doc || {}
  const base = doc.base || {}
  const price = doc.price || {}
  const bk = doc.beike || {}
  const deals = doc.deals || {}
  const reference = doc.reference || {}
  const unit = input.unit || {}
  const options = input.options || {}
  const sales = input.sales || []
  const rents = input.rents || []

  const propertyType = options.propertyType || doc.propertyType || base.shipType || '住宅'
  const isCommercial = /商业|商铺|办公/.test(propertyType)
  const area = num(first(unit.area, doc.average_area, avg(sales.map(it => it.area_sqm))))
  const v4 = buildV4Base({ doc, sales, auctionDeals: input.auctionDeals || [] })

  const rentPrices = rents.map(it => {
    const rent = num(it.rent_month)
    const a = num(it.area_sqm)
    return rent && a ? rent / a : 0
  }).filter(v => v > 0)
  const rentAvg = num(first(price.rentPerSqm, price.rent, avg(rentPrices)))
  const capRate = num(options.capRate) || (isCommercial ? 0.045 : 0.02)
  const incomeUnit = rentAvg > 0 ? rentAvg * 12 * 0.95 / capRate : 0

  const feature = buildFeature(unit, { ...base, totalHouseHoldNum: first(base.totalHouseHoldNum, bk.household_count) }, doc.grade, doc.categories)

  // 市场轨：住宅用小区均价+挂牌中位；商业不用住宅均价兜底
  let marketBase = 0
  if (isCommercial) {
    marketBase = v4.listingMedian || v4.listingAvg || v4.communityAvg || v4.unitPrice
  } else if (v4.communityAvg > 0 && v4.listingMedian > 0) {
    marketBase = v4.communityAvg * 0.7 + v4.listingMedian * 0.3
  } else {
    marketBase = v4.communityAvg || v4.listingMedian || v4.listingAvg || v4.unitPrice
  }

  let marketUnit = marketBase > 0 ? marketBase * (1 + feature.adjustment) : 0
  const beianPrice = num(reference.beian_price)
  const cappedByBeian = beianPrice > 0 && marketUnit > beianPrice
  if (cappedByBeian) marketUnit = beianPrice

  const auctionUnit = v4.unitPrice > 0 ? v4.unitPrice * (1 + feature.adjustment) : 0

  // 5%约束轨：以参考价（默认 V4）为锚，只叠加特征修正，并限制 ±5%
  const referenceUnitPrice = num(options.referenceUnitPrice) || v4.unitPrice
  const constrainedUnit = referenceUnitPrice > 0
    ? clamp(referenceUnitPrice * (1 + feature.adjustment), referenceUnitPrice * 0.95, referenceUnitPrice * 1.05)
    : 0
  const referenceTotalPrice = num(options.referenceTotalPrice) || (referenceUnitPrice && area ? referenceUnitPrice * area : 0)
  const constrainedTotalPrice = constrainedUnit && area ? constrainedUnit * area : 0
  const constrainedDelta = referenceUnitPrice > 0 ? constrainedUnit / referenceUnitPrice - 1 : 0

  const mode = options.mode === 'constrained' ? 'constrained' : 'dual'
  const primaryUnit = mode === 'constrained' ? constrainedUnit : marketUnit
  const primaryTotal = primaryUnit && area ? primaryUnit * area : 0

  const warnings = []
  if (!v4.listingCount) warnings.push('无挂牌样本')
  else if (v4.listingCount < 3) warnings.push('挂牌样本少于3套')
  if (!v4.dealCount) warnings.push('无成交样本')
  else if (v4.dealCount < 3) warnings.push('成交样本少于3套')
  if (!feature.floor || !feature.totalFloor) warnings.push('楼层/总层数未填，楼层修正按中性')
  if (!feature.parking) warnings.push('车位比缺失，车位修正按中性')
  if (cappedByBeian) warnings.push('市场价触发备案价上限')
  if (mode === 'constrained' && !num(options.referenceUnitPrice)) warnings.push('5%约束未提供参考价，已用V4底价')

  return {
    version: 'v5',
    mode,
    propertyType,
    isCommercial,
    area,
    feature,
    samples: {
      listingCount: v4.listingCount,
      dealCount: v4.dealCount,
      listingP25: v4.listingP25,
      listingMedian: v4.listingMedian,
      listingAvg: v4.listingAvg,
      communityAvg: v4.communityAvg,
      dealAvg: v4.dealAvg,
      recentAvg: v4.recentAvg,
      rentAvg
    },
    v4: {
      base: v4.unitPrice,
      unitPrice: v4.unitPrice,
      totalPrice: v4.unitPrice && area ? v4.unitPrice * area : 0,
      formula: v4.dealCount >= 3 ? '成交80%+挂牌P25×95% 20%' : (v4.dealCount >= 1 ? '成交50%+挂牌P25×95% 50%' : '挂牌P25×95%')
    },
    market: {
      base: marketBase,
      unitPrice: marketUnit,
      totalPrice: marketUnit && area ? marketUnit * area : 0,
      cappedByBeian
    },
    auction: {
      base: v4.unitPrice,
      unitPrice: auctionUnit,
      totalPrice: auctionUnit && area ? auctionUnit * area : 0
    },
    constrained: {
      referenceUnitPrice,
      referenceTotalPrice,
      unitPrice: constrainedUnit,
      totalPrice: constrainedTotalPrice,
      delta: constrainedDelta,
      within5: !!constrainedUnit && Math.abs(constrainedDelta) <= 0.05
    },
    income: {
      capRate,
      unitPrice: incomeUnit,
      totalPrice: incomeUnit && area ? incomeUnit * area : 0,
      note: isCommercial ? '年租金×95%÷4.5%，仅参考' : '年租金×95%÷2.0%，仅参考'
    },
    evaluation: {
      unitPrice: primaryUnit,
      totalPrice: primaryTotal,
      source: mode === 'constrained' ? 'constrained' : 'market'
    },
    warnings
  }
}

module.exports = {
  appraise,
  // 暴露内部函数，便于回测/单测
  _internal: {
    num, avg, percentile, clamp, parseDist, minDistance,
    floorPositionScore, parkingScore, locationScore, buildFeature,
    buildV4Base, FEATURE_WEIGHTS
  }
}
