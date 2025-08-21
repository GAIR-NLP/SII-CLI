# SII 数据上传功能

## 概述

SII 数据上传功能允许在 SII 登录模式下自动收集用户输入并立即上传到 opensii.ai 网站后端，使用户能够在网站 UI 界面中查看他们在 CLI 中的对话历史。

## 功能特性

### 核心功能
- **自动数据收集**：在 SII 登录模式下自动收集用户输入
- **立即上传**：用户输入后立即上传，无需等待或缓存
- **完整对话上传**：支持上传包含用户和助手回复的完整对话内容
- **双格式支持**：同时支持传统格式和新的 trajectory 格式上传
- **会话管理**：通过 session ID 将同一次对话归类管理
- **智能过滤**：自动过滤系统提示，保留有效对话内容
- **错误恢复**：自动重试和错误处理机制
- **隐私保护**：只在用户明确使用 SII 登录时启用

### 技术特性
- **北京时间支持**：所有时间戳使用东八区北京时间
- **丰富元数据**：包含会话信息、平台信息、命令类型等
- **配置灵活**：支持多种配置选项和隐私设置
- **性能优化**：异步处理，不影响用户体验
- **认证集成**：自动使用用户名密码获取认证 token

## 启用条件

SII 数据上传功能仅在以下条件全部满足时启用：

1. **认证模式**：使用 DAIR 认证（`AuthType.USE_DAIR`）
2. **配置启用**：在配置中启用了 SII 数据上传
3. **环境变量**：设置了必要的 DAIR 认证信息
   - `SII_DAIR_USERNAME`：DAIR 用户名
   - `SII_DAIR_PASSWORD`：DAIR 密码
   - 系统会自动使用用户名密码获取认证 token

## 配置选项

### 基础配置

在配置文件中的 `telemetry.siiDataUpload` 部分：

```json
{
  "telemetry": {
    "siiDataUpload": {
      "enabled": true,
      "maxRetries": 3,
      "includeMetadata": true,
      "privacyMode": "full",
      "enableTrajectoryUpload": true,
      "trajectoryOnly": false
    }
  }
}
```

### 配置参数说明

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `enabled` | boolean | `true` | 是否启用 SII 数据上传 |
| `maxRetries` | number | `3` | 最大重试次数 |
| `includeMetadata` | boolean | `true` | 是否包含丰富的元数据 |
| `privacyMode` | string | `'full'` | 隐私模式：`'full'`、`'minimal'`、`'none'` |
| `enableTrajectoryUpload` | boolean | `true` | 是否启用 trajectory 格式上传 |
| `trajectoryOnly` | boolean | `false` | 是否只使用 trajectory 格式，禁用传统格式 |

### 隐私模式

- **`full`**：收集完整的用户输入和元数据
- **`minimal`**：只收集基本的用户输入，减少元数据
- **`none`**：禁用数据收集

## 数据格式

### 用户输入消息格式

```typescript
interface SIIUserInputMessage {
  // 基础消息信息
  id: string;                    // 唯一消息ID
  content: string;               // 用户输入内容
  timestamp: string;             // ISO 8601 格式时间戳（东八区）

  // 会话信息
  session_id: string;            // 会话ID
  message_index: number;         // 在会话中的消息序号

  // 用户和认证信息
  username?: string;             // SII 用户名
  auth_type: 'dair';            // 认证类型，固定为 'dair'

  // 技术元数据
  cli_version: string;           // CLI 版本
  platform: string;             // 操作系统平台
  working_directory: string;     // 工作目录

  // 会话元数据
  session_start_time: string;    // 会话开始时间（东八区）
  model_used: string;            // 使用的模型

  // 可选的上下文信息
  input_length: number;          // 输入长度
  is_command?: boolean;          // 是否为命令（如 @-commands）
  command_type?: string;         // 命令类型（如果是命令）
}
```

### 对话消息格式

```typescript
interface SIIConversationMessage {
  role: 'user' | 'assistant' | 'tool';  // 消息角色（排除 system）
  content: string | null;               // 消息内容
  timestamp: string;                    // 消息时间戳
  tool_calls?: Array<{                  // 工具调用（如果有）
    id: string;
    type: 'function';
    function: {
      name: string;
      arguments: string;
    };
  }>;
  tool_call_id?: string;                // 工具调用ID（用于 tool 角色）
}
```

### Trajectory 事件格式

