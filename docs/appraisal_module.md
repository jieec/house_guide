# 小程序资产评估模块（V5）

文件：`utils/appraisal.js`

这是纯 JS 模块，不依赖 `wx`、云数据库或页面 `this`，可以直接在小程序页面、云函数、Node 回测里共用。

## 1. 引入

```js
const appraisal = require('../../utils/appraisal.js')
```

## 2. 调用

```js
const result = appraisal.appraise({
  doc,                 // 小区文档
  sales,               // 二手房挂牌数组
  rents,               // 租房数组
  auctionDeals,        // 法拍/成交数组，可为空
  unit: {
    floor: 8,
    totalFloor: 19,
    area: 153.26
  },
  options: {
    mode: 'dual'       // dual：市场/法拍双轨；constrained：锚定参考价±5%
  }
})
```

如果要做“原 V4±5% 约束版”：

```js
const result = appraisal.appraise({
  doc, sales, rents, auctionDeals,
  unit: { floor: 8, totalFloor: 19, area: 153.26 },
  options: {
    mode: 'constrained',
    referenceUnitPrice: 24918.5,
    referenceTotalPrice: 24918.5 * 153.26
  }
})
```

## 3. 输入字段

`doc` 兼容现有云端小区文档：

- `price.price` / `doc.ajk_avg_price` / `beike.avg_price`：小区均价
- `price.listingPrice`：挂牌均价
- `deals.count` / `deals.avg_unit_price`：成交套数/成交均价
- `base.parking`：车位比，例如 `300(1:1.0)`、`2066(1:2.3)`
- `grade.score`：小区评分
- `categories.station/school/mall/park/hospital`：周边距离
- `reference.beian_price`：备案价上限

`unit`：

- `floor`：所在楼层
- `totalFloor`：总层数
- `area`：建筑面积
- `parkingRatio`：可选，单套车位比覆盖小区值

## 4. 输出结构

```js
{
  version: 'v5',
  mode: 'dual',
  propertyType: '住宅',
  area: 153.26,
  feature: {
    floorScore, parkingScore, locationScore,
    adjustment, adjustmentPct,
    floorText, locationText
  },
  samples: { listingCount, dealCount, listingP25, listingMedian, listingAvg, communityAvg, dealAvg, recentAvg, rentAvg },
  v4:       { base, unitPrice, totalPrice, formula },
  market:   { base, unitPrice, totalPrice, cappedByBeian },
  auction:  { base, unitPrice, totalPrice },
  constrained: {
    referenceUnitPrice, referenceTotalPrice,
    unitPrice, totalPrice, delta, within5
  },
  income:   { capRate, unitPrice, totalPrice, note },
  evaluation: { unitPrice, totalPrice, source },
  warnings: []
}
```

- `evaluation` 是主结果：`dual` 模式下等于市场价；`constrained` 模式下等于约束价。
- `income` 只作参考，不参与 `evaluation`。
- `warnings` 会提示无成交、样本少于3、楼层缺失、车位缺失、备案价封顶等。

## 5. 计算口径

### V4 法拍底价

- 成交≥3：成交均价 80% + 挂牌 P25×95% 20%
- 成交1–2：成交均价 50% + 挂牌 P25×95% 50%
- 无成交：挂牌 P25×95%
- 无挂牌：贝壳均价×85%

### V5 市场底价

住宅：

```
小区均价×70% + 挂牌中位×30%
```

商业/商铺：

```
挂牌中位（缺失时挂牌均价/小区均价）
```

### 特征修正

```
特征修正 = 5% × (
  楼层位置分 × 30% +
  车位比分 × 15% +
  地理位置分 × 55%
)
```

总修正上限 ±5%。

### 5% 约束

```
约束价 = 参考价 × (1 + 特征修正)
```

然后强制 `clamp(参考价×0.95, 参考价×1.05)`。

## 6. 恒隆御园校准

输入：153.26㎡、8/19层、车位1:1.0、位置评分8.3。

- 市场价：30,456 元/㎡（京东 30,457，误差约 0.00%）
- 法拍价：25,386 元/㎡（阿里 25,142，误差 +0.97%）
- 8/27层：30,321 / 25,274
- 不填楼层：30,568 / 25,480

## 7. 测试

本地测试：

```bash
node C:\Users\LENOVO\fang\test_appraisal_module.js
```

当前 `pages/guide/guide.js` 已接入本模块作为本地兜底；真实估价以云函数 `aiChat` 的 `baseline-v5` 为主。若小区缺少评分/车位/位置数据，前端保留 V4 兜底，避免无样本时强行套 V5。
