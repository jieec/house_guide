const app = getApp()
const cities = require('../../utils/city-service.js')
const share = require('../../utils/share.js')
const LIST_CACHE = {}
const CACHE_TTL = 30000
const PAGE_SIZE = 40

// 聚合按小区名分页，输入关键词时搜索全部分组，不受首批 500 条限制。
async function readCommunities(city, type) {
  const db = wx.cloud.database()
  const match = { city }
  if (type) match.category = type
  const list = []
  const batch = 2000
  for (let skip = 0; ; skip += batch) {
    const res = await db.collection('houses').aggregate()
      .match(match)
      .group({ _id: '$community', count: db.command.aggregate.sum(1) })
      .sort({ count: -1, _id: 1 }).skip(skip).limit(batch).end()
    for (const row of res.list) {
      const name = cities.clean(row._id)
      if (name) list.push({ _id: name, count: row.count })
    }
    if (res.list.length < batch) return list
  }
}

Page({
  data: {
    city: cities.DEFAULT_CITY,
    coverage: null,
    coverageError: false,
    stale: false,
    types: [
      { key: '', name: '全部' },
      { key: '二手房', name: '二手房' },
      { key: '租房', name: '租房' },
      { key: '新房', name: '新房' }
    ],
    typeIndex: 0,
    keyword: '',
    matchCount: 0,
    communities: [],
    newHouses: [],
    newPage: 0,
    newHasMore: true,
    loading: false,
    cloudOk: true,
    showCityPanel: false,
    citySearch: '',
    cityFiltered: []
  },

  async onShow() {
    share.enableShareMenu()
    const seq = this._version = (this._version || 0) + 1
    const loc = cities.normalizeLocation(app.globalData.location)
    const city = loc ? loc.city : cities.DEFAULT_CITY
    if (city !== this.data.city) this.resetCity(city)
    this.setData({ coverageError: false })
    try {
      const { counts, stale } = await cities.loadCoverage()
      if (seq !== this._version) return
      this._cities = cities.sortedCities(counts)
      this.setData({ coverage: cities.coverageFor(city, counts), stale: !!stale })
      if (this.data.showCityPanel) this.buildCityFiltered(this.data.citySearch)
      return this.reload()
    } catch (_) {
      if (seq === this._version) this.setData({ coverageError: true, loading: false })
    }
  },

  onUnload() { this._version++ },

  onReachBottom() {
    if (this.data.showCityPanel || this.data.loading || !this.data.cloudOk) return
    if (this.data.types[this.data.typeIndex].key === '新房') {
      this.loadNewHouses(false)
    } else if (this.data.communities.length < this.data.matchCount) {
      this.applyFilter(this.data.communities.length + PAGE_SIZE)
    }
  },

  openCityPanel() {
    if (!this._cities || this.data.coverageError) return this.onShow()
    this.setData({ showCityPanel: true, citySearch: '' })
    this.buildCityFiltered('')
  },

  closeCityPanel() { this.setData({ showCityPanel: false }) },

  onCitySearch(e) {
    const kw = cities.clean(e.detail.value)
    this.setData({ citySearch: kw })
    this.buildCityFiltered(kw)
    return kw
  },

  clearCitySearch() {
    this.setData({ citySearch: '' })
    this.buildCityFiltered('')
  },

  buildCityFiltered(kw) {
    const text = cities.cityName(kw)
    this.setData({ cityFiltered: this._cities.filter(c => !text || c.name.includes(text)) })
  },

  resetCity(city) {
    this._list = []
    this.setData({ city, coverage: null, keyword: '', typeIndex: 0, communities: [],
      matchCount: 0, newHouses: [], showCityPanel: false, citySearch: '' })
  },

  pickCity(e) {
    const entry = this._cities.find(c => c.name === e.currentTarget.dataset.city)
    if (!entry || entry.status === 'closed') {
      wx.showToast({ title: cities.CLOSED_MESSAGE, icon: 'none' })
      return
    }
    app.setCity(entry.name)
    this.resetCity(entry.name)
    this.setData({ coverage: entry })
    return this.reload()
  },

  onTypeChange(e) {
    this.setData({ typeIndex: Number(e.currentTarget.dataset.index), keyword: '' })
    return this.reload()
  },

  onKeyword(e) {
    const keyword = cities.clean(e.detail.value)
    this.setData({ keyword })
    this.applyFilter()
    return keyword
  },

  applyFilter(limit = PAGE_SIZE) {
    const keyword = this.data.keyword
    const list = this._list || []
    const matches = keyword ? list.filter(c => c._id.includes(keyword)) : list
    this.setData({ communities: matches.slice(0, limit), matchCount: matches.length })
  },

  reload() {
    const seq = ++this._version
    const { city, coverage, typeIndex, types } = this.data
    const type = types[typeIndex].key
    this._list = []
    this.setData({ loading: false, cloudOk: true, communities: [], matchCount: 0, newHouses: [], newPage: 0 })
    if (!coverage || coverage.status === 'closed') return
    if (type === '新房') return this.loadNewHouses(true)
    const cacheKey = city + '|' + type
    const cached = LIST_CACHE[cacheKey]
    if (cached && Date.now() - cached.time < CACHE_TTL) {
      this._list = cached.list
      this.applyFilter()
      return
    }
    this.setData({ loading: true })
    return readCommunities(city, type).then(list => {
      if (seq !== this._version) return
      LIST_CACHE[cacheKey] = { time: Date.now(), list }
      this._list = list
      this.applyFilter()
      this.setData({ loading: false })
    }).catch(() => {
      if (seq === this._version) this.setData({ loading: false, cloudOk: false })
    })
  },

  async loadNewHouses(reset) {
    if (this.data.loading || (!reset && !this.data.newHasMore)) return
    const seq = this._version
    const page = reset ? 0 : this.data.newPage
    this.setData({ loading: true })
    try {
      const db = wx.cloud.database()
      const res = await db.collection('houses').where({ city: this.data.city, category: '新房' })
        .orderBy('created_at', 'desc').skip(page * 20).limit(20).get()
      if (seq !== this._version) return
      const arr = res.data.map(h => ({ ...h, title: cities.clean(h.title) || cities.clean(h.address) || '新房楼盘' }))
      this.setData({
        newHouses: reset ? arr : this.data.newHouses.concat(arr),
        newPage: page + 1, newHasMore: arr.length === 20, loading: false
      })
    } catch (_) {
      if (seq === this._version) this.setData({ loading: false, cloudOk: false })
    }
  },

  goCommunity(e) {
    const name = cities.clean(e.currentTarget.dataset.name)
    if (!name || !this._list.some(row => row._id === name)) return
    const city = this.data.city
    const type = this.data.types[this.data.typeIndex].key
    wx.navigateTo({
      url: '/pages/houses/community/community?city=' + encodeURIComponent(city) +
        '&name=' + encodeURIComponent(name) +
        '&type=' + encodeURIComponent(type || '')
    })
  },

  goDetail(e) {
    wx.navigateTo({ url: '/pages/houses/detail/detail?id=' + e.currentTarget.dataset.id })
  },

  goBatchProperties() {
    wx.navigateTo({ url: '/pages/properties/list/list' })
  },

  goAnalyze(e) {
    wx.navigateTo({ url: '/pages/houses/analyze/analyze?id=' + e.currentTarget.dataset.id })
  },
  onShareAppMessage() {
    return share.appMessage({ path: '/pages/houses/houses', query: 'from=share_houses' })
  },
  onShareTimeline() {
    return share.timeline({ query: 'from=timeline_houses' })
  }
})