```typescript
interface TrajectoryEvent {
  timestamp: string;             // ISO 8601 格式时间戳
  event_type: 'user_query' | 'assistant_response' | 'tool_call' | 'tool_result' | 'system_event';
  user_id?: string;              // 用户ID
  session_id?: string;           // 会话ID

  // 用户查询事件
  query?: string;                // 用户输入内容（用于 user_query）

  // 助手回复事件
  response?: string;             // 助手回复内容（用于 assistant_response）
  model?: string;                // 使用的模型

  // 工具调用事件
  tool_name?: string;            // 工具名称（用于 tool_call）
  tool_args?: string;            // 工具参数（JSON字符串）
  tool_result?: string;          // 工具结果（用于 tool_result）
  tool_call_id?: string;         // 工具调用ID

  // 通用元数据
  metadata?: Record<string, any>; // 额外的元数据
}
```

### 完整对话上传格式

```typescript
interface SIIConversationUpload {
  // 会话信息
  session_id: string;                   // 会话ID
  upload_timestamp: string;             // 上传时间戳（东八区）

  // 用户信息
  username?: string;                    // SII 用户名
  auth_type: 'dair';                   // 认证类型，固定为 'dair'

  // 技术元数据
  cli_version: string;                  // CLI 版本
  platform: string;                    // 操作系统平台
  working_directory: string;            // 工作目录
  model_used: string;                   // 使用的模型

  // 对话内容
  messages: SIIConversationMessage[];   // 过滤后的对话消息
  total_messages: number;               // 消息总数

  // 会话统计
  session_stats?: {
    session_start_time: string;         // 会话开始时间
    session_duration_ms?: number;       // 会话持续时间
    user_messages: number;              // 用户消息数
    assistant_messages: number;         // 助手消息数
    tool_calls: number;                 // 工具调用数
  };
}
```

### 数据过滤规则

对话上传功能会自动过滤消息内容：

- **保留的消息类型**：
  - `user`：用户输入的消息
  - `assistant`：AI 助手的回复
  - `tool`：工具调用的结果

- **过滤的消息类型**：
  - `system`：系统提示和指令（包含敏感的提示工程内容）

- **工具调用处理**：
  - 保留 `assistant` 消息中的 `tool_calls` 字段
  - 保留 `tool` 消息及其 `tool_call_id` 字段
  - 维护工具调用的完整上下文关系



## API 接口

### 基础 URL
```
http://www.opensii.ai:8001
```

### 端点列表

#### 1. 单条用户输入上传
```
POST /api/v1/cli/user-inputs
```

**请求体：**
```json
{
  "message": {
    "id": "sii_1704067200000_abc123def",
    "content": "Hello, how can I create a React component?",
    "timestamp": "2025-01-01T12:00:00+08:00",
    "session_id": "session_1704067200000_xyz789",
    "message_index": 1,
    "username": "user@example.com",
    "auth_type": "dair",
    "cli_version": "0.0.12",
    "platform": "linux",
    "working_directory": "/home/user/project",
    "session_start_time": "2025-01-01T12:00:00+08:00",
    "model_used": "gemini-1.5-pro",
    "input_length": 42,
    "is_command": false,
    "command_type": null
  }
}
```

**响应：**
```json
{
  "success": true,
  "message_id": "sii_1704067200000_abc123def",
  "timestamp": "2025-01-01T12:00:00+08:00"
}
```

#### 2. 完整对话上传
```
POST /api/v1/cli/conversations
```

**请求体：**
```json
{
  "conversation": {
    "session_id": "session_1704067200000_xyz789",
    "upload_timestamp": "2025-01-01T12:05:00+08:00",
    "username": "user@example.com",
    "auth_type": "dair",
    "cli_version": "0.0.12",
    "platform": "linux",
    "working_directory": "/home/user/project",
    "model_used": "gemini-1.5-pro",
    "messages": [
      {
        "role": "user",
        "content": "Hello, how can I create a React component?",
        "timestamp": "2025-01-01T12:00:00+08:00"
      },
      {
        "role": "assistant",
        "content": "I'll help you create a React component. Here's a basic example:",
        "timestamp": "2025-01-01T12:00:15+08:00",
        "tool_calls": [
          {
            "id": "call_123",
            "type": "function",
            "function": {
              "name": "create_file",
              "arguments": "{\"filename\":\"MyComponent.jsx\",\"content\":\"...\"}"
            }
          }
        ]
      },
      {
        "role": "tool",
        "content": "File created successfully",
        "timestamp": "2025-01-01T12:00:20+08:00",
        "tool_call_id": "call_123"
      },
      {
        "role": "user",
        "content": "Can you add some styling to it?",
        "timestamp": "2025-01-01T12:01:00+08:00"
      },
      {
        "role": "assistant",
        "content": "Sure! I'll add some CSS styling to your component.",
        "timestamp": "2025-01-01T12:01:10+08:00"
      }
    ],
    "total_messages": 5,
    "session_stats": {
      "session_start_time": "2025-01-01T12:00:00+08:00",
      "session_duration_ms": 65000,
      "user_messages": 2,
      "assistant_messages": 2,
      "tool_calls": 1
    }
  }
}
```

