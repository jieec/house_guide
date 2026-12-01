// Budget inputs are scenarios confirmed by the user, separate from the appraised price.
const TYPES = ['商业贷款', '公积金贷款', '组合贷款']
const REPAYMENT = ['等额本息', '等额本金']
const START_HINT = '请确认贷款条件和三项交易税率，报告将据此列出月供和交易费用。'

function createFinanceDraft(report) {
  const houseTotal = report && report.target && report.target.type === 'house' && report.totalPriceYuan
  return {
    priceWan: typeof houseTotal === 'number' && houseTotal > 0 ? String(houseTotal / 10000) : '',
    loanType: TYPES[0], downPayment: '30', years: '30', repayment: REPAYMENT[0],
    commercialRate: '3.6', providentRate: '2.85', commercialShare: '50',
    deedRate: '', vatRate: '', incomeRate: ''
  }
}

function number(value, label, maximum, positive) {
  const raw = String(value == null ? '' : value).trim()
  const n = Number(raw)
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw) || !Number.isFinite(n) || n > maximum || (positive && n <= 0)) {
    throw new Error('请核实' + label + (positive ? '，需大于 0' : '，可明确填写 0') + '。')
  }
  return n
}

const row = (label, value) => ({ label, value })
const yuan = n => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' 元'

function calculateFinance(form) {
  const price = number(form.priceWan, '预算总价', Number.MAX_SAFE_INTEGER / 10000, true) * 10000
  const down = number(form.downPayment, '首付比例（0–100%）', 100)
  const principal = price * (1 - down / 100)
  const loanRows = [row('预算总价', yuan(price)), row('首付比例 / 金额', down + '% / ' + yuan(price - principal)), row('贷款本金', yuan(principal))]
  let first = 0, last = 0, total = 0
  if (principal > 0) {
    if (!TYPES.includes(form.loanType) || !REPAYMENT.includes(form.repayment)) throw new Error('请选择贷款类型和还款方式。')
    const years = number(form.years, '贷款年限（1–30年）', 30, true)
    if (!Number.isInteger(years)) throw new Error('贷款年限请填写整年。')
    const n = years * 12
    const share = form.loanType === TYPES[0] ? 100 : form.loanType === TYPES[1] ? 0 : number(form.commercialShare, '商贷占比（0–100%）', 100)
    if (form.loanType === TYPES[2] && (share === 0 || share === 100)) throw new Error('组合贷款需同时包含商贷和公积金，请调整占比或切换贷款类型。')
    loanRows.push(row('贷款方案', form.loanType + ' · ' + form.repayment + ' · ' + years + ' 年'))
    for (const [pct, field, name] of [[share, 'commercialRate', '商贷'], [100 - share, 'providentRate', '公积金']]) {
      if (!pct) continue
      const part = principal * pct / 100
      const annual = number(form[field], name + '年利率（0–100%）', 100)
      const r = annual / 1200
      loanRows.push(row(name + '本金 / 年利率', yuan(part) + ' / ' + annual + '%'))
      if (form.repayment === '等额本金') {
        first += part / n + part * r
        last += part / n + part / n * r
        total += part + part * r * (n + 1) / 2
      } else {
        // expm1 avoids loss of precision for a very small positive interest rate.
        const monthly = r ? part * r / -Math.expm1(-n * Math.log1p(r)) : part / n
        first += monthly
        last += monthly
        total += monthly * n
      }
    }
  } else {
    loanRows.push(row('付款方式', '全款 · 无贷款'))
  }
  loanRows.push(row('首月 / 末月月供', yuan(first) + ' / ' + yuan(last)), row('累计利息', yuan(Math.max(0, total - principal))), row('累计还款', yuan(total)))

  const taxRows = [row('测算基数', yuan(price))]
  let taxes = 0
  for (const [field, label] of [['deedRate', '契税'], ['vatRate', '增值税及附加'], ['incomeRate', '个人所得税']]) {
    const rate = number(form[field], label + '的预算有效税率（0–100%）', 100)
    const amount = Math.round(price * rate / 100)
    taxes += amount
    taxRows.push(row(label, rate + '% · ' + yuan(amount)))
  }
  taxRows.push(row('三项税费合计', yuan(taxes)), row('总价加三项税费', yuan(price + taxes)))
  return { loanRows, taxRows }
}

