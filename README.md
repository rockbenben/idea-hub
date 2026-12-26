<div align="center">

<img src="web/public/logo.png" alt="365 Idea Hub" width="64">

# 365 开源计划 · Idea Hub

一个「提需求」和「晒成品」合在一起的站点：访客免登录提需求、点赞评论，交付后同一张卡片原地变为开源作品

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![365 开源计划 #028](https://img.shields.io/badge/365%20%E5%BC%80%E6%BA%90%E8%AE%A1%E5%88%92-%23028-1f6feb)](https://github.com/rockbenben/365opensource)

[▶ 在线体验](https://365.aishort.top) · [自托管指南](SELF-HOSTING.md) · [English](./README.en.md)

![365 Idea Hub 项目墙界面](docs/images/showcase-zh.webp)

</div>

## 这是什么

一个自托管的**需求收集板 + 作品展示墙**，两件事共用一条数据。

访客免登录提交「我想要一个 XX 工具」，其他人点赞、评论；站长在后台审核、排队、开发；交付时把成品名、简介、封面、源码和在线体验链接填回**同一条记录**——需求卡片就地变成作品卡片，原始需求继续保留，当初想解决什么一眼可查。

被拒绝的需求也不删，连同拒绝原因一起公开，让后来者知道什么样的需求不会被接。虽然为 [365 开源计划](https://github.com/rockbenben/365opensource) 而建，但没有绑死——任何「收集需求 → 开发交付 → 展示成品」的流程都能直接 fork 部署。

## 一条需求的一生

单表 `items`，一行记录走完全程，不存在「需求表」和「项目表」的同步问题：

| 状态 | 谁在动 | 发生了什么 |
| --- | --- | --- |
| `pending` | 访客提交 | 待审核，**仅后台可见**，公开列表里查不到 |
| `queued` | 站长接单 | 进入排队，后台手动授予编号 `#001`…（`number` 全表唯一） |
| `in_progress` | 站长开工 | 卡片状态切为「开发中」 |
| `delivered` | 站长交付 | 补齐成品名/简介/封面/GitHub/在线体验链接，原地变为作品卡片 |
| `rejected` | 站长任意阶段可转 | 公开展示拒绝原因，关闭点赞与评论；按约定不给编号，`number` 留空 |

访客免登录即可**点赞**（cookie 记身份，支持按「点赞最多」排序）和**评论**（昵称选填，限速且后台可隐藏或删除）。想优先开发可在提交时选择赞助，卡片会带「赞助」标记并在详情页展示赞助者署名。

## 页面

| 路径 | 内容 |
| --- | --- |
| `/` | 项目墙：统计条、按状态/分类筛选、关键词搜索、「点赞最多」排序，筛选条件写入 URL 可分享 |
| `/submit` | 免费提交或赞助（自动暂存草稿，URL 加上 `?mode=support` 可直接选中「赞助」） |
| `/item/:id` | 详情页：项目封面与链接、原始需求、拒绝原因（如已拒）、点赞与评论 |
| `/admin` | 管理台（`ADMIN_TOKEN` 登录）：全字段编辑、改状态、评论隐藏/删除、一键抓取封面 |

## 特性

- 🗂 **状态与分类视图** —— 卡片流集中展示项目编号、分类图标、状态标签、封面图与在线体验/源码入口；支持状态与分类筛选、搜索、按点赞排序及可分享的筛选链接
- 🌐 **中英双语** —— UI 全量双语（自动检测 + 手动切换，优先级 `?lang=` > `localStorage` > 浏览器语言）；成品名和简介中英分字段存储，英文界面优先取英文内容
- 👍 **免登录互动** —— 点赞用 cookie 认身份，评论无需注册且昵称选填，没有账号体系也没有第三方登录
- 🖼 **一键抓封面** —— 后台输入项目地址即可抓取 OG 图；绑定带自定义域名的 R2 桶后还能归档到自有存储，不依赖对方服务器
- 🔔 **企业微信通知** —— 新需求提交即推送（可选）；webhook 地址存 Worker Secret，不入库也不下发前端
- 🛡 **防滥用** —— 蜜罐字段、同 IP 限速（每小时 5 条需求 / 10 条评论，单条需求每访客最多 5 条评论）、链接仅允许 `http(s)`、编码校验；联系方式和 IP 哈希不进任何公开接口

## 自托管

只是想提需求或浏览已交付项目，直接打开 [365.aishort.top](https://365.aishort.top) 即可（免登录）。

需要部署自己的实例时，数据模型、API 概览、本地开发、R2 封面归档与 Cloudflare Workers 部署步骤见 **[SELF-HOSTING.md](SELF-HOSTING.md)**。不需要 Node 服务器或独立数据库实例，Cloudflare 免费额度足够跑起来。

## 技术栈

刻意做小：**没有前端框架**，vanilla TypeScript + 手写路由，全站约 3400 行 TS。

```
Cloudflare Workers  ← 运行时，同时托管 API 和前端静态资源
├── Hono            ← 路由（worker/routes 三个文件：public / engagement / admin）
├── D1 (SQLite)     ← 单表 items + votes + comments
└── R2 (可选)       ← 封面图归档
Vite + TS           ← 前端构建，产物由 Workers Assets 直接吐出
Vitest              ← 测试（@cloudflare/vitest-pool-workers，跑真 Worker 环境）
```

## 分类

| key | 中文 | English |
| --- | --- | --- |
| `web` | 网页工具 | Web |
| `extension` | 浏览器扩展 | Extension |
| `desktop` | 桌面应用 | Desktop |
| `mobile` | 移动端 | Mobile |
| `script_cli` | 脚本/命令行 | Script & CLI |
| `game` | 游戏 | Game |
| `other` | 其他 | Other |

## 关于 365 开源计划

[365 开源计划](https://github.com/rockbenben/365opensource) 的第 **#028** 个项目。我用 AI 把大家的需求做成免费开源的工具，目标是一年发布 300+ 个项目。

[提交你的需求 →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)

---
[@rockbenben](https://github.com/rockbenben) · 公众号「新效率」 · [MIT](./LICENSE)
