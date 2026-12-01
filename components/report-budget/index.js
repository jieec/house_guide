const { TYPES, REPAYMENT } = require('../../utils/report-finance.js')
Component({
  properties: { draft: Object, result: Object },
  data: {
    types: TYPES, repayments: REPAYMENT,
    taxFields: [{ field: 'deedRate', label: '契税' }, { field: 'vatRate', label: '增值税及附加' }, { field: 'incomeRate', label: '个人所得税' }]
  },
  methods: {
    edit(e) {
      const field = e.currentTarget.dataset.field
      this.triggerEvent('edit', { field, value: e.detail.value })
    },
    choose(e) {
      const { field, value } = e.currentTarget.dataset
      this.triggerEvent('edit', { field, value })
    },
    confirm() { this.triggerEvent('confirm') }
  }
})
