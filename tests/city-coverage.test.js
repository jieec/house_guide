const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const cities = require('../utils/city-service')
const lookup = require('../utils/community-search')
const { getCommDoc } = require('../utils/commfetch')

const counts = {
  珠海: { houses: 1234, communities: 50 },
  深圳: { houses: 999, communities: 30 },
  佛山: { houses: 1000, communities: 0 }
}
const event = value => ({ detail: { value } })
const tap = dataset => ({ currentTarget: { dataset } })
const deferred = () => {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

function load(file, context, service = cities) {
  const filename = path.join(__dirname, '..', file)
  const local = createRequire(filename)
  const dest = {}
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), {
    module: dest,
    require: name => name.endsWith('city-service.js') ? service : local(name),
    App: definition => { dest.exports = definition },
    Page: definition => { dest.exports = definition },
    setTimeout, clearTimeout, console, ...context
  })
  return dest.exports
}

function setup(initial = { city: '珠海市' }) {
  const storage = new Map([['location', initial]])
  const messages = []
  const wx = {
    getStorageSync: key => storage.get(key),
    setStorageSync: (key, value) => storage.set(key, value),
    removeStorageSync: key => storage.delete(key),
    showToast: data => messages.push(data.title)
  }
  const app = load('app.js', { wx })
  app.onLaunch()
  const page = name => {
    const definition = load('pages/' + name + '/' + name + '.js', { wx, getApp: () => app },
      { ...cities, loadCoverage: async () => ({ counts }) })
    definition.setData = patch => Object.assign(definition.data, patch)
    return definition
  }
  return { app, wx, storage, page, messages }
}

test('all supported cities are unique, sorted by access before size, with suffix aliases', () => {
  const list = cities.sortedCities(counts)
  assert.equal(list.length, cities.regions.flatMap(r => r.cities).length)
  assert.deepEqual(list.slice(0, 3).map(c => c.name), ['珠海', '深圳', '佛山'])
  assert.equal(cities.coverageFor('珠海市', counts).label, '已开放')
  assert.equal(cities.coverageFor('佛山', counts).label, '部分开放')
  assert.equal(cities.coverageFor('韶关', counts).label, '暂未开放')
})

test('bad cached field values never become a location, district or property name', () => {
  for (const value of [undefined, null, '  ', ' Undefined ', 'NULL', {}, 21, ['错误']]) {
    assert.equal(cities.clean(value), '')
    assert.equal(cities.normalizeLocation({ city: value }), null)
    assert.equal(cities.normalizeLocation({ city: '深圳', community: value }).community, '')
  }
  const old = cities.normalizeLocation({ city: '深圳', province: '北京市', district: '东城区', estate: '旧楼盘', community: '旧小区' })
  assert.equal(old.province, '广东省')
  assert.equal(old.community + old.district + old.estate, '')
  assert.equal(cities.locationTitle(cities.normalizeLocation({ city: '北京市' })), '北京')
})

test('same city preserves location; changing city clears dependents and isolates saved drafts', () => {
  const { app, storage } = setup({ city: '珠海市', district: '香洲区', community: '格力海岸', buildingCount: 4 })
  const original = app.globalData.location
  storage.set('basic', { area: 96 })
  storage.set('finance', { rate: 3 })
  storage.set('records', ['history'])
  app.setCity('珠海')
  assert.equal(app.globalData.location.community, '格力海岸')
  app.setCity('北京市')
  const loc = storage.get('location')
  assert.equal(loc.province, '北京市')
  assert.equal(loc.district + loc.community + loc.estate + loc.buildingCount, '')
  assert.equal(storage.has('basic') || storage.has('finance'), false)
  assert.deepEqual(storage.get('records'), ['history'])
  app.setLocation(original)
  assert.equal(storage.get('basic').area, 96)
  assert.equal(storage.get('finance').rate, 3)
})

test('location picker rejects closed cities and clears child fields on city or district change', async () => {
  const { app, page, messages } = setup({ city: '珠海市', district: '金湾区', community: '旧小区', buildingCount: 8 })
  const p = page('location')
  await p.onLoad()
  assert.equal(p.data.districts[p.data.dIndex], '金湾区')
  p.onCityChange(event(p._options.findIndex(c => c.status === 'closed')))
  assert.equal(p.data.coverage.name, '珠海')
  assert.equal(messages.at(-1), cities.CLOSED_MESSAGE)
  p.onDistrictChange(event(0))
  assert.equal(p.data.community + p.data.buildingCount, '')
  p.onInput({ ...event(' Undefined '), ...tap({ field: 'community' }) })
  assert.equal(p.data.community, '')
  p.onInput({ ...event('新小区'), ...tap({ field: 'community' }) })
  p.onCityChange(event(p._options.findIndex(c => c.name === '佛山')))
  assert.equal(p.data.community, '')
  assert.equal(p.data.coverage.status, 'partial')
  assert.equal(app.globalData.location.city, '珠海')
})

test('coverage refreshes are coalesced; offline uses only last good statistics and can retry', async () => {
  const wx = { getStorageSync() {}, setStorageSync() {} }
  const service = load('utils/city-service.js', { wx })
  const a = service.loadCoverage()
  assert.equal(a, service.loadCoverage())
  await assert.rejects(a)
  wx.getStorageSync = () => ({ counts, time: 1 })
  const fallback = await service.loadCoverage()
  assert.equal(fallback.stale, true)
  assert.equal(fallback.counts.珠海.houses, 1234)
})

