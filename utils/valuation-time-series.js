// The saved observations and the market's quarterly aggregates have different
// scopes. Aggregate each set independently, using actual calendar positions.
function dayStamp(value) {
  if (typeof value !== 'string') return null
  // Keep the recorded calendar day when an archive includes an ISO time.
  // A partial date or arbitrary text never supplies an invented day-of-month.
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?)?$/.exec(value.trim())
  if (!match) return null
  const day = match[1] + '-' + match[2].padStart(2, '0') + '-' + match[3].padStart(2, '0')
  const instant = new Date(day + 'T00:00:00Z')
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === day
    ? instant.getTime() / 86400000 : null
}
function medianOfSorted(values) {
  const mid = Math.floor(values.length / 2)
  return values.length % 2 ? values[mid] : values[mid - 1] + (values[mid] - values[mid - 1]) / 2
}
function groupDailyPrices(records, asOf) {
  const buckets = new Map()
  const end = dayStamp(asOf)
  let unplaced = 0
  for (const record of records) {
    const x = dayStamp(record.date)
    if (x === null || end !== null && x > end) {
      unplaced++
      continue
    }
    if (!buckets.has(x)) buckets.set(x, [])
    buckets.get(x).push(record.unitPrice)
  }
  const points = [...buckets.entries()].sort(([a], [b]) => a - b).map(([x, prices]) => ({
    x, label: new Date(x * 86400000).toISOString().slice(0, 10),
    value: medianOfSorted(prices.sort((a, b) => a - b)), count: prices.length
  }))
  return { points, unplaced, count: records.length, hasCutoff: end !== null }
}
function dailySeries({ points, unplaced, count }, series, sourceGroup, tier) {
  if (points.length < 2) return null
  const used = unplaced ? '共收录 ' + count + ' 条，另 ' + unplaced + ' 条日期超出范围或不完整，详见明细' : ''
  return { kind: 'timeSeries', period: 'day', sourceGroup, title: series.title + '走势',
    unit: series.unit, tone: series.tone, points, subtitle: ['每个点为当日收录样本的中位数', tier, used].filter(Boolean).join(' · ') }
}

function quarterlySaleSeries(trend, cleanScope, asOf) {
  if (!Array.isArray(trend?.quarters)) return null
  const periods = new Map(), conflicts = new Set()
  const quarterOf = value => {
    const stamp = dayStamp(value)
    if (stamp === null) return null
    const date = new Date(stamp * 86400000)
    return date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3)
  }
  const start = quarterOf(trend.startDate)
  const end = Math.min(quarterOf(asOf) ?? Infinity, quarterOf(trend.endDate) ?? Infinity)
  for (const item of trend.quarters) {
    const period = /^(\d{4})-Q([1-4])$/.exec(item?.period)
    if (!period || !Number.isSafeInteger(item.count) || item.count <= 0 ||
        !Number.isFinite(item.medianUnitPrice) || item.medianUnitPrice <= 0) continue
    const x = Number(period[1]) * 4 + Number(period[2]) - 1
    if (start !== null && x < start || x > end) continue
    const previous = periods.get(x)
    if (previous && (previous.count !== item.count || previous.value !== item.medianUnitPrice)) conflicts.add(x)
    periods.set(x, { x, label: item.period, value: item.medianUnitPrice, count: item.count })
  }
  for (const x of conflicts) periods.delete(x)
  const points = [...periods.values()].sort((a, b) => a.x - b.x)
  if (points.length < 2) return null
  const total = points.reduce((n, p) => n + p.count, 0)
  return { kind: 'timeSeries', period: 'quarter', sourceGroup: '普通成交走势',
    title: '本小区各季度已收录成交中位单价', unit: '元/㎡', tone: 'sale', points,
    subtitle: [cleanScope, '季度成交统计 · ' + points.length + ' 个季度，共 ' + total + ' 笔普通成交'].filter(Boolean).join(' · ') }
}
module.exports = { groupDailyPrices, dailySeries, quarterlySaleSeries, medianOfSorted }
