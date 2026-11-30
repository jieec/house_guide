const RULE_VERSION = 'baseline-v5'

function positive(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= Number.MAX_SAFE_INTEGER ? value : null
}

function asNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const match = value.replace(/,/g, '').match(/[\d.]+/)
  return match && Number.isFinite(Number(match[0])) ? Number(match[0]) : null
}

function roundedPrice(value) {
  const rounded = Math.round(value)
  return Number.isSafeInteger(rounded) && rounded > 0 ? rounded : null
}

function clamp(value, low, high) {
  return Math.max(low, Math.min(high, value))
}

// ===== V5 特征修正：楼层 30% + 车位 15% + 位置 55%，上限 ±5% =====
const FEATURE_WEIGHTS = { floor: 0.30, parking: 0.15, location: 0.55, max: 0.05 }

function floorPositionScore(target) {
  const attributes = target && target.attributes || {}
  const floor = asNumber(attributes.floor)
  const totalFloor = asNumber(attributes.totalFloors)
  if (!floor || !totalFloor || floor > totalFloor) return { score: 0, floor, totalFloor }
  const position = floor / totalFloor
  let score = 0
  if (position < 0.20) score = -0.80
  else if (position < 0.35) score = -0.55
  else if (position < 0.50) score = -0.25
  else if (position < 0.75) score = 0.15
  else if (position < 0.90) score = 0.50
  else score = 0.10
  return { score, floor, totalFloor }
}

function parkingScore(parking) {
  const match = String(parking || '').match(/(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)/)
  if (!match) return 0
  const ratio = Number(match[1]) / Number(match[2])
  if (!Number.isFinite(ratio) || ratio <= 0) return 0
  if (ratio >= 1.2) return 0.80
  if (ratio >= 1.0) return 0
  if (ratio >= 0.8) return -0.20
  if (ratio >= 0.5) return -0.60
  return -1.0
}

function locationScore(market) {
  const grade = positive(asNumber(market.gradeScore))
  let score = grade ? (grade - 7.5) / 2.5 : 0
  const station = positive(asNumber(market.stationDistance))
  if (station) {
    if (station <= 500) score += 0.30
    else if (station <= 1000) score += 0.15
    else if (station > 1500) score -= 0.15
  }
  const school = positive(asNumber(market.schoolDistance))
  if (school && school <= 300) score += 0.15
  else if (school && school <= 800) score += 0.075
  const mall = positive(asNumber(market.mallDistance))
  if (mall && mall <= 500) score += 0.15
  else if (mall && mall <= 1000) score += 0.075
  const park = positive(asNumber(market.parkDistance))
  if (park && park <= 300) score += 0.10
  const hospital = positive(asNumber(market.hospitalDistance))
  if (hospital && hospital <= 1000) score += 0.10
  return clamp(score, -1, 1)
}

function featureAdjustment(context) {
  const target = context.target || {}
  const market = context.market || {}
  const floor = floorPositionScore(target)
  const park = parkingScore(market.parking)
  const location = locationScore(market)
  const combined = clamp(
    FEATURE_WEIGHTS.floor * floor.score +
    FEATURE_WEIGHTS.parking * park +
    FEATURE_WEIGHTS.location * location,
    -1, 1
  )
  return {
    floorScore: floor.score,
    floor: floor.floor,
    totalFloor: floor.totalFloor,
    parking: market.parking || '',
    parkingScore: park,
    locationScore: location,
    combined,
    adjustment: combined * FEATURE_WEIGHTS.max
  }
}

