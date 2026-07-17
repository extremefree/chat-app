# 实时群聊 Web 应用

基于 Next.js 16 + WebSocket + SQLite 的全栈实时群聊系统，含完整的管理员功能、安全机制和文件传输能力。

## ✨ 功能特性

### 核心聊天
- 实时 WebSocket 群聊，所有消息广播给在线用户
- 消息持久化（SQLite），支持加载历史记录、游标分页
- 消息撤回（普通用户 20 分钟内自己发的；管理员可撤回任意）
- 在线人数、用户加入/离开通知

### 文件传输 🆕
- 在聊天中上传图片/文档/压缩包/音视频/代码文件
- 单文件最大 10MB，扩展名白名单
- 图片自动预览缩略图，其他文件显示下载卡片
- 文件存储在本地磁盘 `data/files/`，UUID 命名防路径遍历

### 管理员（Root）系统
- 三层密码登录（依次输入三个密码，全部正确才能进入）
- 用户管理：禁言、删除、强制下线
- 设备/用户名/IP 三级封禁
- 系统公告广播（实时推送所有在线用户）
- 数据统计面板（总量/今日/封禁状态）
- 操作审计日志（所有管理员动作留痕）

### 安全特性 🔒
- **硬件指纹**：Canvas + WebGL + 屏幕 + CPU + 内存 + 时区多维采集
- **速率限制**：登录失败 5 次/15 分钟锁定（IP + 用户名双维度）
- **IP 封禁**：黑名单机制，恶意 IP 直接拒绝
- **密码强度**：8 位 + 字母 + 数字
- **Session 加固**：7 天过期，记录 IP/UA/硬件指纹
- **WebSocket 强制认证**：cookie + page_token + 用户名一致性校验
- **内容安全**：消息长度限制 + 零宽字符清理

## 🛠 技术栈

| 类别 | 技术 |
|---|---|
| Framework | Next.js 16 (App Router) |
| Runtime | Node.js 20+ |
| UI | React 19 + shadcn/ui + Tailwind CSS 4 |
| 实时通信 | WebSocket (ws 库) |
| 数据库 | SQLite (better-sqlite3) |
| 密码哈希 | bcryptjs |

## 🚀 快速开始

### 环境要求
- Node.js 20+
- pnpm 9+

### 安装与运行

```bash
# 安装依赖
pnpm install

# 开发模式（热更新）
pnpm dev

# 生产构建 + 启动
pnpm next build
pnpm tsup src/server.ts --format cjs --platform node --target node20 --outDir dist --no-splitting --no-minify
NODE_ENV=production PORT=5000 node dist/server.js
```

打开 [http://localhost:5000](http://localhost:5000) 即可使用。

### 数据库

使用 SQLite，零配置。首次启动会自动创建数据库文件：

```
data/
├── chat.db          # SQLite 数据库（自动建表）
└── files/           # 上传的文件存储目录
```

可通过环境变量 `SQLITE_DB_PATH` 自定义数据库路径。

## 📁 项目结构

```
src/
├── app/
│   ├── api/                    # API Routes
│   │   ├── auth/               # 登录/注册/注销/三层密码
│   │   ├── chat/               # 消息收发/撤回/历史
│   │   │   ├── upload/         # 🆕 文件上传
│   │   │   └── files/[id]/     # 🆕 文件访问
│   │   └── admin/              # 管理员 API（10 个）
│   ├── auth/page.tsx           # 登录/注册页
│   └── chat/page.tsx           # 聊天主页（含管理面板）
├── ws-handlers/chat.ts         # WebSocket 处理器
├── lib/
│   ├── auth.ts                 # 认证/Session
│   ├── security.ts             # 速率限制/密码强度/IP 封禁
│   ├── audit.ts                # 审计日志
│   ├── file-storage.ts         # 🆕 文件存储工具
│   ├── device.ts               # 硬件指纹采集
│   └── chat-broadcast.ts       # 跨模块广播桥接
├── storage/database/
│   └── sqlite-client.ts        # SQLite 客户端 + 自动建表
└── server.ts                   # HTTP + WebSocket 自定义服务器
```

## 📜 主要 API

### 用户
- `POST /api/auth/register` — 注册（含 efei 三层管理员密码）
- `POST /api/auth/login` — 登录（root 三层密码）
- `POST /api/auth/logout` — 登出
- `GET /api/auth/me` — 当前用户

### 聊天
- `POST /api/chat` — 发送消息
- `POST /api/chat/upload` — 🆕 上传文件（multipart/form-data）
- `GET /api/chat/files/[id]` — 🆕 下载/查看文件
- `GET /api/chat/messages` — 获取历史消息（支持 cursor 分页）
- `POST /api/chat/recall` — 撤回消息
- `DELETE /api/chat/messages` — 清空全部消息（管理员）

### 管理员
- `GET /api/admin/users` — 用户列表
- `DELETE /api/admin/users` — 删除用户
- `POST /api/admin/mute-user` — 禁言用户
- `POST /api/admin/ban-device` — 封禁设备
- `POST /api/admin/ban-username` — 封禁用户名
- `POST /api/admin/ban-ip` — 封禁 IP
- `POST /api/admin/kick-user` — 强制下线
- `POST /api/admin/announce` — 广播公告
- `GET /api/admin/online` — 在线用户详情
- `GET /api/admin/stats` — 数据统计
- `GET /api/admin/audit-logs` — 审计日志

## 🔧 配置

所有配置通过环境变量（可选）：

| 变量 | 说明 | 默认 |
|---|---|---|
| `PORT` | 运行端口 | `5000` |
| `HOSTNAME` | 主机名 | `localhost` |
| `NODE_ENV` | 环境（`production` 启用 secure cookie） | `development` |
| `SQLITE_DB_PATH` | SQLite 文件路径 | `data/chat.db` |

## 📄 License

MIT
