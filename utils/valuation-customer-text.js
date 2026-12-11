// Format text attached to a saved valuation without modifying that snapshot.
// Reports from older releases can contain database references inside AI prose.
const { investorPriceText } = require('./valuation-price-prose.js')

function adoptedUnitPrice(report) {
  if (!Number.isFinite(report.effectiveUnitPrice) || report.effectiveUnitPrice <= 0) return null
  const { status, effectiveSource } = report
  if (effectiveSource === 'rule' && (status === 'rule_only' || status === 'needs_review' || status === 'model_estimate')) return report.effectiveUnitPrice
  if (effectiveSource === 'model' && status === 'model_estimate') return report.effectiveUnitPrice
  // Earlier saved reports may omit the source. A pending model value never
  // becomes an adopted price solely because that legacy field is missing.
  if (effectiveSource === undefined && (status === 'rule_only' || status === 'model_estimate')) return report.effectiveUnitPrice
  return null
}

// Remove the whole assertion carrying an internal review condition. Stripping
// only “待核实” would turn an unverified school place or sale price into a fact.
function investorText(value) {
  if (value == null) return ''
  const workflow = /复核|复审|候选(?:价|估价|估值|结果)|AI参考价|(?:待|等待|有待|尚待|尚未|未经|未能|未|需|须)(?:进一步|补充|重新|再|进行|经)?(?:人工|内部|专业人员|评估师)?(?:核(?:实|对|验|查|定|准|价)?|审(?:核|查|阅|定)?(?!批)|校准)|(?:待|尚待)(?:实看|确认|补录|补充|补齐|补全|补证|补|完善|查证)|(?:送审|初审中|审核中|(?:报告|估价|估值|结论)(?:待审批|审批中)|通过审核|已审核|未通过核验)|请结合人工核实|需进一步核价|待完成本次评估/
  const parts = String(value).split(/([。！？；;\n]| · )/)
  let kept = ''
  for (let i = 0; i < parts.length; i += 2) {
    if (parts[i].trim() && !workflow.test(parts[i])) kept += parts[i] + (parts[i + 1] || '')
  }
  return investorPriceText(kept.replace(/(?: · |[；;\n])+$/g, '').trim())
}

function mentionsPeerPricing(value) {
  if (typeof value !== 'string') return false
  return /竞品|对标盘|内部(?:参考价|核价)|peer[_ -]?(?:reference|check|benchmark|community)|competitor/i.test(value) ||
    /(?:周边|邻近|相邻|对标|其他|其它|可比)小区.{0,32}(?:参考价|均价|核价|单价|差额|价差|偏差|元\s*[/／])/i.test(value)
}