test('both search pages decline missing or partial cities, and drop old selections when switching', async () => {
  for (const name of ['guide', 'basic']) {
    const { app, page } = setup(null)
    const p = page(name)
    await p.onShow()
    assert.equal(p.onKeyword(event('旧小区')), '')
    app.setCity('珠海')
    await p.onShow()
    Object.assign(p.data, { keyword: '旧小区', searchResults: [{ community: '旧小区' }] })
    if (name === 'guide') Object.assign(p.data, { selectedCommunity: {}, valuationReport: {}, valuationExportable: true })
    else Object.assign(p.data, { communityName: '旧小区', autoFilled: true })
    app.setCity('佛山')
    await p.onShow()
    assert.equal(p.data.coverage.status, 'partial')
    assert.equal(p.data.keyword, '')
    assert.equal(p.data.searchResults.length, 0)
    assert.equal(p.onKeyword(event('旧小区')), '')
    if (name === 'guide') {
      assert.equal(p.data.valuationReport, null)
      assert.equal(p.data.valuationExportable, false)
      assert.equal(p.data.selectedCommunity, null)
    } else {
      assert.equal(p.data.communityName, '')
      assert.equal(p.data.autoFilled, false)
    }
    app.setCity('深圳')
    await p.onShow()
    assert.equal(p.onKeyword(event(' NaN ')), '')
    assert.equal(p.onKeyword(event('undefined')), '')
    p.pickCommunity(tap({ index: 99 }))
    assert.equal(p.data.keyword, '')
  }
})

test('invalid and cross-city suggestions are hidden; missing address parts stay blank', () => {
  const item = { city: '珠海市', community: ' 格力海岸 ', district: 'null', base: { address: 'Undefined' } }
  const row = lookup.normalizeResult(item, '珠海')
  assert.equal(row.community, '格力海岸')
  assert.equal(row.displayAddress, '珠海')
  assert.equal(lookup.normalizeResult(item, '深圳'), null)
  assert.equal(lookup.normalizeResult({ ...item, community: 'undefined' }, '珠海'), null)
})

test('literal search, out-of-order replies, no hits and network errors have distinct behavior', async t => {
  const old = deferred()
  const queries = []
  const db = {
    RegExp: options => options,
    collection: () => ({ where(q) { queries.push(q); return this }, limit() { return this },
      get() { return queries.length === 1 ? old.promise : Promise.resolve({ data: [] }) } })
  }
  global.wx = { cloud: { database: () => db } }
  t.after(() => { delete global.wx })
  const p = { data: { city: '珠海', coverage: { status: 'open' }, keyword: '[海.' }, setData(patch) { Object.assign(this.data, patch) } }
  lookup.reset(p)
  const pending = lookup.search(p)
  assert.equal(queries[0].community.regexp, '\\[海\\.')
  lookup.reset(p)
  p.data.keyword = '其他'
  await lookup.search(p)
  old.resolve({ data: [{ community: '旧结果', city: '珠海' }] })
  await pending
  assert.equal(p.data.searchEmpty, true)
  assert.equal(p.data.searchResults.length, 0)
  assert.equal(p.data.searchError, false)
  delete global.wx.cloud
  await lookup.search(p)
  assert.equal(p.data.searchError, true)
  assert.equal(p.data.searchEmpty, false)
  global.wx.cloud = { database: () => db }
  await lookup.search(p)
  assert.equal(p.data.searchError, false)
  assert.equal(p.data.searchEmpty, true)
})

test('basic autofill never falls back to another city with the same name', async t => {
  const queries = []
  global.wx = { cloud: { database: () => ({
    collection: () => ({ where(q) { queries.push(q); return this }, limit() { return this }, get: async () => ({ data: [] }) })
  }) } }
  t.after(() => { delete global.wx })
  assert.equal(await getCommDoc('深圳市', '同名小区'), null)
  assert.equal(await getCommDoc('深圳市', 'null'), null)
  assert.deepEqual(queries, [{ city: '深圳', community: '同名小区' }])
})

test('housing list ignores late replies, blocks closed cities and searches beyond the first batch', async () => {
  const { app, wx, page, messages } = setup()
  const slow = deferred()
  const db = {
    command: { aggregate: { sum: () => 1 } },
    collection: () => ({ aggregate() { return this }, match(q) { this.city = q.city; return this },
      group() { return this }, sort() { return this }, skip(n) { this.start = n; return this },
      limit(n) { this.size = n; return this },
      async end() {
        if (this.city === '珠海') return slow.promise
        if (!this.start) return { list: Array.from({ length: this.size }, (_, i) => ({ _id: '小区' + i, count: 1 })) }
        return { list: [{ _id: null }, { _id: ' undefined ' }, { _id: '末尾小区', count: 1 }] }
      } })
  }
  wx.cloud = { database: () => db }
  const p = page('houses')
  const first = p.onShow()
  await new Promise(resolve => setImmediate(resolve))
  p.openCityPanel()
  p.onCitySearch(event('韶关市'))
  assert.equal(p.data.cityFiltered.length, 1)
  p.pickCity(tap({ city: '韶关' }))
  assert.equal(app.globalData.location.city, '珠海')
  assert.equal(messages.at(-1), cities.CLOSED_MESSAGE)
  assert.equal(p.data.showCityPanel, true)
  await p.pickCity(tap({ city: '佛山' }))
  slow.resolve({ list: [{ _id: '错误城市', count: 1 }] })
  await first
  assert.equal(p.data.matchCount, 2001)
  p.onKeyword(event('末尾'))
  assert.equal(p.data.communities[0]._id, '末尾小区')
  assert.equal(p.data.city, '佛山')
})
