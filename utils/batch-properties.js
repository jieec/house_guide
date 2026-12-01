const TYPES = [
  { key: '', label: '全部' },
  { key: 'hotel', label: '酒店' },
  { key: 'apartment', label: '公寓' },
  { key: 'factory', label: '厂房' }
]

const CITIES = ['珠海', '深圳']
const NO_DATA = '暂无数据'

const SPECIALTY_FIELDS = {
  hotel: [
    { key: 'roomCount', label: '客房数', unit: '间' },
    { key: 'brand', label: '品牌' },
    { key: 'openingYear', label: '开业年份', unit: '年' },
    { key: 'operationMode', label: '经营方式' },
    { key: 'averageRoomRate', label: '平均房晚价', unit: '元/间夜' }
  ],
  apartment: [
    { key: 'unitCount', label: '套数', unit: '套' },
    { key: 'layout', label: '主要户型' },
    { key: 'unitAreaRange', label: '单套面积区间', unit: '㎡' },
    { key: 'occupancyRate', label: '出租率', unit: '%' }
  ],
  factory: [
    { key: 'clearHeight', label: '净高', unit: '米' },
    { key: 'usage', label: '用途' },
    { key: 'landArea', label: '占地面积', unit: '㎡' },
    { key: 'structure', label: '建筑结构' },
    { key: 'floors', label: '楼层数', unit: '层' },
    { key: 'floorLoad', label: '楼面承重', unit: '吨/㎡' },
    { key: 'powerCapacity', label: '供电容量', unit: 'kVA' }
  ]
}

// 名称、地址、参数和报价均为虚构样例。
const PROPERTIES = [
  {
    id: 'demo-hotel-zhuhai',
    name: '栖湾示例酒店',
    type: 'hotel',
    city: '珠海',
    district: '香洲区',
    address: '示例湾路 01 号',
    buildingArea: 12480,
    builtYear: 2018,
    status: '营业中',
    quote: { kind: 'sale', amountYuan: 86000000 },
    details: {
      roomCount: 128,
      brand: '栖湾（虚构品牌）',
      openingYear: 2019,
      operationMode: '业主自营',
      averageRoomRate: 460
    },
    updatedAt: '2026-11-26'
  },
  {
    id: 'demo-apartment-zhuhai',
    name: '云栈示例公寓',
    type: 'apartment',
    city: '珠海',
    district: '金湾区',
    address: '示例云路 02 号',
    buildingArea: 8560,
    builtYear: 2021,
    status: '部分出租',
    quote: { kind: 'monthly', amountYuan: 156000 },
    details: { unitCount: 168, layout: '开间、一房一厅', unitAreaRange: '28–52', occupancyRate: 86 },
    updatedAt: '2026-11-25'
  },
  {
    id: 'demo-factory-zhuhai',
    name: '松屿示例厂房',
    type: 'factory',
    city: '珠海',
    district: '斗门区',
    address: '示例松路 03 号',
    buildingArea: 18600,
    builtYear: 2016,
    status: '可出租',
    quote: { kind: 'monthlyArea', amountYuan: 24 },
    details: {
      clearHeight: 8.5,
      usage: '轻工生产',
      landArea: 13200,
      structure: '钢结构',
      floors: 2,
      floorLoad: 1.5,
      powerCapacity: 1250
    },
    updatedAt: '2026-11-24'
  },
  {
    id: 'demo-hotel-shenzhen',
    name: '鹭庭示例酒店',
    type: 'hotel',
    city: '深圳',
    district: '龙岗区',
    address: '示例鹭路 04 号',
    buildingArea: 9900,
    builtYear: 2015,
    status: '暂停营业',
    details: { roomCount: 96, openingYear: 2017, operationMode: '委托管理' },
    updatedAt: '2026-11-23'
  },
  {
    id: 'demo-apartment-shenzhen',
    name: '青榆示例公寓',
    type: 'apartment',
    city: '深圳',
    district: '龙华区',
    address: '示例榆路 05 号',
    buildingArea: 8320,
    builtYear: 2023,
    status: '待出租',
    quote: { kind: 'sale', amountYuan: 54000000 },
    details: { unitCount: 112, layout: '一房一厅、两房一厅', unitAreaRange: '38–68', occupancyRate: 0 },
    updatedAt: '2026-11-22'
  },
  {
    id: 'demo-factory-shenzhen',
    name: '峰汀示例厂房',
    type: 'factory',
    city: '深圳',
    district: '宝安区',
    address: '示例峰路 06 号',
    buildingArea: 15400,
    status: '部分出租',
    quote: { kind: 'monthlyArea', amountYuan: 37.5 },
    details: { clearHeight: 6, usage: '装备组装', landArea: 9200, structure: '钢筋混凝土', floors: 3 },
    updatedAt: '2026-11-21'
  }
]