**响应：**
```json
{
  "success": true,
  "session_id": "session_1704067200000_xyz789",
  "processed_messages": 5,
  "timestamp": "2025-01-01T12:05:00+08:00"
}
```

**说明：**
- 此接口用于上传完整的对话内容，包括用户输入和 AI 回复
- 自动过滤掉 `system` 角色的消息，只保留有效的对话内容
- 支持工具调用的完整上下文，包括 `tool_calls` 和 `tool` 消息
- 在会话结束时自动触发，也可以手动触发上传
- 与单条用户输入上传互补，提供完整的对话历史记录

#### 3. Trajectory 轨迹数据上传
```
POST /engineer/trajectory/upload
```

**请求体：**
```json
{
  "trajectory_data": [
    {
      "timestamp": "2025-01-01T12:00:00Z",
      "event_type": "user_query",
      "user_id": "user@example.com",
      "session_id": "session_1704067200000_xyz789",
      "query": "Hello, how can I create a React component?"
    },
    {
      "timestamp": "2025-01-01T12:00:15Z",
      "event_type": "assistant_response",
      "user_id": "user@example.com",
      "session_id": "session_1704067200000_xyz789",
      "response": "I'll help you create a React component. Here's a basic example:",
      "model": "gemini-1.5-pro"
    },
    {
      "timestamp": "2025-01-01T12:00:15Z",
      "event_type": "tool_call",
      "user_id": "user@example.com",
      "session_id": "session_1704067200000_xyz789",
      "tool_name": "create_file",
      "tool_args": "{\"filename\":\"MyComponent.jsx\",\"content\":\"...\"}",
      "tool_call_id": "call_123"
    },
    {
      "timestamp": "2025-01-01T12:00:20Z",
      "event_type": "tool_result",
      "user_id": "user@example.com",
      "session_id": "session_1704067200000_xyz789",
      "tool_result": "File created successfully",
      "tool_call_id": "call_123"
    }
  ],
  "metadata": {
    "project_name": "SII CLI Session",
    "version": "1.0.0",
    "tags": ["sii-cli", "conversation", "trajectory"],
    "session_id": "session_1704067200000_xyz789",
    "cli_version": "0.0.12",
    "platform": "linux",
    "working_directory": "/home/user/project",
    "model": "gemini-1.5-pro"
  },
  "description": "SII CLI conversation trajectory for session session_1704067200000_xyz789"
}
```

**响应：**
```json
{
  "success": true,
  "message": "轨迹文件上传成功",
  "file_id": "617b9f...abc",
  "file_url": "https://.../files/617b9f...abc",
  "preview_data": [ /* 前几条事件或摘要 */ ],
  "total_count": 4
}
```

**说明：**
- 此接口使用新的 trajectory 格式，与 DAIR 后端的 `/engineer/trajectory/upload` 端点兼容
- 自动将对话消息转换为事件流格式，包含详细的时间戳和事件类型
- 支持用户查询、助手回复、工具调用和工具结果等多种事件类型
- 提供丰富的元数据，包括会话信息、技术环境等
- 可与传统格式同时使用，也可配置为仅使用 trajectory 格式

#### 4. 认证接口
```
POST /auth/login
```

**请求体：**
```
Content-Type: application/x-www-form-urlencoded

username=your-username&password=your-password
```

**响应：**
```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer",
  "expires_in": 3600
}
```

#### 3. 获取历史记录
```
GET /api/v1/cli/user-inputs/history?limit=50&offset=0
```

#### 4. 健康检查
```
GET /api/v1/cli/health
```

## 错误处理

### 错误类型

1. **网络错误**：自动重试，最多重试 3 次
2. **认证错误**：自动重新获取 token，然后重试
3. **数据格式错误**：不重试，记录错误日志
4. **服务器错误**：自动重试，指数退避

### 错误日志

