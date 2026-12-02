const test = require('node:test')
const assert = require('node:assert/strict')
const { computeBaseline } = require('../lib/baseline')

function context(market = {}, target = {}) {
  return { target: { type: 'house', areaSqm: 90, propertyType: '住宅', ...target }, market }
}

test('V5 prices a listing-only market with community 70% + listing median 30%', () => {
  const result = computeBaseline(context({ communityAvg: 25000, listingAvg: 22000, listingP25: 18000, listingMedian: 18000 }))
  assert.equal(result.unitPrice, 22900)
  assert.equal(result.totalPriceYuan, 2061000)
  assert.equal(result.basis, 'listings')
  assert.equal(result.ruleVersion, 'baseline-v5.1')
})

test('weights one or two comparable sales at 50% and at least three at 80%', () => {
  const market = { listingP25: 20000, recentDealAvg: 15000, dealCount: 1 }
  for (const [dealCount, expected, weight] of [[1, 17000, 0.5], [2, 17000, 0.5], [3, 15800, 0.8]]) {
    const result = computeBaseline(context({ ...market, dealCount }))
    assert.equal(result.unitPrice, expected)
    assert.equal(result.basis, 'recent_sales_and_listings')
    assert.equal(result.components.find(row => row.kind === 'sale_deal').weight, weight)
  }
})

test('uses the transaction average when no listing sample can establish P25', () => {
  const result = computeBaseline(context({ recentDealAvg: 18000, dealCount: 1, listingAvg: 25000 }))
  assert.equal(result.unitPrice, 18000)
  assert.equal(result.basis, 'recent_sales')
})

test('falls back to 85% of the community reference without a sale or listing sample', () => {
  const result = computeBaseline(context({ communityAvg: 20000, listingAvg: 23000 }))
  assert.equal(result.unitPrice, 17000)
  assert.equal(result.basis, 'community')
})

test('filing price caps the market result and never raises it or participates in weighting', () => {
  const market = { listingP25: 20000, filingPrice: 18000 }
  const capped = computeBaseline(context(market))
  assert.equal(capped.unitPrice, 18000)
  assert.equal(capped.marketValue, 19000)
  assert.equal(capped.cappedByFiling, true)
  assert.equal(capped.components.some(row => row.kind === 'filing_reference'), false)
  const uncapped = computeBaseline(context({ ...market, filingPrice: 25000 }))
  assert.equal(uncapped.unitPrice, 19000)
  assert.equal(uncapped.cappedByFiling, false)
  assert.equal(computeBaseline(context({ ...market, filingPrice: 18999.8 })).unitPrice, 18999)
})

test('capitalized rent is displayed without influencing the unit price', () => {
  const market = { listingP25: 20000, rentPerSqm: 35 }
  const residential = computeBaseline(context(market))
  const commercial = computeBaseline(context(market, { propertyType: '商铺' }))
  assert.equal(residential.unitPrice, 19000)
  assert.equal(commercial.unitPrice, 19000)
  assert.equal(residential.incomeWeight, 0)
  assert.equal(residential.incomeValue, 19950)
  assert.equal(commercial.incomeValue, 8867)
})

test('filing, rent and auctions alone never create a market baseline', () => {
  const result = computeBaseline(context({ filingPrice: 23000, rentPerSqm: 35, auctionDealAvg: 14000 }))
  assert.equal(result.unitPrice, null)
  assert.equal(result.totalPriceYuan, null)
  assert.equal(result.method, 'insufficient_data')
})

test('community and missing-house-area estimates never fabricate a total', () => {
  assert.equal(computeBaseline(context({ communityAvg: 20000 }, { type: 'community' })).totalPriceYuan, null)
  assert.equal(computeBaseline(context({ communityAvg: 20000 }, { areaSqm: null })).totalPriceYuan, null)
})

