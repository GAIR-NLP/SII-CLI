### DAIR WebSocket 使用指南（CLI 侧）

#### 前提
- 已有 DAIR 账号，并能通过 `/backend/auth/login` 获取 `access_token`。
- 环境变量：
  - `SII_DAIR_USERNAME`、`SII_DAIR_PASSWORD`（必需）
  - `SII_DAIR_BASE_URL`（可选，默认 `https://hk.opensii.ai/backend`）

#### ID 的来源
- session_id：由 DAIR 后端在创建会话时生成，可通过以下途径获得：
  - 调用 `POST /backend/conversation/research/start` 的响应体
  - 或 `GET /backend/conversation/api/chats/my` 列表中选择
- client_id：由客户端自行指定；需全局唯一即可。CLI 默认：`cli-<随机>`，也可通过 `--connect-client-id` 指定。

#### 快速开始
```bash
export SII_DAIR_USERNAME=you@example.com
export SII_DAIR_PASSWORD=your_password
export SII_DAIR_BASE_URL=https://your.domain/backend

# 创建会话，拿到 session_id（也可在网页端创建后复制）
BASE="https://your.domain/backend"
TOKEN=$(curl -s -X POST "$BASE/auth/login" -H 'Content-Type: application/x-www-form-urlencoded' -d "username=$SII_DAIR_USERNAME&password=$SII_DAIR_PASSWORD" | jq -r .access_token)
SID=$(curl -s -X POST "$BASE/conversation/research/start" -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"question":"hello","language":"zh"}' | jq -r .session_id)

# 连接该会话
sii --connect-session-id "$SID" --connect-client-id cli-$(date +%s)
```

#### 消息行为
- 连接建立后，CLI 会向 DAIR 发送订阅消息 `{ payload: { type: 'subscribe' } }`，从而开始接收该 `session_id` 的历史/实时消息广播（历史的显示取决于后端策略）。
- 目前版本默认仅接收并打印 canonical 消息；若需从 CLI 向会话发送指令，可扩展 `payload` 格式并在后端 AgentManager 路由到对应 agent。

#### 常见问题
- 连接失败：确认 `SII_DAIR_USERNAME/PASSWORD` 正确、`SII_DAIR_BASE_URL` 指向 `/backend` 前缀；Nginx 已配置 WS 反代。
- 看不到消息：确认该 `session_id` 确有新消息；或使用网页端发送一条消息触发。
- 多个 CLI 订阅同一会话：允许。后端会广播到所有活跃连接。