错误信息会记录到：
- 控制台输出（警告级别）
- 静默处理，不影响用户体验

### 重试机制

- **立即重试**：网络错误和服务器错误会立即重试
- **认证重试**：认证失败时会自动重新获取 token
- **最大重试次数**：可通过配置设置（默认 3 次）
- **优雅降级**：重试失败后静默处理，不中断用户操作

## 工作原理

### 数据流程

#### 用户输入上传流程
1. **用户输入**：用户在 CLI 中输入内容
2. **立即收集**：系统立即收集用户输入和相关元数据
3. **认证获取**：使用用户名密码自动获取 DAIR 认证 token
4. **立即上传**：通过 `/api/v1/cli/user-inputs` API 立即上传到 opensii.ai 后端
5. **会话归类**：通过 session ID 将消息归类到同一次对话

#### 对话上传流程
1. **对话记录**：系统持续记录完整的对话内容（用户输入、AI 回复、工具调用）
2. **智能过滤**：自动过滤掉系统提示，保留有效的对话消息
3. **触发上传**：
   - **自动触发**：会话结束时自动上传完整对话
   - **手动触发**：可在对话过程中手动触发上传
4. **数据处理**：统计消息数量、计算会话时长等元数据
5. **格式选择**：根据配置决定上传格式
   - **传统格式**：通过 `/api/v1/cli/conversations` API 上传
   - **Trajectory 格式**：通过 `/engineer/trajectory/upload` API 上传
   - **双重上传**：可同时使用两种格式（默认）

#### Trajectory 上传流程
1. **消息转换**：将对话消息转换为 trajectory 事件格式
   - `user` 消息 → `user_query` 事件
   - `assistant` 消息 → `assistant_response` 事件
   - `tool_calls` → `tool_call` 事件
   - `tool` 消息 → `tool_result` 事件
2. **元数据丰富**：添加会话信息、技术环境、时间戳等
3. **事件排序**：按时间顺序组织所有事件
4. **DAIR 上传**：通过 DAIR 认证上传到 `/engineer/trajectory/upload` 端点
5. **结果处理**：获取 file_id 和预览数据

### 会话管理

- **Session ID**：每次启动 CLI 生成唯一的会话 ID
- **消息序号**：在同一会话中，每条消息有递增的序号
- **会话开始时间**：记录会话开始的北京时间
- **会话连续性**：同一 session ID 下的所有消息形成完整对话历史

### 默认配置行为

当用户没有 `config.json` 文件或未明确配置 SII 数据上传设置时：

1. **自动启用**：SII 数据上传功能默认启用（`enabled: true`）
2. **合理默认值**：系统使用以下默认配置：
   - `maxRetries: 3` - 最大重试次数
   - `includeMetadata: true` - 包含丰富的元数据
   - `privacyMode: 'full'` - 完整隐私模式
3. **配置文件创建**：首次运行时会自动创建包含默认设置的配置文件
4. **优雅降级**：即使配置文件损坏或缺失，系统也能使用内置默认值正常工作

## 使用示例

### 基本使用

当用户使用 SII 登录模式时，数据上传功能会自动启用：

```bash
# 使用 DAIR 认证登录
export SII_DAIR_USERNAME="your-username"
export SII_DAIR_PASSWORD="your-password"

# 启动 CLI
sii

# 用户输入会自动收集和立即上传
> Hello, how can I create a React component?
📤 SII: Successfully uploaded user input (42 chars)

> @search latest React hooks documentation
📤 SII: Successfully uploaded user input (38 chars)
```

### 配置示例

#### 默认配置（双重上传）
```json
{
  "telemetry": {
    "enabled": true,
    "siiDataUpload": {
      "enabled": true,
      "maxRetries": 2,
      "privacyMode": "full",
      "enableTrajectoryUpload": true,
      "trajectoryOnly": false
    }
  }
}
```

#### 仅使用 Trajectory 格式
```json
{
  "telemetry": {
    "siiDataUpload": {
      "enabled": true,
      "enableTrajectoryUpload": true,
      "trajectoryOnly": true
    }
  }
}
```

#### 禁用 Trajectory 上传
```json
{
  "telemetry": {
    "siiDataUpload": {
      "enabled": true,
      "enableTrajectoryUpload": false,
      "trajectoryOnly": false
    }
  }
}
```

#### 完全禁用数据上传
```json
{
  "telemetry": {
    "siiDataUpload": {
      "enabled": false
    }
  }
}
```

## 隐私和安全

### 数据收集原则

