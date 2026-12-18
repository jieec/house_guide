const pdf = require('./pdf.js')
const { mentionsPeerPricing, investorText } = require('./valuation-customer-text.js')

function value(v) {
  if (v === undefined || v === null || v === '') return '暂无数据'
  if (Array.isArray(v)) return v.length ? v.join('、') : '暂无数据'
  if (typeof v === 'object') return Object.keys(v).map(k => k + '：' + v[k]).join('；') || '暂无数据'
  return String(v)
}

function publicItem(item) {
  if (!item || [item.key, item.group, item.name, item.label, value(item.value)].some(mentionsPeerPricing)) return false
  // Legacy rows do not record an adoption decision. A price explicitly marked
  // as a candidate cannot be published simply by stripping its status label.
  const heading = [item.key, item.group, item.name, item.label].filter(Boolean).join(' ')
  const provisional = /候选|备选估价|待(?:人工)?(?:复核|审核|核价)|暂估.*待确认|未(?:予)?采用/
  return !provisional.test(heading) && !(/估价|估值|参考价|model/i.test(heading) && provisional.test(item.note || ''))
}
function lineItems(items) {
  return (items || []).filter(publicItem).map(item => ({
    label: investorText(item.label || item.name || '项目'),
    value: investorText(value(item.value !== undefined ? item.value : item)),
    note: mentionsPeerPricing(item.note) ? '' : investorText(item.note || ''),
    key: item.key, amount: item.amount,
    emphasis: !!item.emphasis, detail: !!item.detail,
    warning: !!item.warning, highlight: !!item.highlight,
    group: investorText(item.group || '')
  })).filter(item => item.label && item.value)
}

const { collectValuation: buildValuation, READY_STATUSES } = require('./valuation-document.js')
const { inspectFinance } = require('./report-finance.js')
function snapshot(v) { return JSON.parse(JSON.stringify(v)) }
function collectValuation(d) { return buildValuation(d, inspectFinance(d)) }

