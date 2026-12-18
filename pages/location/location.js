const app = getApp()
const cities = require('../../utils/city-service.js')
const emptyProperty = { estate: '', buildingCount: '', community: '' }

Page({
  data: {
    provinces: cities.regions.map(p => p.name),
    cityOptions: [], districts: [], pIndex: 0, cIndex: 0, dIndex: 0,
    districtInput: '', ...emptyProperty, coverage: null, coverageError: false, stale: false
  },
  onLoad() { return this.loadCoverage() },
  async loadCoverage() {
    this.setData({ coverageError: false })
    try {
      const { counts, stale } = await cities.loadCoverage()
      this._counts = counts
      const loc = cities.normalizeLocation(app.globalData.location)
      const city = loc ? loc.city : cities.DEFAULT_CITY
      this.setData({ stale: !!stale })
      this.refreshCities(cities.byName.get(city).pIndex, city)
      if (loc) {
        const dIndex = this.data.districts.indexOf(loc.district)
        this.setData({
          dIndex: Math.max(0, dIndex), districtInput: dIndex < 0 ? loc.district : '',
          estate: loc.estate, buildingCount: loc.buildingCount, community: loc.community
        })
      }
    } catch (_) {
      this.setData({ coverageError: true })
    }
  },
  refreshCities(pIndex, preferred) {
    const options = cities.sortedCities(this._counts, pIndex)
    const cIndex = Math.max(0, options.findIndex(c => c.name === preferred))
    this._options = options
    this.setData({ pIndex, cityOptions: options.map(c => c.name + ' · ' + c.label) })
    this.selectCity(cIndex)
  },
  selectCity(cIndex) {
    const coverage = this._options[cIndex]
    const districts = cities.byName.get(coverage.name).districts
    this.setData({ cIndex, coverage, districts, dIndex: 0, districtInput: '', ...emptyProperty })
  },
  onProvinceChange(e) {
    const index = Number(e.detail.value)
    if (index !== this.data.pIndex) this.refreshCities(index)
  },
  onCityChange(e) {
    const index = Number(e.detail.value)
    if (this._options[index].status === 'closed') {
      wx.showToast({ title: cities.CLOSED_MESSAGE, icon: 'none' })
      return
    }
    if (index !== this.data.cIndex) this.selectCity(index)
  },
  onDistrictChange(e) {
    const dIndex = Number(e.detail.value)
    if (dIndex !== this.data.dIndex) this.setData({ dIndex, ...emptyProperty })
  },
  onInput(e) {
    const field = e.currentTarget.dataset.field
    const text = e.detail.value
    const value = cities.clean(text) ? text : ''
    const reset = field === 'districtInput' ? emptyProperty : {}
    this.setData({ ...reset, [field]: value })
    return value
  },
  save() {
    if (this._saving) return
    const d = this.data
    if (!d.coverage || d.coverage.status === 'closed') {
      wx.showToast({ title: d.coverage ? cities.CLOSED_MESSAGE : '请先选择城市', icon: 'none' })
      return
    }
    app.setLocation({
      city: d.coverage.name,
      district: d.districts.length ? d.districts[d.dIndex] : d.districtInput,
      estate: d.estate, buildingCount: d.buildingCount, community: d.community
    })
    this._saving = true
    const result = {
      fail: () => {
        this._saving = false
        wx.showToast({ title: '定位已保存，请返回上一页', icon: 'none' })
      }
    }
    if (getCurrentPages().length > 1) wx.navigateBack(result)
    else wx.switchTab({ url: '/pages/index/index', ...result })
  }
})