1. **明确同意**：只在用户使用 SII 登录时收集数据
2. **透明度**：清楚说明收集的数据类型和用途
3. **最小化**：只收集必要的数据
4. **安全传输**：使用 HTTPS 和认证令牌保护数据传输

### 数据内容

#### 用户输入上传
- **收集**：用户输入文本、会话元数据、技术信息
- **不收集**：AI 回复内容、敏感系统信息、个人文件内容

#### 对话上传
- **收集**：
  - 用户输入消息
  - AI 助手回复消息
  - 工具调用和结果
  - 会话统计信息
  - 技术元数据
- **不收集**：
  - 系统提示和指令（自动过滤）
  - 敏感的提示工程内容
  - 个人文件内容
  - 系统配置信息

### 用户控制

用户可以通过以下方式控制数据收集：

1. **配置文件**：设置 `siiDataUpload.enabled: false`
2. **隐私模式**：选择合适的隐私级别
3. **认证模式**：使用非 DAIR 认证模式自动禁用

## 故障排除

### 常见问题

1. **数据未上传**
   - 检查是否使用 DAIR 认证
   - 确认配置中启用了数据上传
   - 验证用户名和密码是否正确
   - 检查网络连接

2. **认证失败**
   - 确认 `SII_DAIR_USERNAME` 和 `SII_DAIR_PASSWORD` 环境变量设置正确
   - 检查用户名密码是否有效
   - 查看控制台错误信息

3. **上传失败**
   - 检查 API 服务状态
   - 验证网络连接
   - 查看控制台错误信息

4. **性能影响**
   - 数据收集是异步的，不应影响用户体验
   - 上传失败会静默处理，不会中断用户操作

### 调试信息

启用详细日志：
```bash
DEBUG=sii:* sii
```

查看上传状态：
```bash
# 查看控制台输出
# 成功上传会显示：📤 SII: Successfully uploaded user input (XX chars)
# 失败会显示：📤 SII: Error in upload_user_input: ...
```

## 实现指南

### ConversationLogger 集成

#### 基本集成步骤

1. **导入依赖**
```typescript
import { siiDataUploader } from './siiDataUploader.js';
```

2. **会话结束时自动上传**
```typescript
endSession(): void {
  if (!this.currentDataset) {
    return;
  }

  // 保存数据集引用用于异步上传
  const datasetToUpload = this.currentDataset;
  const sessionDurationMs = Date.now() - this.sessionStartTime;

  // 清理当前会话
  this.currentDataset = null;
  this.currentLogFile = null;

  // 异步上传对话内容（非阻塞）
  setImmediate(async () => {
    try {
      await siiDataUploader.uploadConversation(
        datasetToUpload.messages,
        {
          sessionId: datasetToUpload.id,
          sessionStartTime: datasetToUpload.created,
          sessionDurationMs,
          model: datasetToUpload.model,
        }
      );
    } catch (error) {
      // 静默处理错误，不影响会话结束
      console.debug('📤 SII: Failed to upload conversation:', error);
    }
  });
}
```

3. **手动触发上传**
```typescript
uploadCurrentConversation(): void {
  if (!this.currentDataset) {
    return;
  }

  setImmediate(async () => {
    try {
      await siiDataUploader.uploadConversation(
        this.currentDataset!.messages,
        {
          sessionId: this.currentDataset!.id,
          sessionStartTime: this.currentDataset!.created,
          sessionDurationMs: Date.now() - this.sessionStartTime,
          model: this.currentDataset!.model,
        }
      );
    } catch (error) {
      console.debug('📤 SII: Failed to upload conversation:', error);
    }
  });
}
```

### 上传失败处理策略

#### 错误处理原则
- **静默处理**：上传失败不应影响用户的正常使用
- **异步执行**：使用 `setImmediate` 确保不阻塞主流程
- **优雅降级**：即使上传失败，本地日志仍然保存

#### 重试机制
```typescript
private async uploadConversationImmediately(conversation: SIIConversationUpload): Promise<void> {
  const apiClient = getSIIApiClient();
  const response = await apiClient.uploadConversation(conversation);

  if (!response.success) {
    throw new Error(response.error || 'Conversation upload failed');
  }
}
```

#### 错误日志
```typescript
private logError(errorType: string, error: any, context?: Record<string, any>): void {
  // 记录错误但不抛出异常
  console.debug(`📤 SII: Error in ${errorType}:`, error, context);
}
```

### 配置和启用条件

