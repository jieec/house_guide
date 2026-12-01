const test = require('node:test')
const assert = require('node:assert/strict')
const { collectSales, replay } = require('../scripts/backtest-zhuhai.cjs')
const engine = { ...require('../cloudfunctions/aiChat/lib/data'), ...require('../cloudfunctions/aiChat/lib/baseline') }

test('holdout excludes the target, same-day sales, future summaries, duplicate and foreign-city records', async () => {
  const row = (date, price, url) => ({date, unit_price:price, url, title:'测试小区 2室1厅 80平米'})
  const prior = row('2026.10.29',10000,'https://zh.ke.com/chengjiao/101.html')
  const data = collectSales([{_id:'c',city:'珠海',community:'示例小区',propertyType:'住宅',price:{price:70000,dealRecords:[prior]},
    deals:{avg_unit_price:80000, count:200, recent:[prior,row('2026.10.30',99000,'https://gz.ke.com/chengjiao/1.html'),
      row('2026.11.01',11000,''),row('2026.11.01',12000,''),row('2026.12.01',55000,'')]}}])
  const result = await replay(data, '2026-11-01','2026-11-30', engine)
  assert.equal(result.paired, 2)
  assert.equal(result.filtered.crossCity,1)
  assert.equal(result.filtered.duplicate,1)
  assert.deepEqual(result.rows.map(r=>r.current),[10000,10000])
  assert.equal(result.groups.school['未知'].current.n,2)
  const empty = await replay(data, '2027-01-01','2027-01-31', engine)
  assert.equal(empty.old,null)
})

test('only signed local rows enter holdout and different verified sales can have the same price and area', () => {
  const row = {date:'2026-11-01',area:80,unit_price:10000}
  const data = collectSales([{_id:'c', city:'珠海',community:'示例',deals:{recent:[
    {...row,city:'深圳'}, {...row,transactionStatus:'流拍'},
    {...row,url:'https://zh.ke.com/chengjiao/a'}, {...row,url:'https://zh.ke.com/chengjiao/b'}, {...row}
  ]}}], [{city:'珠海',community:'其他小区',communityId:'c',status:'已成交',deal_date:row.date,deal_unit_price:10500}])
  assert.equal(data.sales.length,2)
  assert.equal(data.counts.crossCity,1)
  assert.equal(data.counts.duplicate,1)
})
