const app = getApp()
const cities = require('../../utils/city-service.js')
const lookup = require('../../utils/community-search.js')
const reportExport = require('../../utils/report-export.js')
const ratingGate = require('../../utils/rating-gate.js')
const share = require('../../utils/share.js')
const cf = require('../../utils/commfetch.js')
const businessCompetitors = require('../../utils/business-competitors.js')

const reportFinance = require('../../utils/report-finance.js')

function emptyForm() {
  return {
    areaRank: '', traffic: '', school: '', competitors: '', avgPrice: '', recentDealPrice: '',
    recentDealVolume: '', historyPrice: '', historyDealCount: '', age: '', tax: '', area: ''
  }
}

Page({
  ...reportFinance.pageMethods,
  ...ratingGate.pageMethods,
  data: {
    ...ratingGate.data,
    ...reportFinance.initialData,
    keyword: '',
    searching: false,
    searchResults: [],
    city: '',
    communityName: '',
    autoFilled: false,
    fillNote: '',
    form: emptyForm(),
    coverage: null,
    coverageError: false
  },
  onShow() {
    share.enableShareMenu()
    this._disposed = false
    const loc = cities.normalizeLocation(app.globalData.location)
    const city = loc ? loc.city : ''
    const scope = cities.scope(loc)
    if (scope !== this._scope) {
      this._scope = scope
      this._fillSeq = (this._fillSeq || 0) + 1
      lookup.reset(this)
      this.setData({
        city, keyword: '', communityName: '', coverage: null, coverageError: false,
        autoFilled: false, fillNote: '', form: wx.getStorageSync('basic') || emptyForm(),
        ...reportFinance.initialFinance()
      })
      this.refreshBudgetScope()
    }
    if (city) return this.loadCoverage()
  },
  async loadCoverage() {
    const city = this.data.city
    this.setData({ coverageError: false })
    try {
      const { counts } = await cities.loadCoverage()
      if (this._disposed || city !== this.data.city) return
      const coverage = cities.coverageFor(city, counts)
      this.setData({ coverage })
      if (coverage.status !== 'open') {
        lookup.reset(this)
        this._fillSeq++
        this.setData({ keyword: '', communityName: '', autoFilled: false })
        return
      }
      const loc = cities.normalizeLocation(app.globalData.location)
      if (loc && loc.community && !this.data.keyword && !this.data.communityName) this.autoFill(loc.community)
    } catch (_) {
      if (!this._disposed && city === this.data.city) this.setData({ coverageError: true })
    }
  },
  goLocation() { wx.navigateTo({ url: '/pages/location/location' }) },
  onUnload() { this._disposed = true },
  onInput(e) {
    const field = e.currentTarget.dataset.field
    this.setData({ ['form.' + field]: e.detail.value })
    this.refreshBudgetScope()
  },
  onKeyword(e) {
    lookup.reset(this)
    const keyword = this.data.coverage?.status === 'open' ? cities.clean(e.detail.value) : ''
    this._fillSeq++
    if (this.data.communityName && this.data.communityName !== keyword) {
      this.setData({ form: emptyForm(), communityName: '', fillNote: '', autoFilled: false, ...reportFinance.initialFinance() })
    }
    this.setData({ keyword })
    this.refreshBudgetScope()
    if (keyword) lookup.search(this)
    return keyword
  },
  retrySearch() { return lookup.search(this) },
  pickCommunity(e) {
    const item = lookup.selected(this, e)
    if (!item) return
    lookup.reset(this)
    return this.autoFill(item.community)
  },
  autoFill(name) {
    const city = this.data.city
    if (!city || !cities.clean(name) || this.data.coverage?.status !== 'open') return
    const seq = ++this._fillSeq
    this.setData({ communityName: name, keyword: name, autoFilled: false })
    this.refreshBudgetScope()
    const loc = app.globalData.location || {}
    return Promise.all([cf.getCommDoc(city, name), this.getListStats(city, name)]).then(async ([doc, stats]) => {
      if (this._disposed || seq !== this._fillSeq) return
      const f = { ...this.data.form }
      let filled = false
      if (doc) {
        filled = true
        const base = doc.base || {}
        const price = doc.price || {}
        const pois = doc.pois || {}
        if (loc.district) f.areaRank = loc.district
        f.traffic = cf.poisToText(pois, ['subway', 'bus'], 5)
        f.school = cf.poisToText(pois, ['school'], 5)
        try {
          const db = wx.cloud.database()
          const comps = await businessCompetitors.query(db, city, name, doc)
          f.competitors = comps.slice(0, 5).map(n => n.name + '(' + n.value + '，' + String(n.meta).split(' · ')[0] + ')').join('、')
        } catch (_) {
          f.competitors = ''
        }
        if (this._disposed || seq !== this._fillSeq) return
        if (price.price) {
          f.avgPrice = price.price
          f.historyPrice = f.historyPrice || price.price
        }
        if (base.completionTime) {
          const y = parseInt(base.completionTime, 10)
          if (y) f.age = String(new Date().getFullYear() - y)
        }
      }
      if (stats.count) {
        filled = true
        f.recentDealVolume = String(stats.count)
        f.historyDealCount = String(stats.count)
        if (stats.minPrice) f.recentDealPrice = stats.minPrice
        if (stats.avgArea) {
          f.area = String(Math.round(stats.avgArea))
          if (f.avgPrice) f.tax = String(Math.round(Number(f.avgPrice) * stats.avgArea * 0.01))
        }
      }
      this.setData({
        form: f,
        autoFilled: filled,
        fillNote: filled ? (doc ? '安居客小区数据 + 房源库统计' : '房源库统计') : '云端暂无该小区数据'
      })
      this.refreshBudgetScope()
      if (!filled) {
        wx.showToast({ title: '云端暂无该小区数据，请手动填写', icon: 'none' })
      }
    }).catch(() => {
      if (!this._disposed && seq === this._fillSeq) {
        wx.showToast({ title: '小区资料加载失败，请重新选择', icon: 'none' })
      }
    })
  },
  getListStats(city, name) {
    const db = wx.cloud.database()
    const countP = db.collection('houses')
      .where({ city, community: name, category: '二手房' })
      .count()
      .then(res => res.total || 0)
      .catch(() => 0)
    const listP = db.collection('houses')
      .where({ city, community: name, category: '二手房' })
      .limit(20)
      .get()
      .then(res => {
        const list = res.data || []
        let minPrice = 0
        let sumArea = 0
        let n = 0
        for (const it of list) {
          const up = parseFloat(it.unit_price)
          const ar = parseFloat(it.area_sqm)
          if (up && (!minPrice || up < minPrice)) minPrice = up
          if (ar) {
            sumArea += ar
            n++
          }
        }
        return { minPrice: minPrice ? String(Math.round(minPrice)) : '', avgArea: n ? sumArea / n : 0 }
      })
      .catch(() => ({ minPrice: '', avgArea: 0 }))
    return Promise.all([countP, listP]).then(([count, st]) => ({ count, ...st }))
  },
  exportPdf() {
    if (this.checkBudgetBeforeExport()) return reportExport.exportReport(this)
  },
  save() {
    wx.setStorageSync('basic', this.data.form)
    this.refreshBudgetScope()
    wx.showToast({ title: '已保存', icon: 'success' })
  },
  onShareAppMessage() {
    return share.appMessage({ path: '/pages/index/index', query: 'from=share_basic' })
  },
  onShareTimeline() {
    return share.timeline({ query: 'from=timeline_basic' })
  }
})