function computeBaseline(context) {
  const { market = {}, target = {} } = context
  const warnings = []
  const filingPrice = positive(market.filingPrice)
  const communityAvg = positive(market.communityAvg)
  const listingP25 = positive(market.listingP25)
  const listingMedian = positive(market.listingMedian)
  const listingValue = listingP25 ? listingP25 * 0.95 : null
  const dealCount = Number.isSafeInteger(market.dealCount) && market.dealCount > 0 ? market.dealCount : 0
  const deal = dealCount ? positive(market.recentDealAvg) : null

  // V4 法拍轨：保留原来的成交优先口径
  let basis = null
  let components = []
  if (deal && listingValue) {
    const dealWeight = dealCount >= 3 ? 0.8 : 0.5
    basis = 'recent_sales_and_listings'
    components = [
      { kind: 'sale_deal', unitPrice: deal, weight: dealWeight },
      { kind: 'listing', unitPrice: listingValue, weight: dealCount >= 3 ? 0.2 : 0.5 }
    ]
  } else if (deal) {
    basis = 'recent_sales'
    components = [{ kind: 'sale_deal', unitPrice: deal, weight: 1 }]
  } else if (listingValue) {
    basis = 'listings'
    components = [{ kind: 'listing', unitPrice: listingValue, weight: 1 }]
  } else if (communityAvg) {
    basis = 'community'
    components = [{ kind: 'community_reference', unitPrice: communityAvg * 0.85, weight: 1 }]
  }
  const v4UnitPrice = components.reduce((sum, component) => sum + component.unitPrice * component.weight, 0) || 0

  // V5 市场轨：社区均价 70% + 挂牌中位 30%；商业用挂牌价，避免住宅均价兜底
  const isCommercial = /商业|商铺|办公|写字楼|厂房|工业/.test(target.propertyType || '')
  let marketBase = 0
  if (isCommercial) {
    marketBase = positive(market.listingMedian) || positive(market.listingAvg) || communityAvg || v4UnitPrice
  } else if (communityAvg && listingMedian) {
    marketBase = communityAvg * 0.7 + listingMedian * 0.3
  } else if (communityAvg) {
    marketBase = v4UnitPrice || communityAvg * 0.85
  } else {
    marketBase = v4UnitPrice || listingMedian || positive(market.listingAvg) || 0
  }

  const feature = featureAdjustment(context)
  const marketRaw = marketBase > 0 ? marketBase * (1 + feature.adjustment) : 0
  const roundedMarketValue = roundedPrice(marketRaw)
  // Results use integer yuan. Flooring a fractional ceiling keeps the result
  // below the filing price even when the market value rounds up.
  const cappedByFiling = filingPrice !== null && (marketRaw > filingPrice || roundedMarketValue > filingPrice)
  const unitPrice = cappedByFiling ? roundedPrice(Math.floor(filingPrice)) : roundedMarketValue
  const auctionUnitPrice = v4UnitPrice > 0 ? roundedPrice(v4UnitPrice * (1 + feature.adjustment)) : null
  const area = target.type === 'house' ? positive(target.areaSqm) : null
  const totalPriceYuan = unitPrice && area ? roundedPrice(unitPrice * area) : null
  if (!basis) warnings.push('缺少可用市场价格证据，未生成基准价')
  if (basis && !unitPrice) warnings.push('基准价格超出有效数值范围，未生成价格')
  if (unitPrice && area && !totalPriceYuan) warnings.push('评估总价超出有效数值范围，未生成总价')
  if (target.type === 'house' && (!feature.floor || !feature.totalFloor)) warnings.push('楼层/总层数缺失，楼层修正按中性')
  if (target.type === 'house' && !feature.parking) warnings.push('车位比缺失，车位修正按中性')

  const rent = positive(market.rentPerSqm)
  const capRate = isCommercial ? 0.045 : 0.02
  const incomeValue = rent ? roundedPrice(rent * 12 * 0.95 / capRate) : null
  if (rent && !target.propertyType) warnings.push('物业类型未知，收益法资本化率暂按住宅参考参数计算')

  return {
    unitPrice,
    totalPriceYuan,
    method: unitPrice ? 'market_comparison' : 'insufficient_data',
    marketMethod: 'v5_feature_adjusted',
    basis,
    components,
    marketValue: roundedMarketValue,
    v4UnitPrice: v4UnitPrice || null,
    auctionUnitPrice,
    marketBase: roundedPrice(marketBase),
    feature: {
      adjustment: feature.adjustment,
      adjustmentPct: (feature.adjustment * 100).toFixed(1) + '%',
      floorScore: feature.floorScore,
      floor: feature.floor,
      totalFloor: feature.totalFloor,
      parkingScore: feature.parkingScore,
      locationScore: feature.locationScore
    },
    listingP25,
    listingMedian,
    recentDealAvg: deal,
    recentDealCount: deal ? dealCount : 0,
    recentDealSource: deal ? market.recentDealSource || null : null,
    filingPrice,
    cappedByFiling,
    incomeValue,
    capRate,
    incomeWeight: 0,
    ruleVersion: RULE_VERSION,
    warnings: [...new Set(warnings)]
  }
}

module.exports = { computeBaseline, RULE_VERSION }
