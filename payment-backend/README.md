# 支付订阅后端

微信个人码收款的半手工订阅系统。

## 架构

```
用户扫码付款 → 填写表单提交 → 后端记录 → Admin 审核 → 订阅开通
```

## 快速启动

```bash
cd payment-backend
npm install
npm start
# 监听 http://0.0.0.0:3001
```

## 数据库

使用已有的 PostgreSQL（172.23.0.1:6543），表结构自动创建：
- `subscriptions` - 订阅记录
- `payment_notifications` - 付款通知

## API

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/submit-payment` | POST | 用户提交付款信息 |
| `/api/check/:user_id` | GET | 查询订阅状态 |
| `/api/admin/pending` | GET | 待审核列表 |
| `/api/admin/approve/:id` | POST | 批准开通 |
| `/api/admin/reject/:id` | POST | 拒绝 |
| `/api/admin/subscriptions` | GET | 所有订阅 |
| `/api/admin/expire-check` | GET | 自动过期检查 |

## Admin 后台

打开 `admin.html`（需先启动后端）：

```
http://localhost:3001/admin.html
# 或配合 tunnel 后：
# https://xxx.trycloudflare.com/admin.html
```

## 暴露到公网（Cloudflare Tunnel）

### 方案1：Cloudflare Tunnel（推荐）

在**宿主机**（非 Docker 内）执行：

```bash
# 安装（Windows winget）
winget install Cloudflare.cloudflared

# 启动 tunnel（暴露本地 3001 端口）
cloudflared tunnel --url http://localhost:3001
```

输出示例：
```
Your quick Tunnel is now live!
tunnel: 1a2b3c4d-5e6f-7g8h-9i0j.s.trycloudflare.com -> http://localhost:3001
```

将 `*.trycloudflare.com` 域名填入支付回调配置。

### 方案2：ngrok

```bash
ngrok http 3001
```

### 方案3：阿里云函数计算（无服务器）

如需长期稳定，推荐：
1. 将 `payment-backend` 部署为阿里云函数计算
2. 使用 API Gateway 绑定自定义域名

## 套餐配置

| 套餐 | plan_type | 价格 |
|------|-----------|------|
| 日卡 | daily | ¥9.9 |
| 单次 | per_use | ¥99 |
| 月卡 | monthly | ¥29 |
| 年卡 | yearly | ¥199 |

## 升级路径

- v0.1（当前）：人工审核
- v1.0：接入微信商户号（需资质）
- v1.5：VPS + 域名 + 全自动
