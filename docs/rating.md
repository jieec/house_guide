# 首页五星评分

## 功能

首页“快捷工具”下方增加“给小程序的体验打个分”卡片：

- 点击 1-5 星即时评分
- 已评分后显示当前星级和评价文案
- 支持重新点击其他星级修改评分
- 评分保存到云端 `users/{OPENID}` 文档的 `rating` 字段
- 保存失败会回退到上一次成功评分，并提示重试

## 后端

评分复用已有的 `login` 云函数，新增 `rate` action：

```js
wx.cloud.callFunction({
  name: 'login',
  data: { action: 'rate', rating: 5 }
})
```

云函数校验评分必须是 1-5 的整数，并更新：

```text
users/{OPENID}
  rating: 1-5
  ratingUpdatedAt: ISO 时间
```

`me` 和 `bindPhone` 返回的用户对象也会带上 `rating`，首页进入时从缓存立即显示，并通过 `me` 做一次云端同步。

## 部署

这次修改了 `cloudfunctions/login`，需要重新上传部署：

```text
微信开发者工具 → cloudfunctions/login → 上传并部署：云端安装依赖
```

不需要新建集合，也不需要改数据库权限；`users` 继续使用“仅管理端可读写”。

## 验收

1. 登录后进入首页，能看到评分卡片和 5 个空心星
2. 点击第 4 颗星，变为 4 颗实心星，提示“感谢你的评分”
3. 退出首页再进入，仍显示已评 4 星
4. 点击第 2 颗星，评分更新为 2 星
5. 云数据库 `users/{OPENID}` 中出现 `rating` 和 `ratingUpdatedAt`
6. 注销账号后，`users/{OPENID}` 被删除，评分一并删除
