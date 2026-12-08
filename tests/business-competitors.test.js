const test = require('node:test')
const assert = require('node:assert/strict')
const competitors = require('../utils/business-competitors.js')

function makeDb() {
  const targetHouses = [
    { district: '琶洲' },
    { district: '琶洲' }
  ]
  const rows = [
    { _id: '高价小区', average: 65000, count: 10 },
    { _id: '同价住宅', average: 50000, count: 8 },
    { _id: '商办小区', average: 50000, count: 7 },
    { _id: '低价住宅', average: 48000, count: 6 },
    { _id: '目标小区', average: 50000, count: 99 }
  ]
  const comms = [
    { community: '同价住宅', base: { shipType: '商品房住宅' } },
    { community: '商办小区', base: { shipType: '商务公寓' } },
    { community: '低价住宅', base: { shipType: '商品房住宅' } }
  ]
  return {
    command: { aggregate: { avg: () => 0, sum: () => 0 }, in: value => value },
    collection(name) {
      if (name === 'communities') {
        return {
          where() {
            return {
              limit() {
                return { get: async () => ({ data: comms }) }
              }
            }
          }
        }
      }
      let mode = 'where'
      return {
        where() {
          mode = 'where'
          return {
            limit() {
              return { get: async () => ({ data: targetHouses }) }
            }
          }
        },
        aggregate() {
          mode = 'aggregate'
          const chain = {
            match: () => chain,
            group: () => chain,
            sort: () => chain,
            limit: () => chain,
            end: async () => ({ list: rows })
          }
          return chain
        }
      }
    }
  }
}

test('business competitors use the commercial area, same type and similar price', async () => {
  const result = await competitors.query(
    makeDb(), '广州', '目标小区',
    { community: '目标小区', price: { price: 50000 }, base: { shipType: '商品房住宅' } }
  )
  assert.deepEqual(result.map(item => item.name), ['同价住宅', '低价住宅'])
  assert.ok(result.every(item => item.meta.indexOf('琶洲') === 0))
})

test('business area falls back only to a non-administrative block field', async () => {
  const db = {
    collection() {
      return {
        where() {
          return {
            limit() {
              return { get: async () => ({ data: [] }) }
            }
          }
        }
      }
    }
  }
  const area = await competitors.resolveBusinessArea(db, '广州', '无房源小区', { district: '海珠区', block: '琶洲' })
  assert.equal(area, '琶洲')
})