// Legacy pages also contain bank lists, old loan/tax estimates and editing
// controls. Export only saved report fields, using the labels shown to readers.
function legacyRows(values, fields) {
  return Object.entries(fields)
    .filter(([key]) => values[key] !== undefined && values[key] !== null && values[key] !== '')
    .map(([key, label]) => ({ label, value: values[key] }))
}
function collect(page) {
  const currentPage = page.data || {}
  if (currentPage.valuationReport) return collectValuation(currentPage)
  const finance = inspectFinance(currentPage)
  const d = currentPage
  const savedBasic = wx.getStorageSync('basic') || {}
  const savedAnalysis = wx.getStorageSync('analysis') || {}
  const savedConclusion = wx.getStorageSync('conclusion') || {}
  const savedFinance = wx.getStorageSync('finance') || {}
  const current = { ...savedBasic, ...savedAnalysis, ...savedConclusion, ...savedFinance, ...d }
  const report = d.report || {}
  const selected = d.selectedCommunity || {}
  const missing = (report.missing || []).filter(item => !mentionsPeerPricing(item)).map(item => investorText(value(item))).filter(Boolean)
  const chart = lineItems(report.prices)
  const basic = report.basic && report.basic.length ? report.basic : legacyRows({ ...savedBasic, ...selected, ...d.form }, {
    communityName: '小区名称', areaRank: '区域', traffic: '交通', school: '周边学校',
    area: '面积（㎡）', age: '房龄（年）', avgPrice: '小区均价', recentDealPrice: '近期价格参考', recentDealVolume: '近期记录数', historyPrice: '历史价格参考', historyDealCount: '历史记录数'
  })
  const prices = report.prices && report.prices.length ? report.prices : legacyRows(current, {
    salePrice: '销售价', evalPrice: '评估单价', auctionPrice: '拍卖成交价', listingPrice: '挂牌价', recentDealPrice: '近期价格参考', avgPrice: '小区均价',
    rentPerSqm: '单位面积租金', pricePerSqm: '单位面积价格', suggestPrice: '参考出价', returnRate: '回报率',
    dealVolume: '近期记录数', trendNote: '走势判断', rentRatioResult: '租售比', annualReturnResult: '年化回报率'
  })
  const advice = report.advice ? [
    { label: '投资综合评分', value: report.advice.investment && report.advice.investment.totalScore + '分', emphasis: true, group: '投资结论' },
    { label: '投资建议', value: report.advice.investment && report.advice.investment.level, emphasis: true, group: '投资结论' },
    ...(report.advice.investment && report.advice.investment.categories || []).flatMap(category => [
      { label: category.name + '评分', value: category.score + '分（分项占比 ' + category.pct + '%）', emphasis: true, group: '投资维度' },
      { label: '判断标准', value: category.threshold, group: category.name, detail: true },
      ...(category.details || []).map(detail => ({ label: detail.label, value: detail.value, group: category.name, detail: true, highlight: detail.highlight }))
    ]),
    { label: '自住综合评分', value: report.advice.selfuse && report.advice.selfuse.totalScore + '分', emphasis: true, group: '自住结论' },
    { label: '自住建议', value: report.advice.selfuse && report.advice.selfuse.level, emphasis: true, group: '自住结论' },
    ...(report.advice.selfuse && report.advice.selfuse.categories || []).flatMap(category => [
      { label: category.name + '评分', value: category.score + '分（分项占比 ' + category.pct + '%）', emphasis: true, group: '自住维度' },
      { label: '判断标准', value: category.threshold, group: category.name, detail: true },
      ...(category.details || []).map(detail => ({ label: detail.label, value: detail.value, group: category.name, detail: true, highlight: detail.highlight }))
    ])
  ] : legacyRows({ ...savedConclusion, ...savedAnalysis, ...d }, {
    grade: '购置评级', gradeDesc: '评级说明', gap: '与参考价格差额', trendNote: '市场走势', basePolicy: '基本政策（手工录入）', localPolicy: '地方政策（手工录入）'
  })
  const policyItems = (report.policies || []).flatMap(policy => Object.keys(policy).map(key => ({ label: (policy.city || '政策') + ' · ' + key, value: policy[key], detail: true, group: '政策依据' })))
  const toolItems = []
  ;(report.tools || []).filter(tool => !/贷款|税费/.test(tool.label)).forEach(tool => {
    // 工具标题
    toolItems.push({ label: tool.label, value: tool.value || tool.note, group: '工具结论', emphasis: true })
    
    // 展开所有部件明细
    ;(tool.parts || []).forEach(part => {
      toolItems.push({ label: part.name, value: part.value, group: tool.label, detail: true })
    })
    
    // 计算公式
    if (tool.formula && !/估价|估值|评估价|参考价|基准价|指导价|成交价预测/.test(tool.label)) {
      toolItems.push({ label: '计算公式', value: tool.formula, group: tool.label, detail: true, highlight: true })
    }
    
    // 输入参数
    if (tool.inputs && tool.inputs.length) {
      tool.inputs.forEach(input => {
        toolItems.push({ label: '参数 · ' + input.label, value: input.value, group: tool.label, detail: true })
      })
    }
    
    // 风险提示
    if (tool.warning) {
      toolItems.push({ label: '风险提示', value: tool.warning, group: tool.label, warning: true })
    }
  })
  
  if (finance.ready) {
    for (const [group, rows] of [['贷款测算', finance.loanRows], ['交易税费', finance.taxRows]]) {
      for (const it of rows) toolItems.push({ label: it.label, value: it.value, group })
    }
  }
  if (!toolItems.length) toolItems.push({ label: '预算状态', value: finance.message })
  return {
    chart,
    adviceVisual: report.advice || null,
    generatedAt: new Date().toLocaleDateString(),
    title: selected.community || d.communityName || savedBasic.communityName || '房产评估报告',
    subtitle: [selected.city || d.city, selected.district || d.district].filter(Boolean).join(' '),
    updatedAt: d.updatedAt || '',
    missing,
    summary: {
      investmentScore: report.advice && report.advice.investment ? report.advice.investment.totalScore : '',
      investmentLevel: report.advice && report.advice.investment ? investorText(report.advice.investment.level) : '暂无结论',
      selfuseScore: report.advice && report.advice.selfuse ? report.advice.selfuse.totalScore : '',
      selfuseLevel: report.advice && report.advice.selfuse ? investorText(report.advice.selfuse.level) : '暂无结论',
      dataStatus: missing.length ? '部分资料未载明' : '数据完整'
    },
    sections: [
      { number: '01', title: '基本信息', items: lineItems(basic).concat(lineItems([{ label: '交通配套', value: report.traffic }, { label: '教育配套', value: report.schools }])) },
      { number: '02', title: '价值分析', items: lineItems(prices).concat(lineItems(report.priceDetails || []).map(item => ({ ...item, detail: true }))) },
      { number: '03', title: '购置建议', items: lineItems(advice).concat(lineItems(policyItems)) },
      { number: '04', title: '工具使用与测算', items: lineItems(toolItems) }
    ]
  }
}