test('invalid and overflowing inputs are not used in the baseline', () => {
  assert.equal(computeBaseline(context({ communityAvg: Infinity })).unitPrice, null)
  assert.equal(computeBaseline(context({ communityAvg: 1e308 })).unitPrice, null)
  assert.equal(computeBaseline(context({ communityAvg: 20000 }, { areaSqm: 1e308 })).totalPriceYuan, null)
  assert.equal(computeBaseline(context({ communityAvg: 20000, recentDealAvg: 22000, dealCount: 1.5 })).unitPrice, 17000)
})

test('market components describe each selected fallback and commercial price source', () => {
  const refs = { listingMedian: 12000, listingAvg: 15000, communityAvg: 18000, listingP25: 10000 }
  for (const [market, propertyType, source, expected] of [
    [refs, '商铺', '挂牌中位', 12000],
    [{ ...refs, listingMedian: null }, '商铺', '挂牌均价', 15000],
    [{ ...refs, listingMedian: null, listingAvg: null }, '商铺', '小区均价', 18000],
    [{ listingP25: 10000 }, '商铺', '挂牌P25×95%', 9500],
    [{ listingMedian: 12000 }, '住宅', '挂牌中位', 12000],
    [{ listingAvg: 15000 }, '住宅', '挂牌均价', 15000],
    [{ communityAvg: 18000 }, '住宅', '小区均价×85%', 15300],
    [{ listingP25: 10000, listingMedian: 12000 }, '住宅', '挂牌P25×95%', 9500],
    [{ recentDealAvg: 13500, dealCount: 1 }, '住宅', '普通成交均价', 13500]
  ]) {
    const result = computeBaseline(context(market, { propertyType }))
    assert.deepEqual(result.marketComponents, [{ source, unitPrice: expected, weight: 1 }])
    assert.equal(result.marketBase, expected)
  }
  const missing = computeBaseline(context())
  assert.deepEqual(missing.marketComponents, [])
  assert.equal(missing.marketBase, null)
})

test('V5 applies floor, parking and location corrections', () => {
  const result = computeBaseline(context({
    communityAvg: 30000, listingMedian: 28000, listingP25: 26000,
    parking: '2066(1:2.3)', gradeScore: 8.3,
    stationDistance: 512, schoolDistance: 160, mallDistance: 428,
    parkDistance: 267, hospitalDistance: 500
  }, { attributes: { floor: 8, totalFloors: 19 } }))
  assert.equal(result.ruleVersion, 'baseline-v5.1')
  assert.equal(result.marketMethod, 'v5_feature_adjusted')
  assert.equal(result.marketBase, 29400)
  assert.equal(result.feature.floorScore, -0.25)
  assert.equal(result.feature.parkingScore, -1)
  assert.ok(Math.abs(result.feature.locationScore - 0.97) < 1e-9)
  assert.equal(result.unitPrice, 29853)
  assert.equal(result.v4UnitPrice, 24700)
})

test('parking uses counted spaces per household, and school proximity affects location only once', () => {
  const common = { communityAvg: 20000, listingMedian: 20000, parking: '811(1:0.5)', householdCount: '1705户' }
  const withoutSchool = computeBaseline(context(common))
  const result = computeBaseline(context({ ...common, schoolDistance: 250 }))
  const parking = result.factors.find(f => f.key === 'parking')
  assert.equal(parking.value, '0.476位/户')
  assert.equal(parking.effect, '下调')
  assert.match(parking.detail, /车位总数÷总户数/)
  assert.equal(result.unitPrice - withoutSchool.unitPrice, Math.round(20000 * 0.15 * 0.55 * 0.05))
  assert.equal(result.factors.find(f => f.key === 'school').effect, '计入位置分')
  assert.equal(result.factors.find(f => f.key === 'ceilingHeightM').effect, '未单独调价')
  assert.equal(result.factors.length, 5)
  assert.equal(computeBaseline(context({ ...common, parking: '1705(1:1.0)' })).feature.parkingScore, 0)
})
