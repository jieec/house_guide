// Archived model comments and manual price notes may contain internal pricing
// arithmetic alongside useful facts. Keep ordinary percentages, price ranges,
// dates and currency amounts unless the clause describes the calculation.
const calculationWords = /加权|权重|权数|所占(?:的)?比重|占(?:基础单价|基准单价|市场基价|基础参考价|估价基数)|(?:价格|定价|估价|估值|测算|计算|修正)公式|公式(?:基准|参考价|计算|为|[:：])|(?:修正|调整|折价|楼层|车位|位置|区位|装修|调价)系数/
const adjustmentRate = /(?:特征修正|房屋条件调整|合计调整|楼层调整|车位调整|调价幅度|修正幅度|修正率|修正)[为约至：:\s上下+-]{0,8}[+-]?\s*\d+(?:\.\d+)?\s*[%％]|(?:增加|减少|加减|上调|下调)(?:约|不足)?\s*\d+(?:\.\d+)?\s*个?百分点/
const priceWords = /估价|估值|估算|单价|总价|均价|成交价|挂牌价|基价|基数|中位价|价格|参考价|基准|报价|备案价|工抵价|修正|万元|元\s*[/／]/
const operation = /[×÷✕＊*＝=]|乘以?|除以|加上|减去|(?:\d|%)\s*[xX＋+]\s*(?:\d|[（(])/
function isCalculation(clause) {
  if (calculationWords.test(clause)) return true
  const pricingFactor = /特征|房屋条件|估价|估值|模型|成本法|区位配套|修正系数|楼层调整|车位调整/.test(clause)
  const observedMovement = /业主|卖方|挂牌|成交|月租|租金|同比|环比|利率|贷款|税率/.test(clause)
  if (adjustmentRate.test(clause) && (pricingFactor || !observedMovement)) return true
  if (operation.test(clause) && (priceWords.test(clause) || /[%％]/.test(clause) || /^\s*[\d.,\s()＋+＝=×÷＊*xX/-]+\s*$/.test(clause))) return true
  return /(?:样本价|挂牌(?:中位|价)|成交(?:中位|价)|小区均价)[^，,。；;]{0,20}(?:占比|占|取)\s*\d+(?:\.\d+)?\s*[%％]/.test(clause)
}

function investorPriceText(value) {
  if (typeof value !== 'string' || !value) return value
  const cleaned = value.replace(/[（(]([^()（）]*)[)）]/g, (original, content) =>
    isCalculation(content) ? '' : original)
  // The ASCII comma in e.g. 24,834 is part of the quoted amount.
  const parts = cleaned.split(/([，；;。！？!?\n]|,(?!\d{3}(?:\D|$)))/)
  if (!parts.some((clause, i) => i % 2 === 0 && isCalculation(clause))) return cleaned === value ? value : cleaned.trim()
  let result = ''
  for (let i = 0; i < parts.length; i += 2) {
    const clause = parts[i], punctuation = parts[i + 1] || ''
    if (isCalculation(clause)) {
      // If the deleted clause closes a sentence, close the surviving fact too.
      if (/[。！？!?；;]/.test(punctuation)) result = result.replace(/[，,]\s*$/, punctuation)
      continue
    }
    if (clause.trim()) result += clause + punctuation
  }
  return result.replace(/[,，:：;；]\s*$/, '').trim()
}
module.exports = { investorPriceText }
