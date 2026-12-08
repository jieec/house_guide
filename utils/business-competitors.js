function num(v) {
  if (v && typeof v === 'object') {
    for (const key of ['$numberDouble', '$numberInt', '$numberLong']) {
      if (v[key] !== undefined) return num(v[key])
    }
  }
  const m = String(v === undefined || v === null ? '' : v).replace(/,/g, '').match(/[\d.]+/)
  return m ? Number(m[0]) : 0
}

function first() {
  for (let i = 0; i < arguments.length; i++) {
    const value = arguments[i]
    if (value !== undefined && value !== null && value !== '') return value
  }
  return ''
}

function propertyTypeKey(value) {
  const text = String(value || '').trim()
  if (!text) return ''
  if (/商办|商住|办公|公寓|写字楼|酒店/.test(text)) return 'commercial'
  if (/住宅|别墅|洋房|安置房|房改房/.test(text)) return 'residential'
  return text
}

async function resolveBusinessArea(db, city, community, doc) {
  // houses.district is the commercial/business area (e.g. 琶洲、珠江新城东),
  // not the administrative district.
  try {
    const res = await db.collection('houses')
      .where({ city, community, category: '二手房' })
      .limit(30)
      .get()
    const counts = {}
    for (const it of (res.data || [])) {
      const area = String(it.district || '').trim()
      if (area) counts[area] = (counts[area] || 0) + 1
    }
    const ranked = Object.keys(counts).sort((a, b) => counts[b] - counts[a])
    if (ranked.length) return ranked[0]
  } catch (_) {}
  return String(first(doc && doc.block, doc && doc.bizcircle, doc && doc.businessArea, '') || '').trim()
}

async function query(db, city, community, doc) {
  const businessArea = await resolveBusinessArea(db, city, community, doc)
  if (!businessArea) return []
  const targetPrice = num(first(doc && doc.price && doc.price.price, doc && doc.beike && doc.beike.avg_price))
  const targetType = propertyTypeKey(first(doc && doc.base && doc.base.shipType, doc && doc.propertyType))
  const $ = db.command.aggregate
  let rows = []
  try {
    const res = await db.collection('houses').aggregate()
      .match({ city, district: businessArea, category: '二手房' })
      .group({ _id: '$community', average: $.avg('$unit_price'), count: $.sum(1) })
      .sort({ count: -1 }).limit(40).end()
    rows = (res.list || []).filter(row => row._id && row._id !== community)
  } catch (_) {
    return []
  }
  if (!rows.length) return []

  const commByName = {}
  const names = rows.map(row => row._id)
  // WeChat cloud DB 的 in 查询值数量有限，按 10 个一批查询，避免静默失败。
  for (let i = 0; i < names.length; i += 10) {
    try {
      const res = await db.collection('communities')
        .where({ city, community: db.command.in(names.slice(i, i + 10)) })
        .limit(20).get()
      for (const c of (res.data || [])) commByName[c.community] = c
    } catch (_) {}
  }

  const candidates = []
  for (const row of rows) {
    const avg = num(row.average)
    if (!(avg > 0)) continue
    const c = commByName[row._id] || {}
    const type = propertyTypeKey(first(c.base && c.base.shipType, c.propertyType))
    if (targetType && type && targetType !== type) continue
    if (targetPrice > 0 && Math.abs(avg - targetPrice) / targetPrice > 0.25) continue
    candidates.push({ row, avg, count: Number(row.count) || 0 })
  }

  candidates.sort((a, b) => {
    const ga = targetPrice > 0 ? Math.abs(a.avg - targetPrice) / targetPrice : 0
    const gb = targetPrice > 0 ? Math.abs(b.avg - targetPrice) / targetPrice : 0
    return ga - gb || b.count - a.count || a.row._id.localeCompare(b.row._id)
  })

  return candidates.slice(0, 8).map(item => ({
    name: item.row._id,
    value: String(Math.round(item.avg)) + '元/㎡',
    meta: businessArea + ' · ' + item.count + '套挂牌样本'
  }))
}

module.exports = { query, resolveBusinessArea, propertyTypeKey }
