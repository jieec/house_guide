const { customerTextFor, mainComparison } = require('./valuation-customer-text.js')
const READY_STATUSES = ['model_estimate', 'needs_review', 'rule_only', 'insufficient_data']
const STATUS_LABELS = { model_estimate: '估价已完成', needs_review: 'AI 分析待人工复核', rule_only: '按估价规则测算', insufficient_data: '数据不足，暂无有效估价', processing: '估价处理中', failed: '评估未完成' }
const FIELD_LABELS = { areaSqm: '真实面积', floor: '楼层', totalFloors: '总楼层', rooms: '户型', orientation: '朝向', decoration: '装修', propertyType: '房屋性质', occupancy: '占用情况', deliveryStatus: '交付条件', saleDeals: '可核查成交实例', marketPriceReference: '市场价格资料', buildYear: '建成年份', bedrooms: '居室数', ceilingHeightM: '建筑层高', managementGrade: '物业服务情况', elevator: '电梯', parking: '车位比', phase: '所在期区', building: '所在楼栋', product: '房屋产品类型', deliveryYear: '交付年份', renovationYear: '装修年份', renovationCondition: '装修维护情况', daylighting: '实际采光与遮挡', schoolZone: '当年招生范围', schoolEligibility: '本户入学资格',
  westExposure: '实地西晒情况', primarySchoolTier: '对口小学分类', juniorSchoolTier: '对口初中分类',
  hospitalDistanceM: '最近医院距离', managementTier: '物业公司类型', managementStars: '物业服务星级',
  parkingPerHousehold: '每户车位数', floorBand: '所在楼层段', developerType: '开发商性质' }
const KIND_LABELS = { sale_deal: '二手成交', auction_deal: '法拍成交', listing: '出售挂牌', rent: '租赁挂牌', community_reference: '小区参考', filing_reference: '备案参考' }
const FALLBACK_LABELS = { MODEL_TIMEOUT: '模型调用超时，当前采用公式参考价。', MODEL_NOT_CONFIGURED: '模型尚未配置，当前采用公式参考价。', MODEL_DISABLED: '模型调用已关闭，当前采用公式参考价。', NO_PRICE_EVIDENCE: '缺少有效价格依据。', MODEL_VALIDATION_FAILED: '模型结果未通过校验，当前采用公式参考价。' }
const positive = n => typeof n === 'number' && Number.isFinite(n) && n > 0
function formatPrice(n) { return positive(n) ? String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '暂无' }
function formatTime(value) {
  const date = new Date(value)
  return Number.isFinite(date.getTime()) ? new Date(date.getTime() + 8 * 3600000).toISOString().slice(0, 19).replace('T', ' ') + '（北京时间）' : ''
}
function canExportValuation(report) { return !!report && READY_STATUSES.includes(report.status) }
function toValuationView(report) {
  if (!report) return null
  const target = report.target || {}, model = report.modelEstimate || {}, baseline = report.baseline || {}
  const clean = customerTextFor(report)
  const range = report.priceRange
  const house = target.type === 'house'
  const market = report.market || {}
  const sale = (report.evidence || []).filter(item => item.kind === 'sale_deal' && positive(item.unitPrice))
  const insight = canExportValuation(report) ? mainComparison(target, market.roomComparison || {}, sale, house) : null
  const quoted = house && positive(target.listingUnitPrice)
  const hasTotal = house && positive(report.totalPriceYuan)
  const factors = (baseline.factors || []).map(f => ({
    key: f.key, label: clean(f.label), value: clean(f.value), effect: clean(f.effect), detail: clean(f.detail)
  }))
  const evidence = (report.evidence || []).map(item => ({
    id: item.id, kindLabel: KIND_LABELS[item.kind] || '市场记录',
    priceLabel: positive(item.unitPrice) ? item.unitPrice.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '暂无',
    unitLabel: item.kind === 'rent' ? '元/㎡/月' : '元/㎡',
    description: [clean(item.date), positive(item.areaSqm) ? item.areaSqm + ' ㎡' : '',
      positive(item.bedrooms) ? item.bedrooms + ' 室' : '', clean(item.floor)].filter(Boolean).join(' · ')
  }))
  const view = {
    factors, priceInsight: insight ? clean(insight.value) : '',
    status: report.status, statusLabel: STATUS_LABELS[report.status] || '状态待核实',
    isDemo: report.isDemo === true, demoLabel: report.demoLabel || '演示数据 · 本地模拟响应，非真实模型估价',
    title: house ? '单套房估价' : '小区参考估价',
    effectivePrice: formatPrice(report.effectiveUnitPrice), baselinePrice: formatPrice(report.baselineUnitPrice), candidatePrice: formatPrice(report.modelUnitPrice),
    auctionPrice: formatPrice(baseline.auctionUnitPrice), hasAuction: positive(baseline.auctionUnitPrice),
    totalPrice: positive(report.totalPriceYuan) ? (report.totalPriceYuan / 10000).toFixed(2) : '暂无',
    hasTotal,
    showComparison: positive(report.modelUnitPrice) && report.modelUnitPrice !== report.baselineUnitPrice,
    quotedPrice: quoted ? formatPrice(target.listingUnitPrice) : '',
    quotedTotal: quoted && positive(target.areaSqm) ? (target.listingUnitPrice * target.areaSqm / 10000).toFixed(2) : '',
    sourceLabel: report.effectiveSource === 'model' ? '采用模型估价' : report.effectiveSource === 'rule' ? '按估价规则测算' : '未采用价格',
    areaLabel: target.type === 'house' ? positive(target.areaSqm) ? target.areaSqm + ' ㎡' : '真实面积待补充' : '小区参考单价，无单套总价',
    rangeLabel: range && positive(range.low) && positive(range.high) ? formatPrice(range.low) + ' – ' + formatPrice(range.high) + ' 元/㎡' : '',
    candidateRangeLabel: report.status === 'needs_review' && model.priceRange ? formatPrice(model.priceRange.low) + ' – ' + formatPrice(model.priceRange.high) + ' 元/㎡' : '',
    adviceLabel: report.status === 'needs_review' ? 'AI 分析意见（待复核）' : '评估分析',
    buyerAdvice: clean(report.buyerAdvice || model.buyerAdvice), disposalAdvice: clean(report.disposalAdvice || model.disposalAdvice),
    summary: clean(report.summary || model.summary), reviewReasons: (report.reviewReasons || []).map(clean).filter(Boolean),
    missingFields: [...new Set((report.missingFields || []).map(key => clean(FIELD_LABELS[key] || key)).filter(Boolean))],
    evidence, previewRecords: evidence.slice(0, 3),
    fallbackLabel: FALLBACK_LABELS[report.fallbackReason] || (report.fallbackReason ? '模型暂不可用，结果来源请以当前标识为准。' : ''),
    generatedAt: report.generatedAt ? formatTime(report.generatedAt) : ''
  }
  // 即使最终价格按规则测算，卡片也可能展示模型给出的对比价或分析意见。
  const hasModelOutput = report.status === 'model_estimate' || report.status === 'needs_review'
  const usesModelPrice = report.effectiveSource === 'model' && positive(report.effectiveUnitPrice)
  view.showAiLabel = !view.isDemo && hasModelOutput && Boolean(
    usesModelPrice || view.showComparison || view.candidateRangeLabel ||
    view.summary || view.buyerAdvice || view.disposalAdvice
  )
  return view
}
module.exports = { READY_STATUSES, STATUS_LABELS, FIELD_LABELS, KIND_LABELS, FALLBACK_LABELS, formatPrice, canExportValuation, toValuationView }