const manualScopeFields = [
  'city', 'keyword', 'communityName', 'form', 'area', 'salePrice', 'evalPrice', 'loanAmount', 'rate', 'age',
  'auctionPrice', 'listingPrice', 'recentDealPrice', 'suggestPrice', 'discountRate', 'pricePerSqm', 'rentPerSqm',
  'purposeIndex', 'evalSourceIndex', 'bizIndex'
]
function scope(data) {
  if (Object.prototype.hasOwnProperty.call(data, 'valuationReport')) {
    const r = data.valuationReport
    if (!r || !r.target || !r.target.id || !r.valuationId) throw new Error('请先完成当前房产估价，再确认贷款和交易税费。')
    const pageTarget = r.target.type === 'house' ? data.houseId : data.selectedCommunity && data.selectedCommunity._id
    if (pageTarget && pageTarget !== r.target.id) throw new Error('当前房产与估价记录不一致，请重新生成估价。')
    return [r.valuationId, r.target.type, r.target.id, r.target.areaSqm, r.effectiveUnitPrice, r.totalPriceYuan, r.generatedAt, data.salePer]
  }
  // Hand-entered legacy reports combine local saved data with the currently open form.
  const stored = key => typeof wx !== 'undefined' && wx.getStorageSync ? wx.getStorageSync(key) || null : null
  const location = typeof getApp === 'function' && getApp().globalData && getApp().globalData.location
  return ['manual', location || null, ...['basic', 'analysis', 'conclusion', 'finance'].map(stored),
    ...manualScopeFields.map(key => data[key])]
}

const fields = Object.keys(createFinanceDraft())
function confirmationKey(data) {
  return JSON.stringify([scope(data), fields.map(key => data.financeDraft[key])])
}
function confirmFinance(data) {
  calculateFinance(data.financeDraft || {})
  return confirmationKey(data)
}
function inspectFinance(data) {
  try {
    if (!data.financeDraft || !data.financeConfirmation) return { ready: false, message: START_HINT, loanRows: [], taxRows: [] }
    if (data.financeConfirmation !== confirmationKey(data)) throw new Error('房产或预算条件已变更，请重新确认贷款和税费测算。')
    return { ready: true, message: '', ...calculateFinance(data.financeDraft) }
  } catch (err) {
    return { ready: false, message: err.message, loanRows: [], taxRows: [] }
  }
}

function initialFinance(report) {
  return { financeDraft: createFinanceDraft(report), financeConfirmation: '', financeView: { ready: false, message: START_HINT } }
}
const pageMethods = {
  refreshBudgetScope() {
    if (!this.data.financeConfirmation) return
    const result = inspectFinance(this.data)
    if (!result.ready) this.setData({ financeConfirmation: '', financeView: result })
  },
  onBudgetEdit(event) {
    const { field, value } = event.detail
    if (!fields.includes(field)) return
    this.setData({
      financeDraft: { ...this.data.financeDraft, [field]: value },
      financeConfirmation: '', financeView: { ready: false, message: '预算条件已修改，请核对后重新测算。' }
    })
  },
  onBudgetConfirm() {
    try {
      const financeConfirmation = confirmFinance(this.data)
      this.setData({ financeConfirmation, financeView: inspectFinance({ ...this.data, financeConfirmation }) })
    } catch (error) {
      this.setData({ financeConfirmation: '', financeView: { ready: false, message: error.message } })
    }
  },
  checkBudgetBeforeExport() {
    const result = inspectFinance(this.data)
    if (!result.ready) {
      const patch = { financeView: result }
      if (this.data.tabs) patch.activeTab = 3
      this.setData(patch, () => {
        if (typeof wx !== 'undefined' && wx.pageScrollTo) wx.pageScrollTo({ selector: '#report-budget', duration: 180 })
      })
      if (typeof wx !== 'undefined') wx.showToast({ title: '请先完成并确认贷款及税费测算', icon: 'none' })
    }
    return result.ready
  }
}
module.exports = { TYPES, REPAYMENT, createFinanceDraft, initialFinance, initialData: initialFinance(), confirmFinance, inspectFinance, pageMethods }