function formatValue(value, unit) {
  if (value == null || value === '') return NO_DATA
  const display = typeof value === 'number' && unit !== '年' ? value.toLocaleString('zh-CN') : String(value)
  if (!unit) return display
  return unit === '%' ? display + unit : display + ' ' + unit
}

function formatQuote(quote) {
  if (!quote || !Number.isFinite(quote.amountYuan)) return '报价暂无数据'
  const { kind, amountYuan } = quote
  if (kind === 'sale') return '挂牌总价 ' + formatValue(amountYuan / 10000, '万元')
  if (kind === 'monthly') return '整租月租 ' + formatValue(amountYuan, '元/月')
  if (kind === 'monthlyArea') return '面积租金 ' + formatValue(amountYuan, '元/㎡/月')
  return '报价暂无数据'
}

function toCard(property) {
  const { id, name, type, city, district, address, buildingArea, status, quote, details } = property
  const typeLabel = TYPES.find(item => item.key === type).label
  const feature = SPECIALTY_FIELDS[type][0]
  return {
    id,
    name,
    type,
    typeLabel,
    city,
    district,
    address,
    areaDisplay: formatValue(buildingArea, '㎡'),
    featureLabel: feature.label,
    featureDisplay: formatValue(details[feature.key], feature.unit),
    statusLabel: type === 'hotel' ? '经营状态' : '出租状态',
    status: formatValue(status),
    usage: formatValue(details.usage),
    quoteDisplay: formatQuote(quote)
  }
}

function listProperties({ city = '', type = '', keyword = '' } = {}) {
  const cityName = city.trim().replace(/市$/, '')
  const search = keyword.trim().toLowerCase()
  return PROPERTIES.filter(property => {
    const matchesCity = !cityName || property.city === cityName
    const matchesType = !type || property.type === type
    const matchesName = !search || property.name.toLowerCase().includes(search)
    return matchesCity && matchesType && matchesName
  }).map(toCard)
}

function getProperty(id) {
  const property = PROPERTIES.find(item => item.id === id)
  if (!property) return null
  const card = toCard(property)
  return {
    ...card,
    groups: [
      {
        title: '物业概况',
        rows: [
          { label: '详细地址', value: [card.city, card.district, card.address].join(' · ') },
          { label: '建筑面积', value: card.areaDisplay },
          { label: '建成年份', value: formatValue(property.builtYear, '年') }
        ]
      },
      {
        title: card.typeLabel + '专项信息',
        rows: [
          { label: card.statusLabel, value: card.status },
          ...SPECIALTY_FIELDS[property.type].map(field => ({
            label: field.label,
            value: formatValue(property.details[field.key], field.unit)
          }))
        ]
      },
      {
        title: '数据来源',
        rows: [
          { label: '数据来源', value: '本地演示（虚构样例）' },
          { label: '更新时间', value: formatValue(property.updatedAt) }
        ]
      }
    ]
  }
}

module.exports = { TYPES, CITIES, listProperties, getProperty }
