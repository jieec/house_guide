const test = require('node:test')
const assert = require('node:assert/strict')
const { createFinanceDraft, inspectFinance, confirmFinance } = require('../utils/report-finance')

function data(fields = {}, report = { valuationId: 'v1', target: { type: 'house', id: 'a', areaSqm: 90 }, totalPriceYuan: 1000000, effectiveUnitPrice: 11111 }) {
  return { valuationReport: report, financeDraft: { ...createFinanceDraft(report), deedRate: '1', vatRate: '0', incomeRate: '0', ...fields } }
}
function confirmed(d) {
  d.financeConfirmation = confirmFinance(d)
  return inspectFinance(d)
}
test('community budget is entered explicitly and remains separate from the community unit estimate', () => {
  const d = data({}, { valuationId: 'community1', target: { type: 'community', id: 'c' }, effectiveUnitPrice: 12000 })
  assert.equal(d.financeDraft.priceWan, '')
  assert.throws(() => confirmFinance(d), /预算总价/)
  d.financeDraft.priceWan = '90'
  assert.equal(confirmed(d).ready, true)
  assert.equal(d.valuationReport.totalPriceYuan, undefined)
})
test('blank, invalid and negative numbers do not become zero; a deliberate zero is retained', () => {
  for (const [field, value] of [['priceWan', '0'], ['downPayment', ''], ['downPayment', '120'], ['commercialRate', ' '], ['deedRate', 'abc'], ['vatRate', '-1'], ['years', '2.1']]) {
    assert.throws(() => confirmFinance(data({ [field]: value })))
  }
  const cash = confirmed(data({ downPayment: '100', years: '', commercialRate: '', deedRate: '0' }))
  assert.equal(cash.loanRows.find(row => row.label === '累计还款').value, '0 元')
  assert.equal(cash.taxRows.find(row => row.label === '三项税费合计').value, '0 元')
  const equal = confirmed(data({ downPayment: '0', commercialRate: '0', years: '10' }))
  assert.equal(equal.loanRows.find(row => row.label === '累计利息').value, '0 元')
})
test('combination loan validates both portions and supports equal principal', () => {
  const d = data({ loanType: '组合贷款', commercialShare: '60', repayment: '等额本金', years: '10', downPayment: '20', commercialRate: '4', providentRate: '3' })
  const view = confirmed(d)
  assert.equal(view.ready, true)
  assert.equal(view.loanRows.find(row => row.label === '累计利息').value, '145,200 元')
  assert.equal(view.loanRows.find(row => row.label === '商贷本金 / 年利率').value, '480,000 元 / 4%')
  d.financeDraft.providentRate = ''
  assert.throws(() => confirmFinance(d), /公积金/)
})
test('edited budget, changed property, price, or regenerated valuation invalidates a confirmation', () => {
  for (const change of [
    d => { d.valuationReport.target.id = 'b' }, d => { d.valuationReport.effectiveUnitPrice++ },
    d => { d.valuationReport.target.areaSqm++ }, d => { d.valuationReport.valuationId = 'v2' },
    d => { d.financeDraft.vatRate = '0.2' }
  ]) {
    const d = data()
    assert.equal(confirmed(d).ready, true)
    change(d)
    assert.equal(inspectFinance(d).ready, false)
  }
})
test('manual report export accepts only confirmed finance tied to the current property form', () => {
  const d = { form: { communityName: '示例小区', area: '90' }, financeDraft: { ...createFinanceDraft(), priceWan: '180', deedRate: '1', vatRate: '0', incomeRate: '0' } }
  assert.equal(inspectFinance(d).ready, false)
  assert.equal(confirmed(d).ready, true)
  d.form.area = '120'
  assert.equal(inspectFinance(d).ready, false)
})

test('manual current listing price and returned target disagreements require a new confirmation', () => {
  const { pageMethods } = require('../utils/report-finance')
  const manual = { listingPrice: '10000', financeDraft: { ...createFinanceDraft(), priceWan: '100', deedRate: '1', vatRate: '0', incomeRate: '0' } }
  manual.financeView = confirmed(manual)
  manual.listingPrice = '12000'
  pageMethods.refreshBudgetScope.call({ data: manual, setData: patch => Object.assign(manual, patch) })
  assert.equal(manual.financeView.ready, false)
  assert.equal(manual.financeConfirmation, '')
  const d = data()
  d.houseId = 'a'
  assert.equal(confirmed(d).ready, true)
  d.houseId = 'b'
  assert.equal(inspectFinance(d).ready, false)
  assert.throws(() => confirmFinance(d), /房产与估价记录不一致/)
})

test('the legacy finance preview computes total loan from the edited unit price and area', () => {
  const vm = require('node:vm')
  const fs = require('node:fs')
  const path = require('node:path')
  const pageData = { rate: '3.6', age: '', financeConfirmation: '' }
  const ctx = { wx: { getStorageSync: () => ({ area: '90' }) },
    require: name => name.endsWith('report-finance.js') ? require('../utils/report-finance') : {},
    Page: page => { Object.assign(pageData, page) } }
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../pages/finance/finance.js'), 'utf8'), ctx)
  pageData.setData = patch => Object.assign(pageData.data, patch)
  pageData.onInput({ currentTarget: { dataset: { field: 'evalPrice' } }, detail: { value: '20000' } })
  assert.equal(pageData.data.loanAmount, '1530000')
})

test('PDF export buttons keep the normal export label without confirming budget', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  for (const page of ['guide/guide', 'houses/analyze/analyze']) {
    const wxml = fs.readFileSync(path.join(__dirname, '../pages', page + '.wxml'), 'utf8')
    assert.doesNotMatch(wxml, /去完成贷款和税费测算/)
    assert.match(wxml, /生成 PDF 报告/)
  }
})

test('each budget form registers its component on its page for the WeChat dependency compiler', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const root = path.join(__dirname, '..')
  const config = JSON.parse(fs.readFileSync(path.join(root, 'app.json'), 'utf8'))
  for (const page of config.pages) {
    if (!fs.readFileSync(path.join(root, page + '.wxml'), 'utf8').includes('<report-budget')) continue
    const options = JSON.parse(fs.readFileSync(path.join(root, page + '.json'), 'utf8'))
    assert.equal(options.usingComponents['report-budget'], '/components/report-budget/index', page)
  }
})
