const { toValuationView } = require('../../utils/valuation-result.js')
Component({
  properties: { report: { type: Object, value: null }, loading: { type: Boolean, value: false }, error: { type: String, value: '' } },
  data: { view: null, recordsExpanded: false },
  observers: { report(report) { this.setData({ view: toValuationView(report), recordsExpanded: false }) } },
  methods: {
    retry() { this.triggerEvent('retry') },
    toggleRecords() { this.setData({ recordsExpanded: !this.data.recordsExpanded }) }
  }
})
