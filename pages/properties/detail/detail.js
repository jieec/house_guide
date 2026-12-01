const { getProperty } = require('../../../utils/batch-properties.js')

Page({
  data: {
    property: null
  },

  onLoad(options = {}) {
    this.setData({ property: getProperty(options.id) })
  }
})
