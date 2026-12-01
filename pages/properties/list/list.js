const { CITIES, TYPES, listProperties } = require('../../../utils/batch-properties.js')

Page({
  data: {
    cities: ['全部城市', ...CITIES],
    cityIndex: 0,
    types: TYPES,
    type: '',
    keyword: '',
    properties: []
  },

  onLoad() {
    this.updateList()
  },

  updateList(changes = {}) {
    const { cityIndex, type, keyword } = { ...this.data, ...changes }
    const city = cityIndex === 0 ? '' : this.data.cities[cityIndex]
    this.setData({ ...changes, properties: listProperties({ city, type, keyword }) })
  },

  onCityChange(e) {
    this.updateList({ cityIndex: Number(e.detail.value) })
  },

  onTypeChange(e) {
    this.updateList({ type: TYPES[e.currentTarget.dataset.index].key })
  },

  onKeyword(e) {
    this.updateList({ keyword: e.detail.value })
  },

  resetFilters() {
    this.updateList({ cityIndex: 0, type: '', keyword: '' })
  },

  goDetail(e) {
    const id = e.currentTarget.dataset.id
    wx.navigateTo({ url: '/pages/properties/detail/detail?id=' + encodeURIComponent(id) })
  }
})