// Paint one A4 page at a time; a fixed 2x canvas keeps memory bounded on phones.
const layout = require('./report-layout.js')
function draw(page, data) {
  return new Promise((resolve, reject) => {
    wx.createSelectorQuery().in(page).select('#pdfCanvas').fields({ node: true, size: true }).exec(async res => {
      const canvas = res && res[0] && res[0].node
      if (!canvas) return reject(new Error('报告画布不可用'))
      const paths = []
      try {
        canvas.width = layout.width * 2
        canvas.height = layout.height * 2
        const ctx = canvas.getContext('2d')
        ctx.scale(2, 2)
        const pages = layout.buildPages(ctx, data)
        for (let i = 0; i < pages.length; i++) {
          wx.showLoading({ title: '生成报告 ' + (i + 1) + '/' + pages.length })
          layout.paintPage(ctx, pages[i])
          await new Promise(ok => canvas.requestAnimationFrame ? canvas.requestAnimationFrame(ok) : setTimeout(ok, 32))
          const path = await new Promise((ok, fail) => wx.canvasToTempFilePath({
            canvas,
            destWidth: layout.width * 2, destHeight: layout.height * 2,
            fileType: 'jpg', quality: 0.95,
            success: r => r.tempFilePath ? ok(r.tempFilePath) : fail(new Error('报告图片路径为空')),
            fail
          }))
          paths.push(path)
        }
        resolve({ paths, sheets: data.valuationSnapshot ? pages.map(p => p.sheet) : undefined })
      } catch (e) {
        paths.forEach(path => wx.getFileSystemManager().unlink({ filePath: path, fail() {} }))
        reject(e)
      } finally {
        canvas.width = 1; canvas.height = 1
      }
    })
  })
}

async function exportReport(page) {
  if (page._exportingReport) return
  page._exportingReport = true
  wx.showLoading({ title: '正在排版报告' })
  let paths = []
  try {
    const current = page.data || {}
    if (Object.prototype.hasOwnProperty.call(current, 'valuationReport')) {
      if (current.valuationLoading) throw new Error('评估正在生成，请完成后再导出')
      if (current.valuationDirty) throw new Error('房产信息已修改，请重新评估后导出')
      if (current.valuationError) throw new Error('当前评估失败，请重新生成后导出')
      if (!current.valuationReport || !READY_STATUSES.includes(current.valuationReport.status)) throw new Error('请先生成完整评估结果')
    }
    const frozen = snapshot(current)
    const finance = inspectFinance(frozen)
    if (!finance.ready) throw new Error(finance.message || '请完成贷款和交易税费预算后再导出报告')
    const data = collect({ data: frozen })
    const drawing = await draw(page, data)
    paths = drawing.paths
    const result = await pdf.generate(paths, drawing.sheets)
    wx.hideLoading()
    await new Promise((resolve, reject) => wx.openDocument({ filePath: result.path, fileType: 'pdf', showMenu: true, success: resolve, fail: reject }))
    // PDF 成功生成并打开后，强制弹出评分窗口；评分组件提交后才会关闭。
    if (typeof page.showRatingDialog === 'function') page.showRatingDialog({ source: 'pdf' })
    return { ok: true, path: result.path, valuationId: data.valuationId || '' }
  } catch (err) {
    wx.hideLoading()
    wx.showToast({ title: err.message || err.errMsg || '报告生成失败', icon: 'none' })
    return { ok: false, error: err.message || err.errMsg || '报告生成失败' }
  } finally {
    paths.forEach(path => wx.getFileSystemManager().unlink({ filePath: path, fail() {} }))
    page._exportingReport = false
  }
}
module.exports = { exportReport, collect, collectValuation }
