# 手机号授权登录接入说明（企业主体）

## 1. 前置条件

- 小程序主体为非个人主体（企业、个体工商户、组织等）
- 已完成微信认证
- 小程序后台已配置《用户隐私保护指引》，并声明收集手机号
- 手机号快速验证组件有可用额度（普通企业通常按次收费，具体以公众平台「付费管理」为准）
- 云开发环境：`cloud1-d5goolz85db8bfa79`

## 2. 后台配置

1. 登录 `mp.weixin.qq.com`
2. 进入 `设置 → 基本设置`，确认微信认证主体类型
3. 进入 `设置 → 服务内容声明 → 用户隐私保护指引`
   - 声明收集“手机号”
   - 用途填写：登录、账号识别、保存评估记录
4. 进入 `付费管理 → 手机号快速验证组件`，确认额度/充值
5. 云开发控制台创建集合 `users`
   - 权限建议：仅管理端可读写
   - 客户端不直接读写 `users`

## 3. 代码结构

| 文件 | 作用 |
|---|---|
| `utils/auth.js` | 登录态缓存、手机号绑定、注销 |
| `cloudfunctions/login/index.js` | 用 `code` 换取手机号、写 users |
| `pages/mine/mine.js` | 手机号授权、隐私授权、退出/注销 |
| `pages/mine/mine.wxml` | 登录卡片 |
| `pages/mine/mine.wxss` | 登录卡片样式 |
| `app.js` | 启动时恢复本地登录态 |
| `app.json` | 开启 `__usePrivacyCheck__` |

## 4. 登录流程

```text
用户点击“手机号快捷登录”
→ 微信返回 e.detail.code
→ 小程序调用 cloudfunctions/login
→ 云函数 getWXContext().OPENID 识别微信用户
→ cloud.openapi.phonenumber.getPhoneNumber({ code })
→ 保存 phone/phoneMasked 到 users/{openid}
→ 返回脱敏手机号
→ 小程序缓存登录态
```

不使用前端传来的手机号，也不使用 `encryptedData` 旧接口。

## 5. 用户数据

`users` 文档：

```json
{
  "_id": "微信 OPENID",
  "phone": "13800138000",
  "phoneMasked": "138****8000",
  "countryCode": "86",
  "createdAt": "2026-12-02T...",
  "updatedAt": "2026-12-02T...",
  "lastLoginAt": "2026-12-02T..."
}
```

说明：

- 客户端只拿到 `phoneMasked` 和 `id`，不拿完整手机号
- `users` 集合不要开放给客户端直接读取
- 手机号用于登录/账号识别，不用于默认营销
- 注销账号会删除对应 `users` 文档

## 6. 部署

需要部署新的云函数：

```text
cloudfunctions/login
```

并在开发者工具中上传小程序代码。当前代码已加入，但尚未部署。

## 7. 自测清单

- 企业认证主体、后台额度正常
- 首次点击手机号授权，能登录
- 拒绝授权，仍可浏览
- 再次进入“我的”，本地登录态恢复
- 退出登录后，手机号入口恢复
- 注销账号后，云端 `users` 文档被删除
- 隐私保护指引未配置时，页面提示“需要同意隐私保护指引”
- 真机测试，不使用模拟器代替
- 手机号只在登录/账号识别场景使用

## 8. 常见失败

| 错误 | 原因 |
|---|---|
| `PHONE_PERMISSION_DENIED` | 主体/认证/组件权限不满足 |
| `PHONE_EXCHANGE_FAILED` | code 过期、重复使用或 OpenAPI 调用失败 |
| `USERS_COLLECTION_MISSING` | 云数据库没有创建 `users` 集合 |
| `PRIVACY_NOT_AUTHORIZED` | 未同意隐私保护指引 |
| 按钮点击无反应 | 非企业主体、未认证或组件无额度 |
