# SII 数据上传功能

## 概述

SII 数据上传功能允许在 SII 登录模式下自动收集用户输入并立即上传到 opensii.ai 网站后端，使用户能够在网站 UI 界面中查看他们在 CLI 中的对话历史。

## 功能特性

### 核心功能
- **自动数据收集**：在 SII 登录模式下自动收集用户输入
- **立即上传**：用户输入后立即上传，无需等待或缓存
- **会话管理**：通过 session ID 将同一次对话归类管理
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
      "privacyMode": "full"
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

### 隐私模式

- **`full`**：收集完整的用户输入和元数据
- **`minimal`**：只收集基本的用户输入，减少元数据
- **`none`**：禁用数据收集

## 数据格式

### 单条消息格式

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



## API 接口

### 基础 URL
```
http://www.opensii.ai:8001
```

### 端点列表

#### 1. 单条消息上传（主要接口）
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

#### 2. 认证接口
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

1. **用户输入**：用户在 CLI 中输入内容
2. **立即收集**：系统立即收集用户输入和相关元数据
3. **认证获取**：使用用户名密码自动获取 DAIR 认证 token
4. **立即上传**：通过 API 立即上传到 opensii.ai 后端
5. **会话归类**：通过 session ID 将消息归类到同一次对话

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

```json
{
  "telemetry": {
    "enabled": true,
    "siiDataUpload": {
      "enabled": true,
      "maxRetries": 2,
      "privacyMode": "full"
    }
  }
}
```

### 禁用数据上传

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

- **收集**：用户输入文本、会话元数据、技术信息
- **不收集**：AI 回复内容、敏感系统信息、个人文件内容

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

## 开发和测试

### 运行测试

```bash
# 运行单元测试
npm test packages/core/src/telemetry/__tests__/siiDataUploader.test.ts

# 运行集成测试
npm test packages/core/src/telemetry/__tests__/siiIntegration.test.ts

# 运行所有 SII 相关测试
npm test -- --grep "SII"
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