function customerTextFor(report, { hidePeerPricing = false } = {}) {
  const tokens = new Set()
  function remember(value) {
    if (typeof value === 'string' && value.length >= 3 && /[a-z]/i.test(value) && /^[A-Za-z0-9][A-Za-z0-9_.:/-]*$/.test(value)) tokens.add(value)
  }
  remember(report.valuationId)
  const target = report.target || {}
  remember(target.id)
  remember(target.communityId)
  Object.values(report.versions || {}).forEach(remember)
  for (const e of report.evidence || []) {
    remember(e.id)
    remember(e.sourceRecordId)
    remember(e.source)
  }
  for (const k of report.knowledgeUsed || []) {
    remember(k.id)
    remember(k.version)
  }
  const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const known = Array.from(tokens).sort((a, b) => b.length - a.length).map(escape)
  // Word boundaries retain decimals, legitimate units, and ID-like substrings in names.
  const knownRefs = known.length ? new RegExp('\\b(?:' + known.join('|') + ')\\b', 'gi') : null
  return function customerText(value) {
    if (hidePeerPricing && mentionsPeerPricing(value)) return ''
    let s = value == null ? '' : String(value)
    s = s.replace(/价格偏离复核阈值尚未校准[，,、 ]*模型候选价需人工复核|(?:价格)?偏离阈值待校准/g, 'AI给出的价格仍需人工复核')
      .replace(/模型候选价相对公式基准的偏离超过配置阈值/g, 'AI估价与规则测算相差较大，需进一步核价')
      .replace(/缺少有效公式基准[，,、 ]*模型候选价需人工复核/g, '可用于交叉核价的数据不足，需进一步核价')
      .replace(/模型候选价超过备案价上限/g, 'AI估价高于备案参考上限')
      .replace(/(?:https?:\/\/|www\.)[^\s，。；、！？（）《》【】\u3000-\u9fff]+/gi, '\uFFFC')
      .replace(/\b(?:houses|communities|valuation_reports|price_evidence)(?:[.:/][\w.-]+)*/gi, '\uFFFC')
    if (knownRefs) s = s.replace(knownRefs, '\uFFFC')
    return s.replace(/\b(?:ev|h|k|c|v|db|evidence|record)_[a-z0-9_.-]+\b/gi, '\uFFFC')
      .replace(/\b(?:valuation-json|baseline|knowledge|deepseek|default)-[\w.-]+|\bunversioned\b/gi, '\uFFFC')
      .replace(/\b[A-Za-z][A-Za-z0-9]*(?:_[A-Za-z0-9]+)+\b/g, '\uFFFC')
      .replace(/\b[\da-f]{20,}\b/gi, '\uFFFC')
      .replace(/\uFFFC(?:[\s、，,与和及/]*\uFFFC)+/g, '\uFFFC')
      .replace(/(?:参考|引用证据|证据编号|证据\s*ID|证据来源|原始记录|源记录|来源|证据|evidenceIds?|sourceRecordId|valuationId)\s*[:：]?\s*\uFFFC/gi, '')
      .replace(/\uFFFC/g, '')
      .replace(/[（(【\[]\s*[、，,;；\s]*[）)】\]]/g, '')
      .replace(/(?:引用证据|引用记录|源记录)\s*[:：]?/g, '')
      .replace(/\bP25\b|挂牌P25/gi, '较低档挂牌价')
      .replace(/下四分位数/g, '中较低的四分之一分界价').replace(/快照/g, '记录')
      .replace(/(?:证据充足|证据存在)/g, '有记录可查').replace(/引用证据/g, '').replace(/证据ID|evidenceIds?|sourceRecordId|valuationId/gi, '')
      .replace(/未取得可解析的车位供给数据/g, '尚未核实每户可配的车位数')
      .replace(/按明确记录的建筑层高比对，缺少可比测量值时不计独立溢价/g, '缺少可比房屋的层高实测数据，本次未按层高加价')
      .replace(/仅明确管理分级可用于选样，公司名称和物业费不足以判断服务好坏/g, '已知物业公司名称，服务质量仍需实地了解')
      .replace(/市场轨/g, '正常交易估价').replace(/法拍轨/g, '法拍参考估价')
      .replace(/(?:不是|并非|不属于|非)(?:统计学)?置信区间/g, '实际成交价可能超出此范围')
      .replace(/年化毛租售比/g, '未扣成本的年租金回报率')
      .replace(/成交为锚/g, '成交作为议价参考').replace(/同户型可比成交/g, '居室数相同的成交')
      .replace(/模型候选价/g, 'AI参考价').replace(/系统市场基准|公式基准/g, '估价基准')
      .replace(/[,，、；;：:\s]+(?=[。；，）])/g, '').replace(/([（【])\s*[，、；]+/g, '$1')
      .replace(/^[\s，。、；;：:]+|[，、；;：:\s]+$/g, '').replace(/[ \t]{2,}/g, ' ').trim()
  }
}
function mainComparison(target, match, sale, includeHouse) {
  const number = (value, unit) => String(Math.round(value * 100) / 100) + unit
  const ids = new Set(match.evidenceIds || [])
  const peers = sale.filter(e => ids.has(e.id) && e.unitPrice > 0)
  if (includeHouse && target.areaSqm > 0 && peers.length) {
    const measured = peers.filter(e => e.areaSqm > 0).sort((a, b) => Math.abs(a.areaSqm - target.areaSqm) - Math.abs(b.areaSqm - target.areaSqm))
    const selected = measured[0] || peers[0]
    const count = peers.length === 1 ? '仅有 1 笔' : '共有 ' + peers.length + ' 笔'
    const diff = selected.areaSqm - target.areaSqm
    const area = selected.areaSqm > 0 ? '面积 ' + number(selected.areaSqm, ' ㎡') + (diff === 0 ? '，与本套相同' : '，比本套' + (diff > 0 ? '大 ' : '小 ') + number(Math.abs(diff), ' ㎡')) : '面积尚未核实'
    return { label: '成交可比性', value: '本次选用的同居室成交' + count + '。' + (selected.date || '其中一套') + ' 的成交单价为 ' + number(selected.unitPrice, ' 元/㎡') + '，' + area + '。' + (peers.length < 3 ? '议价前，建议再找近期面积相近的成交。' : '') }
  }
  if (!sale.length) return { label: '成交资料有限', value: '本次未取得可逐套比较的普通成交。请补充近期实际成交价，并核对房屋面积和交付条件。' }
  if (includeHouse && match.targetBedrooms && !peers.length) return { label: '成交可比性', value: '本小区有成交记录，但本次未选到居室数相同的成交。议价时请再对照户型和面积。' }
  return null
}

module.exports = { adoptedUnitPrice, customerTextFor, investorText, mainComparison, mentionsPeerPricing }