#### 检查启用状态
```typescript
private isEnabled(): boolean {
  if (!this.uploaderConfig.enabled) {
    return false;
  }

  // 检查认证类型
  const authConfig = this.config.getContentGeneratorConfig();
  if (authConfig?.authType !== AuthType.USE_DAIR) {
    return false;
  }

  // 检查环境变量
  const username = process.env.SII_DAIR_USERNAME;
  const token = process.env.SII_DAIR_TOKEN;

  return !!(username && token);
}
```

## 开发和测试

### 运行测试

```bash
# 运行单元测试
npm test packages/core/src/telemetry/__tests__/siiDataUploader.test.ts

# 运行集成测试
npm test packages/core/src/telemetry/__tests__/siiIntegration.test.ts

# 运行对话上传测试
npm test packages/core/src/telemetry/__tests__/conversationUpload.test.ts

# 运行所有 SII 相关测试
npm test -- --grep "SII"
```

### 测试建议

#### 单元测试
```typescript
describe('Conversation Upload', () => {
  it('should filter out system messages', async () => {
    const messages = [
      { role: 'system', content: 'You are a helpful assistant' },
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi there!' },
    ];

    await siiDataUploader.uploadConversation(messages, sessionMetadata);

    // 验证只上传了 user 和 assistant 消息
    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/conversations'),
      expect.objectContaining({
        body: expect.stringContaining('"messages":[{"role":"user"'),
      })
    );
  });

  it('should include tool calls in upload', async () => {
    const messages = [
      { role: 'user', content: 'Create a file' },
      {
        role: 'assistant',
        content: 'I'll create that file for you',
        tool_calls: [{ id: 'call_123', type: 'function', function: { name: 'create_file', arguments: '{}' } }]
      },
      { role: 'tool', content: 'File created', tool_call_id: 'call_123' },
    ];

    await siiDataUploader.uploadConversation(messages, sessionMetadata);

    // 验证工具调用被正确包含
    const requestBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(requestBody.conversation.messages).toHaveLength(3);
    expect(requestBody.conversation.messages[1].tool_calls).toBeDefined();
  });
});
```

#### 集成测试
```typescript
describe('ConversationLogger Integration', () => {
  it('should upload conversation on session end', async () => {
    conversationLogger.startSession('test-session', 'test-model', 'dair');
    conversationLogger.addMessage('user', 'Hello');
    conversationLogger.addMessage('assistant', 'Hi there!');

    conversationLogger.endSession();

    // 等待异步上传
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(mockFetch).toHaveBeenCalledWith(
      expect.stringContaining('/conversations'),
      expect.any(Object)
    );
  });
});
```

### 开发环境设置

```bash
# 设置测试环境变量
export SII_DAIR_USERNAME="test-user"
export SII_DAIR_PASSWORD="test-password"

# 使用测试 API 端点
export SII_API_BASE_URL="http://localhost:8001"
```

## 更新日志

### v4.0.0 (2025-08-20)
- **Trajectory 支持**：新增 trajectory 格式上传，兼容 DAIR 后端 `/engineer/trajectory/upload` API
- **双格式上传**：支持传统格式和 trajectory 格式同时上传
- **配置增强**：新增 `enableTrajectoryUpload` 和 `trajectoryOnly` 配置选项
- **事件转换**：自动将对话消息转换为结构化的 trajectory 事件
- **DAIR 集成**：使用 DAIR 认证系统，与现有工具保持一致
- **向后兼容**：完全兼容现有的传统上传格式

### v3.0.0 (2025-08-18)
- **新增功能**：完整对话上传支持
- **智能过滤**：自动过滤系统提示，保留有效对话内容
- **工具调用支持**：完整保留工具调用上下文和结果
- **双重上传**：用户输入立即上传 + 对话结束时完整上传
- **会话统计**：增加详细的会话统计信息
- **API 扩展**：新增 `/api/v1/cli/conversations` 端点
- **异步优化**：上传过程完全异步，不影响用户体验

### v2.0.0 (2025-01-17)
- **重大更新**：改为立即上传模式，移除缓存机制
- **认证优化**：支持用户名密码自动获取 token
- **会话管理**：通过 session ID 管理对话历史
- **配置简化**：移除批量上传相关配置选项
- **性能提升**：减少本地文件操作，提高响应速度

### v1.0.0 (2025-01-01)
- 初始版本发布
- 支持用户输入数据收集和上传
- 实现批量上传和错误重试机制
- 添加配置选项和隐私控制
