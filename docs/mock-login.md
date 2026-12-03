# 模拟登录（开发/体验版）

手机号授权登录暂时不可用时，可以在登录页使用“模拟登录”进入业务页面。

## 行为

- 登录页底部显示“开发测试 / 模拟登录”
- 点击后生成本地模拟用户：
  ```text
  id: mock-时间戳-随机串
  phoneMasked: 139****0000
  phoneBound: true
  mock: true
  ```
- 不调用 `getPhoneNumber`，不写云端 `users` 集合
- 首页评分仍可使用，评分只保存在本机模拟用户上
- “退出登录”“注销账号”都会清除本地模拟登录状态
- 只在开发版/体验版显示；正式版（release）自动隐藏
- 如果设备上残留了模拟登录状态，正式版启动时会自动清除并回到登录页

## 代码位置

| 文件 | 作用 |
|---|---|
| `utils/auth.js` | `mockLogin`、`mockLoginAllowed`、模拟评分/注销 |
| `pages/register/register.js` | 模拟登录按钮逻辑 |
| `pages/register/register.wxml` | “开发测试”区域 |
| `pages/register/register.wxss` | 模拟登录按钮样式 |
| `app.js` | 登录态读取和正式版模拟态清理 |

## 后续切回真登录

手机号授权恢复后，直接使用原来的“手机号快捷登录”即可；模拟登录不会写入云端，也不需要清理数据库。

正式版不会显示模拟登录按钮。若要彻底移除该功能，删除登录页的 `register-mock` 区域和 `auth.mockLogin` 相关代码即可。
