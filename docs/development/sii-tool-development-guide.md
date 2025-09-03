# SII CLI 工具开发指南

## 概述

本指南基于 SII cognitions 工具和 YouTube 分析工具的完整开发经历，提供了在 SII CLI 中开发新工具的最佳实践、常见问题解决方案和标准化流程。
本指南基于 SII cognitions 工具和 YouTube 分析工具的完整开发经历，提供了在 SII CLI 中开发新工具的最佳实践、常见问题解决方案和标准化流程。

**最新更新**：基于 YouTube 分析工具的开发经验，新增了以下高级实践内容：
- 文件保存最佳实践（避免重复保存、Markdown 格式化）
- 用户确认机制实现（shouldConfirmExecute 方法、ApprovalMode 集成）
- 改进的开发流程（问题分析到解决方案的完整流程）
- 常见问题的经过验证的解决方案

## 目录

1. [工具开发流程](#工具开发流程)
2. [常见问题和解决方案](#常见问题和解决方案)
3. [开发最佳实践](#开发最佳实践)
4. [代码示例](#代码示例)
5. [注意事项](#注意事项)
6. [高级开发实践](#高级开发实践)
   - [文件保存最佳实践](#文件保存最佳实践)
   - [用户确认机制实现](#用户确认机制实现)
   - [工具开发流程改进](#工具开发流程改进)
   - [常见问题和解决方案](#常见问题和解决方案-1)

## 工具开发流程

### 1. 需求分析和设计

#### 1.1 API 文档研究

- **必须首先查阅官方 API 文档**
- 确认 API 端点、参数、请求方法和响应格式
- 注意参数命名约定（如 `skip` vs `page`）
- 确认默认值和限制条件

#### 1.2 工具类型确定

- 确定是否需要认证（如 SII 工具需要 Bearer Token）
- 确定是否需要认证（如 SII 工具需要 Bearer Token）
- 确定工具的生命周期管理需求
- 确定是否需要在认证刷新时重新注册

### 2. 基础实现

#### 2.1 创建工具类

```typescript
export class YourTool extends BaseTool<YourToolParams, ToolResult> {
  static readonly Name: string = 'your_tool_name';

  constructor(private readonly config: Config) {
    super(
      YourTool.Name,
      'DisplayName',
      'Tool description for LLM',
      Icon.YourIcon,
      parameterSchema,
    );
  }
}
```

#### 2.2 定义参数接口

```typescript
export interface YourToolParams {
  // 根据 API 文档定义所有参数
  action: 'list' | 'detail';
  search?: string;
  skip?: number; // 注意：使用 API 文档中的确切参数名
  limit?: number;
}
```

### 3. 核心方法实现

#### 3.1 参数验证（关键！）

```typescript
validateToolParams(params: YourToolParams): string | null {
  const errors = SchemaValidator.validate(this.schema.parameters, params);
  if (errors) {
    return errors;
  }

  // 自定义验证逻辑
  if (params.limit && (params.limit < 1 || params.limit > 100)) {
    return "The 'limit' parameter must be between 1 and 100.";
  }

  return null;
}
```

#### 3.2 执行方法

```typescript
async execute(params: YourToolParams, signal: AbortSignal): Promise<ToolResult> {
  const validationError = this.validateToolParams(params);
  if (validationError) {
    return {
      llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
      returnDisplay: validationError,
    };
  }

  // 实际执行逻辑
}
```

### 4. 工具注册和集成

注：仓库中已经引入了一个统一的认证相关工具管理类 `AuthToolManager`（见 `packages/core/src/tools/auth-tool-manager.ts`），建议使用该管理器来统一注册、刷新和维护基于认证类型变更的工具。下面给出使用方式和示例。

#### 4.1 为什么使用 AuthToolManager

- 将与认证相关的工具注册/注销/刷新逻辑集中到一个位置，避免在 `Config` 中散乱实现多个选择器和刷新函数。
- 提供 `registerToolDefinition` 的扩展点，便于新增工具仅声明其创建逻辑和需要被移除的工具名列表。
- 自动在刷新后调用客户端更新（例如调用 `geminiClient.setTools()`），减少重复代码。

#### 4.2 在 `Config` 中初始化并使用 AuthToolManager

示例：在 `Config` 构造或初始化逻辑中创建并持有 `AuthToolManager` 实例，然后在创建 `ToolRegistry` 时委托注册工作：

```typescript
// ... 在 Config 类成员处
private authToolManager = new AuthToolManager(this);

// createToolRegistry 示例
async createToolRegistry(): Promise<ToolRegistry> {
  const registry = new ToolRegistry(this);

  // ... 注册其他与认证无关的工具

  const authType = this.getContentGeneratorConfig()?.authType;

  // 使用 AuthToolManager 统一注册基于 auth 的工具实现
  this.authToolManager.registerAllTools(registry, authType);

  await registry.discoverAllTools();
  return registry;
}
```

#### 4.3 新增/自定义工具：注册定义而不是写选择器/刷新器

新增工具时，不再在 `Config` 中实现 `selectXxx` 和 `refreshXxx`，而是在 `AuthToolManager` 中注册工具定义（通常在构造时或模块初始化时）：

```typescript
authToolManager.registerToolDefinition({
  id: 'your_tool',
  toolNames: ['your_tool_name'],
  createTool: (authType: AuthType | undefined, config: Config) => {
    if (authType === AuthType.USE_SII) {
    if (authType === AuthType.USE_SII) {
      return new YourTool(config);
    }
    return null; // 或返回非 SII 的替代实现
    return null; // 或返回非 SII 的替代实现
  },
  getToolInfo: (authType) => ({
    name: 'Your Tool',
    description: 'Description of your tool and when it is available',
  }),
});
```

AuthToolManager 会根据 `toolNames` 在刷新时先卸载旧工具（若存在），然后根据当前 `authType` 调用 `createTool` 来注册新的工具实现，并在完成后更新 `geminiClient` 的工具列表。

#### 4.4 刷新认证相关工具

当认证状态变化（例如登录/登出或切换后端）时，调用 `AuthToolManager.refreshAllTools(registry)` 即可统一完成卸载与重建，并在内部调用 `geminiClient.setTools()` 通知远端客户端：

```typescript
// 在需要刷新的地方调用：
await this.authToolManager.refreshAllTools(this.toolRegistry);
```

这样可以避免为每个工具写重复的 unregister/register 逻辑。

#### 4.5 完整初始化示例（Config 构造与模块注册位置）

下面给出更完整、可复制的示例，展示在 `Config` 构造函数中持有 `AuthToolManager`、在独立模块注册工具定义、以及在认证变更时如何触发刷新：

1) 在 `Config` 类中初始化 `AuthToolManager`（例如：`packages/core/src/config/config.ts`）

```typescript
import { AuthToolManager } from '../tools/auth-tool-manager.js';

export class Config {
  // ... 其他成员
  private authToolManager: AuthToolManager;

  constructor(/* ... */) {
    // ... 原有初始化
    this.authToolManager = new AuthToolManager(this);

    // 可选：在构造时从某个模块导入并批量注册默认定义
    // registerDefaultAuthTools(this.authToolManager);
  }

  async createToolRegistry(): Promise<ToolRegistry> {
    const registry = new ToolRegistry(this);

    // 注册与认证无关的工具
    // ...existing code...

    const authType = this.getContentGeneratorConfig()?.authType;
    this.authToolManager.registerAllTools(registry, authType);

    await registry.discoverAllTools();
    return registry;
  }

  // 当认证状态更新时（例如用户登录/登出或切换后端），在适当位置调用：
  async onAuthChanged(): Promise<void> {
    if (!this.toolRegistry) return;
    await this.authToolManager.refreshAllTools(this.toolRegistry);
  }
}
```

2) 将工具定义放在独立模块中进行集中注册（例如：`packages/core/src/tools/register-default-auth-tools.ts`）

```typescript
import { AuthToolManager } from './auth-tool-manager.js';
import { SIIWebSearchTool } from './sii-web-search.js';
import { SIIWebFetchTool } from './sii-web-fetch.js';
import { SIIWebSearchTool } from './sii-web-search.js';
import { SIIWebFetchTool } from './sii-web-fetch.js';
// ... 其他 imports

export function registerDefaultAuthTools(manager: AuthToolManager) {
  manager.registerToolDefinition({
    id: 'search',
    toolNames: ['sii_web_search', 'google_web_search'],
    toolNames: ['sii_web_search', 'google_web_search'],
    createTool: (authType, config) => {
      if (authType === AuthType.USE_SII) return new SIIWebSearchTool(config);
      if (authType === AuthType.USE_SII) return new SIIWebSearchTool(config);
      return new WebSearchTool(config);
    },
  });

  manager.registerToolDefinition({
    id: 'web_fetch',
    toolNames: ['sii_web_fetch', 'web_fetch'],
    toolNames: ['sii_web_fetch', 'web_fetch'],
    createTool: (authType, config) => {
      if (authType === AuthType.USE_SII) return new SIIWebFetchTool(config);
      if (authType === AuthType.USE_SII) return new SIIWebFetchTool(config);
      return new WebFetchTool(config);
    },
  });

  // 更多默认定义...
}
```

在 `Config` 构造或应用初始化过程中调用 `registerDefaultAuthTools(this.authToolManager)` 即可完成定义注册。

3) 认证变更触发点示例

```typescript
// 假设某处处理认证更新：
async function handleLoginSuccess(config: Config) {
  // 更新 content generator 配置里的 authType 等信息
  // ...existing code to set auth info...

  // 然后通知 Config 刷新依赖于认证的工具
  await config.onAuthChanged();
}
```

这些示例展示了把工具定义的“声明”与 `AuthToolManager` 的使用解耦出来，使 `Config` 只负责持有管理器并在需要时委托注册/刷新工作。

#### 4.6 集中管理 SII 客户端与方法别名（可选兼容层）
#### 4.6 集中管理 SII 客户端与方法别名（可选兼容层）

在实际迁移过程中，你会发现很多 SII 专用工具都重复实现了相同的逻辑：
- 读取/缓存 SII base URL
在实际迁移过程中，你会发现很多 SII 专用工具都重复实现了相同的逻辑：
- 读取/缓存 SII base URL
- 认证（通过 username/password 获取 token 或使用环境变量）
- 在 401 时刷新 token 并重试请求

建议把这些逻辑统一到一个小型复用类（仓库示例为 `SIIClient`，位于 `packages/core/src/tools/sii-client.ts`）。文档中给出两种常见使用方式：直接调用 `siiClient` 方法，或把 `siiClient` 的方法绑定到原来的方法名，以便最小化修改量。
建议把这些逻辑统一到一个小型复用类（仓库示例为 `SIIClient`，位于 `packages/core/src/tools/sii-client.ts`）。文档中给出两种常见使用方式：直接调用 `siiClient` 方法，或把 `siiClient` 的方法绑定到原来的方法名，以便最小化修改量。

示例：在工具类构造函数中创建并绑定方法（兼容旧代码）

```typescript
import { SIIClient } from './sii-client.js';
import { SIIClient } from './sii-client.js';

class YourSIITool extends BaseTool<...> {
  private siiClient: SIIClient;
class YourSIITool extends BaseTool<...> {
  private siiClient: SIIClient;
  // 可选：保留旧的属性/方法签名以减少迁移改动
  private siiBaseUrl: string;
  private siiBaseUrl: string;
  private ensureValidToken: (forceRefresh?: boolean) => Promise<string>;
  private makeRequestWithRetry: (requestFn: () => Promise<Response>) => Promise<Response>;

  constructor(config: Config) {
    super(...);
    // 统一从 SIIClient 读取 base URL 与 token 管理
    this.siiClient = new SIIClient(config);
    // 统一从 SIIClient 读取 base URL 与 token 管理
    this.siiClient = new SIIClient(config);

    // 可选：把 baseUrl 缓存到旧属性，方便直接复用已有字符串拼接逻辑
    this.siiBaseUrl = this.siiClient.getBaseUrl();
    this.siiBaseUrl = this.siiClient.getBaseUrl();

    // 绑定方法到 this，保持向后兼容（少量改动即可完成迁移）
    this.ensureValidToken = this.siiClient.ensureValidToken.bind(this.siiClient);
    this.makeRequestWithRetry = this.siiClient.makeRequestWithRetry.bind(this.siiClient);
    this.ensureValidToken = this.siiClient.ensureValidToken.bind(this.siiClient);
    this.makeRequestWithRetry = this.siiClient.makeRequestWithRetry.bind(this.siiClient);
  }

  // 后续请求可以继续使用旧写法（示例）：
  async someCall() {
    const url = `${this.siiBaseUrl}/some/endpoint`;
    const url = `${this.siiBaseUrl}/some/endpoint`;
    const response = await this.makeRequestWithRetry(async () => {
      const token = await this.ensureValidToken();
      return fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    });
    // ...
  }
}
```

或者，直接使用 `siiClient` 的方法（更明确）
或者，直接使用 `siiClient` 的方法（更明确）

```typescript
const url = `${this.siiClient.getBaseUrl()}/some/endpoint`;
const response = await this.siiClient.makeRequestWithRetry(async () => {
  const token = await this.siiClient.ensureValidToken();
const url = `${this.siiClient.getBaseUrl()}/some/endpoint`;
const response = await this.siiClient.makeRequestWithRetry(async () => {
  const token = await this.siiClient.ensureValidToken();
  return fetch(url, { headers: { Authorization: `Bearer ${token}` } });
});
```

迁移注意事项与建议：
- 推荐在第一次迁移时使用“绑定（alias）”方式来减少改动量，然后逐步把文件改为直接调用 `siiClient`，以提高可读性。
- 除了 `sii-client.ts` 之外，当前仓库已经将以下工具迁移到 `SIIClient`：`sii-web-search`, `sii-web-fetch`, `sii-cognitions`, `sii-deep-research`。
- 仍需迁移的工具（示例）：`sii-hybrid-search`。迁移步骤很简单：创建 `SIIClient` 实例并按上面两种方式之一替换重复逻辑。
- 推荐在第一次迁移时使用“绑定（alias）”方式来减少改动量，然后逐步把文件改为直接调用 `siiClient`，以提高可读性。
- 除了 `sii-client.ts` 之外，当前仓库已经将以下工具迁移到 `SIIClient`：`sii-web-search`, `sii-web-fetch`, `sii-cognitions`, `sii-deep-research`。
- 仍需迁移的工具（示例）：`sii-hybrid-search`。迁移步骤很简单：创建 `SIIClient` 实例并按上面两种方式之一替换重复逻辑。

小结：集中管理 base URL、token 获取和重试逻辑能显著减少重复代码，便于统一调试与增强（例如统一的日志、超时策略、重试策略）。在迁移过程中使用方法别名可以保持向后兼容并快速完成初次改造。

### 5. 测试和调试

#### 5.1 添加调试日志

```typescript
console.log(`[DEBUG] YourTool request URL: ${fullUrl}`);
console.log(`[DEBUG] YourTool query params:`, queryParams);
console.log(`[DEBUG] YourTool response status: ${response.status}`);
```

#### 5.2 错误处理

```typescript
if (!response.ok) {
  const errorText = await response.text().catch(() => 'No response body');
  console.error(`[DEBUG] YourTool error response:`, errorText);
  throw new Error(
    `YourTool API returned status ${response.status}: ${response.statusText}. Response: ${errorText}`,
  );
}
```

## 常见问题和解决方案

### 问题 1: 工具注册失败，AuthType 为 undefined

**症状**：

```
[DEBUG] selectYourTool called with authType: undefined
[DEBUG] AuthType does not match USE_SII, returning null
[DEBUG] AuthType does not match USE_SII, returning null
```

**原因**：

- `toolRegistry` 在 `initialize()` 时创建，此时 `contentGeneratorConfig` 还未设置
- `refreshAuth()` 在 `initialize()` 之后调用

**解决方案**：

1. 在 `refreshAuthDependentTools()` 中添加工具刷新逻辑
2. 确保 `refreshAuth()` 调用 `refreshAuthDependentTools()`

### 问题 2: 参数验证失败

**症状**：

```
TypeError: this.validateToolParams is not a function
```

**原因**：

- 方法名不匹配：定义了 `validateParams` 但调用 `validateToolParams`
- 没有正确覆盖基类的 `validateToolParams` 方法

**解决方案**：

```typescript
// 错误：
validateParams(params: YourToolParams): string | null { ... }

// 正确：
validateToolParams(params: YourToolParams): string | null { ... }
```

### 问题 3: API 请求返回 400 错误

**症状**：

```
SII API returned status 400: BAD REQUEST
SII API returned status 400: BAD REQUEST
Response: <!doctype html>...
```

**原因**：

- GET 请求包含了不必要的 `Content-Type: application/json` 头
- 参数格式不符合 API 文档要求

**解决方案**：

```typescript
// GET 请求 - 错误：
headers: {
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',  // 移除这行
}

// GET 请求 - 正确：
headers: {
  Authorization: `Bearer ${token}`,
}

// POST 请求 - 正确：
headers: {
  Authorization: `Bearer ${token}`,
  'Content-Type': 'application/json',  // POST 请求需要
}
```

### 问题 4: 参数不符合 API 文档

**症状**：

- API 返回参数错误
- 功能不完整

**原因**：

- 没有仔细阅读官方 API 文档
- 参数命名或默认值不正确

**解决方案**：

1. 严格按照 API 文档定义参数
2. 注意参数命名（如 `skip` vs `page`）
3. 使用正确的默认值和限制

## 开发最佳实践

### 1. 代码结构

#### 1.1 文件组织

```
packages/core/src/tools/
├── your-tool.ts           # 主要工具实现
├── your-tool.test.ts      # 单元测试
└── tools.ts               # 导出声明
```

#### 1.2 类结构标准
（参见新版 #### 4.6 集中管理 SII 客户端与方法别名（可选兼容层））
（参见新版 #### 4.6 集中管理 SII 客户端与方法别名（可选兼容层））

### 2. 认证管理

#### 2.1 Token 管理模式
（参见新版 #### 4.6 集中管理 SII 客户端与方法别名（可选兼容层））
（参见新版 #### 4.6 集中管理 SII 客户端与方法别名（可选兼容层））

#### 2.2 请求重试模式
（参见新版 #### 4.6 集中管理 SII 客户端与方法别名（可选兼容层））
（参见新版 #### 4.6 集中管理 SII 客户端与方法别名（可选兼容层））

### 3. 错误处理

#### 3.1 标准化错误消息

```typescript
try {
  // API 调用
} catch (error: unknown) {
  const errorMessage = `Error during ${this.displayName}: ${getErrorMessage(error)}`;
  console.error(errorMessage, error);
  return {
    llmContent: `Error: ${errorMessage}`,
    returnDisplay: `Error accessing ${this.displayName}.`,
  };
}
```

#### 3.2 调试信息标准

```typescript
console.log(`[DEBUG] ${this.displayName} request URL: ${fullUrl}`);
console.log(`[DEBUG] ${this.displayName} query params:`, queryParams);
console.log(`[DEBUG] ${this.displayName} response status: ${response.status}`);

if (!response.ok) {
  const errorText = await response.text().catch(() => 'No response body');
  console.error(`[DEBUG] ${this.displayName} error response:`, errorText);
}
```

### 4. 参数处理

#### 4.1 查询参数构建

```typescript
const queryParams: Record<string, any> = {
  skip: params.skip || 0,
  limit: params.limit || 20,
  // 使用 API 文档中的确切参数名和默认值
};

// 处理可选参数
if (params.search) {
  queryParams.search = params.search;
}

// 处理数组参数
if (params.topics && params.topics.length > 0) {
  queryParams.topics = params.topics;
}

// 构建 URL
const searchParams = new URLSearchParams();
Object.entries(queryParams).forEach(([key, value]) => {
  if (Array.isArray(value)) {
    value.forEach((item) => searchParams.append(key, item));
  } else {
    searchParams.append(key, value.toString());
  }
});
```

### 5. 测试策略

#### 5.1 单元测试结构

```typescript
describe('YourTool', () => {
  let tool: YourTool;
  let mockConfig: Config;

  beforeEach(() => {
    mockConfig = createMockConfig();
    tool = new YourTool(mockConfig);
  });

  describe('validateToolParams', () => {
    it('should return null for valid params', () => {
      const params = { action: 'list', limit: 10 };
      expect(tool.validateToolParams(params)).toBeNull();
    });

    it('should return error for invalid params', () => {
      const params = { action: 'list', limit: -1 };
      expect(tool.validateToolParams(params)).toContain('must be');
    });
  });

  describe('execute', () => {
    it('should handle successful API response', async () => {
      // 测试成功场景
    });

    it('should handle API errors gracefully', async () => {
      // 测试错误场景
    });
  });
});
```

## 注意事项

### 1. 必须遵循的规则

1. **API 文档优先**：始终以官方 API 文档为准，不要假设参数格式
2. **方法名一致性**：必须使用 `validateToolParams` 而不是自定义名称
3. **请求头正确性**：GET 请求不要添加 `Content-Type`，POST 请求需要
4. **认证工具刷新**：需要认证的工具必须在 `refreshAuthDependentTools` 中处理

### 2. 性能考虑

1. **Token 缓存**：避免每次请求都重新获取 token
2. **请求重试**：实现合理的重试机制，避免无限重试
3. **错误处理**：提供有意义的错误信息，便于调试

### 3. 安全考虑

1. **敏感信息**：不要在日志中输出完整的 token 或密码
2. **环境变量**：使用环境变量管理认证信息
3. **错误信息**：不要在用户界面暴露内部错误详情

### 4. 维护性

1. **代码注释**：为复杂逻辑添加清晰的注释
2. **类型安全**：使用 TypeScript 类型确保参数正确性
3. **测试覆盖**：为关键功能编写单元测试

## 总结

本指南基于实际开发经验，提供了在 SII CLI 中开发新工具的完整流程和最佳实践。遵循这些指导原则可以避免常见问题，提高开发效率，确保工具的稳定性和可维护性。

在开发新工具时，建议：

1. 首先仔细阅读相关 API 文档
2. 参考现有工具的实现模式
3. 逐步实现和测试各个功能
4. 添加充分的错误处理和调试信息
5. 编写单元测试确保质量

记住：好的工具不仅要功能正确，还要易于维护和扩展。

## 附录

### A. 完整的 SII Cognitions 工具实现示例
### A. 完整的 SII Cognitions 工具实现示例

```typescript
export class SIICognitionsTool extends BaseTool<
  SIICognitionsToolParams,
export class SIICognitionsTool extends BaseTool<
  SIICognitionsToolParams,
  ToolResult
> {
  static readonly Name: string = 'sii_cognitions';
  private siiBaseUrl: string;
  private siiToken: string | null = null;
  private siiClient: SIIClient;
  static readonly Name: string = 'sii_cognitions';
  private siiBaseUrl: string;
  private siiToken: string | null = null;
  private siiClient: SIIClient;
  private ensureValidToken: (forceRefresh?: boolean) => Promise<string>;
  private makeRequestWithRetry: (requestFn: () => Promise<Response>) => Promise<Response>;


  constructor(private readonly config: Config) {
    super(
      SIICognitionsTool.Name,
      'SIICognitions',
      'Access and search cognitions from SII backend. Only available when authenticated with SII.',
      SIICognitionsTool.Name,
      'SIICognitions',
      'Access and search cognitions from SII backend. Only available when authenticated with SII.',
      Icon.LightBulb,
      {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description: 'The action to perform: "list" or "detail".',
            enum: ['list', 'detail'],
          },
          search: {
            type: Type.STRING,
            description: 'Search keyword for filtering cognitions.',
          },
          skip: {
            type: Type.NUMBER,
            description:
              'Number of records to skip for pagination (default: 0).',
          },
          limit: {
            type: Type.NUMBER,
            description: 'Number of results to return (default: 20, max: 100).',
          },
          // ... 其他参数
        },
        required: ['action'],
      },
    );

    this.siiBaseUrl = process.env.SII_BASE_URL || 'https://www.opensii.ai/backend';
    this.siiToken = null; // Will be acquired dynamically
    this.siiClient = new SIIClient(this.config, this.siiBaseUrl);
    this.ensureValidToken = this.siiClient.ensureValidToken.bind(this.siiClient);
    this.makeRequestWithRetry = this.siiClient.makeRequestWithRetry.bind(this.siiClient);
  }

  validateToolParams(params: SIICognitionsToolParams): string | null {
  validateToolParams(params: SIICognitionsToolParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) {
      return errors;
    }

    if (!params.action) {
      return "The 'action' parameter is required.";
    }

    if (params.action === 'detail' && !params.cognition_id) {
      return "The 'cognition_id' parameter is required when action is 'detail'.";
    }

    if (params.skip && params.skip < 0) {
      return "The 'skip' parameter must be non-negative.";
    }

    if (params.limit && (params.limit < 1 || params.limit > 100)) {
      return "The 'limit' parameter must be between 1 and 100.";
    }

    // 检查认证凭据
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;

    if (!username || !password) {
      return 'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.';
      return 'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.';
    }

    return null;
  }

  async execute(
    params: SIICognitionsToolParams,
    params: SIICognitionsToolParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    try {
      if (params.action === 'detail') {
        return await this.getCognitionDetail(params.cognition_id!, signal);
      } else {
        return await this.getCognitionsList(params, signal);
      }
    } catch (error: unknown) {
      const errorMessage = `Error during SII cognitions ${params.action}: ${getErrorMessage(error)}`;
      const errorMessage = `Error during SII cognitions ${params.action}: ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error accessing SII cognitions.`,
        returnDisplay: `Error accessing SII cognitions.`,
      };
    }
  }

  private async getCognitionsList(
    params: SIICognitionsToolParams,
    params: SIICognitionsToolParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const cognitionsUrl = `${this.siiBaseUrl}/engineer/cognitions`;
    const cognitionsUrl = `${this.siiBaseUrl}/engineer/cognitions`;

    const queryParams: Record<string, any> = {
      skip: params.skip || 0,
      limit: params.limit || 20,
      time_filter: params.time_filter || 'day',
      sort: params.sort || 'latest',
      source_filter: params.source_filter || 'all',
    };

    if (params.search) {
      queryParams.search = params.search;
    }

    if (params.topics && params.topics.length > 0) {
      queryParams.topics = params.topics;
    }

    if (params.author_filter) {
      queryParams.author_filter = params.author_filter;
    }

    // 构建查询字符串
    const searchParams = new URLSearchParams();
    Object.entries(queryParams).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach((item) => searchParams.append(key, item));
      } else {
        searchParams.append(key, value.toString());
      }
    });

    const fullUrl = `${cognitionsUrl}?${searchParams.toString()}`;
    console.log(`[DEBUG] SII Cognitions request URL: ${fullUrl}`);
    console.log(`[DEBUG] SII Cognitions request URL: ${fullUrl}`);

    const response = await this.makeRequestWithRetry(async () => {
      const token = await this.ensureValidToken();
      return fetch(fullUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          // 注意：GET 请求不包含 Content-Type
        },
        signal,
      });
    });

    console.log(`[DEBUG] SII Cognitions response status: ${response.status}`);
    console.log(`[DEBUG] SII Cognitions response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] SII Cognitions error response:`, errorText);
      console.error(`[DEBUG] SII Cognitions error response:`, errorText);
      throw new Error(
        `SII cognitions API returned status ${response.status}: ${response.statusText}. Response: ${errorText}`,
        `SII cognitions API returned status ${response.status}: ${response.statusText}. Response: ${errorText}`,
      );
    }

    const result = await response.json();

    // 格式化响应结果
    if (!result.items || result.items.length === 0) {
      return {
        llmContent: `No cognitions found with the specified criteria.`,
        returnDisplay: 'No cognitions found.',
      };
    }

    let responseText = `Found ${result.total} cognitions (showing ${result.items.length}):\n\n`;

    result.items.forEach((cognition: any, index: number) => {
      const title =
        cognition.abstract_zh ||
        cognition.question_zh ||
        cognition.abstract_en ||
        cognition.question_en ||
        'Untitled';
      const author = cognition.author_name || 'Unknown';
      const likes = cognition.likes || 0;
      const topics =
        cognition.related_topics?.join(', ') ||
        cognition.primary_topic ||
        'No topics';

      responseText += `${index + 1}. **${title}**\n`;
      responseText += `   Author: ${author} | Likes: ${likes}\n`;
      responseText += `   Topics: ${topics}\n`;
      responseText += `   ID: ${cognition.id}\n`;
      responseText += `   Created: ${cognition.created_at}\n\n`;
    });

    responseText += `\nPagination: Page ${result.page} of ${result.pages} (${result.size} per page)`;

    return {
      llmContent: responseText,
      returnDisplay: `Found ${result.total} cognitions matching the criteria.`,
    };
  }
}
```

### B. Config 类中的工具管理示例（使用 AuthToolManager）

下面是使用仓库中统一实现 `AuthToolManager` 的推荐示例，替代传统在 `Config` 中为每个工具写选择器和刷新逻辑的做法。

```typescript
// 在 Config 类成员处持有 manager 实例
private authToolManager = new AuthToolManager(this);

// 在模块或 Config 初始化阶段注册工具定义（可集中在某个初始化文件中）
this.authToolManager.registerToolDefinition({
  id: 'cognitions',
  toolNames: ['sii_cognitions'],
  toolNames: ['sii_cognitions'],
  createTool: (authType: AuthType | undefined, config: Config) => {
    if (authType === AuthType.USE_SII) {
      console.log(`[DEBUG] Creating SIICognitionsTool instance`);
      return new SIICognitionsTool(config);
    if (authType === AuthType.USE_SII) {
      console.log(`[DEBUG] Creating SIICognitionsTool instance`);
      return new SIICognitionsTool(config);
    }
    return null;
  },
  getToolInfo: (authType) => ({
    name: 'SII Cognitions',
    description: 'Access and search cognitions from SII backend.',
    name: 'SII Cognitions',
    description: 'Access and search cognitions from SII backend.',
  }),
});

// createToolRegistry 示例：委托给 AuthToolManager 注册认证相关工具
async createToolRegistry(): Promise<ToolRegistry> {
  const registry = new ToolRegistry(this);

  // ... 注册其他与认证无关的工具

  const authType = this.getContentGeneratorConfig()?.authType;
  this.authToolManager.registerAllTools(registry, authType);

  await registry.discoverAllTools();
  return registry;
}

// 当认证状态变化时，统一刷新认证相关工具
await this.authToolManager.refreshAllTools(this.toolRegistry);
```

### C. 调试检查清单

开发新工具时，请按照以下清单进行检查：

#### 基础检查

- [ ] 工具类继承自 `BaseTool`
- [ ] 实现了 `validateToolParams` 方法（注意方法名）
- [ ] 实现了 `execute` 方法
- [ ] 参数接口定义完整

#### API 集成检查

- [ ] 查阅了官方 API 文档
- [ ] 参数名称与 API 文档一致
- [ ] 默认值与 API 文档一致
- [ ] 请求方法正确（GET/POST）
- [ ] 请求头设置正确（GET 不要 Content-Type）

#### 认证检查（如果需要）

- [ ] 实现了 token 管理
- [ ] 实现了请求重试机制
- [ ] 添加了工具刷新方法
- [ ] 在 `refreshAuthDependentTools` 中调用

#### 错误处理检查

- [ ] 添加了充分的调试日志
- [ ] 实现了错误处理和用户友好的错误消息
- [ ] 处理了网络错误和 API 错误

#### 集成检查

- [ ] 在 `AuthToolManager` 中注册了工具定义（`registerToolDefinition`），并提供 `toolNames` 与 `createTool` 实现
- [ ] 在 `createToolRegistry` 中委托给 `authToolManager.registerAllTools(registry, authType)` 进行认证相关工具注册
- [ ] 在认证状态变化时调用 `authToolManager.refreshAllTools(registry)`（或通过 Config 的封装函数）以完成统一刷新并更新客户端

#### 测试检查

- [ ] 编写了单元测试
- [ ] 测试了参数验证
- [ ] 测试了成功和失败场景
- [ ] 进行了集成测试

遵循这个检查清单可以确保新工具的质量和稳定性。

## 高级开发实践

### 文件保存最佳实践

基于 YouTube 分析工具的开发经验，以下是文件保存功能的最佳实践：

#### 1. 文件组织结构

**推荐的目录结构**：
```
.sii/
├── youtube-transcripts/     # YouTube 分析结果
├── research-reports/        # 深度研究报告
├── web-content/            # 网页抓取内容
└── cognitions/             # 认知分析结果
```

**实现示例**：
```typescript
private saveAnalysisToFile(content: string, metadata: any): { filePath: string; fileName: string } {
  // 1. 创建规范化的目录结构
  const toolDataDir = path.join(process.cwd(), '.sii', 'your-tool-name');

  // 2. 生成唯一文件名
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const safeFileName = `Analysis_${metadata.id}_${timestamp}`;

  // 3. 处理文件名冲突
  const filePath = this.generateUniqueFilePath(toolDataDir, safeFileName, 'md');

  // 4. 确保目录存在
  if (!fs.existsSync(toolDataDir)) {
    fs.mkdirSync(toolDataDir, { recursive: true });
  }

  // 5. 写入文件
  fs.writeFileSync(filePath, content, 'utf8');

  return { filePath, fileName: path.basename(filePath) };
}
```

#### 2. 文件命名规范

**命名模式**：
- 格式：`{ToolName}_{ContentType}_{UniqueId}_{Timestamp}.{ext}`
- 示例：`YouTube_Analysis_dQw4w9WgXcQ_2025-08-20T10-30-45.md`

**唯一性处理**：
```typescript
private generateUniqueFilePath(baseDir: string, baseName: string, extension: string): string {
  let counter = 0;
  let fileName = `${baseName}.${extension}`;
  let filePath = path.join(baseDir, fileName);

  while (fs.existsSync(filePath)) {
    counter++;
    fileName = `${baseName}(${counter}).${extension}`;
    filePath = path.join(baseDir, fileName);
  }

  return filePath;
}
```

#### 3. Markdown 格式文件结构

**推荐的 Markdown 文件结构**：
```markdown
# {工具名称}分析报告

## 基本信息
- **处理时间**: {ISO时间戳}
- **数据来源**: {来源URL或标识}
- **内容长度**: {统计信息}
- **处理结果**: {结果统计}

## 原始数据
{保持API返回的原始格式，避免过度处理}

## 分析结果
### 结果 1
**标题**: {结果标题}
**内容**: {结果内容}
**元数据**:
```json
{额外的结构化数据}
```
---
```

**实现示例**：
```typescript
private formatMarkdownContent(rawData: string, analysis: any[], metadata: any): string {
  const timestamp = new Date().toISOString();

  let content = `# ${this.displayName}分析报告\n\n`;
  content += `## 基本信息\n\n`;
  content += `- **处理时间**: ${timestamp}\n`;
  content += `- **数据来源**: ${metadata.source}\n`;
  content += `- **内容长度**: ${rawData.length} 字符\n`;
  content += `- **分析结果数量**: ${analysis.length}\n\n`;

  content += `## 原始数据\n\n${rawData}\n\n`;

  if (analysis.length > 0) {
    content += `## 分析结果\n\n`;
    analysis.forEach((item, index) => {
      content += `### 结果 ${index + 1}\n\n`;
      content += `**标题**: ${item.title || 'N/A'}\n\n`;
      content += `**内容**: ${item.content || 'N/A'}\n\n`;

      // 添加额外的元数据
      const extra = { ...item };
      delete extra.title;
      delete extra.content;

      if (Object.keys(extra).length > 0) {
        content += `**元数据**:\n\`\`\`json\n${JSON.stringify(extra, null, 2)}\n\`\`\`\n\n`;
      }

      content += `---\n\n`;
    });
  }

  return content;
}
```

#### 4. 避免重复保存的代码模式

**❌ 错误模式（会导致重复保存）**：
```typescript
async execute(params: ToolParams): Promise<ToolResult> {
  // 第一次保存 - 只有原始数据
  if (rawData) {
    this.saveToFile(rawData, metadata);
  }

  // 处理数据...
  const analysis = await this.processData(rawData);

  // 第二次保存 - 重复保存原始数据
  if (rawData) {
    this.saveToFile(rawData, metadata);
  }

  // 第三次保存 - 尝试添加分析结果
  if (analysis) {
    this.saveToFile(rawData, metadata, analysis); // 又一次重复！
  }
}
```

**✅ 正确模式（单次完整保存）**：
```typescript
async execute(params: ToolParams): Promise<ToolResult> {
  try {
    // 1. 获取所有数据
    const response = await this.callAPI(params);
    const rawData = response.raw_data || '';
    const analysis = response.analysis || [];
    const metadata = {
      source: params.source,
      timestamp: new Date().toISOString(),
      // ... 其他元数据
    };

    // 2. 单次保存完整内容
    let fileInfo = null;
    if (rawData) {
      try {
        const formattedContent = this.formatMarkdownContent(rawData, analysis, metadata);
        fileInfo = this.saveAnalysisToFile(formattedContent, metadata);
      } catch (error) {
        console.warn(`Failed to save analysis: ${getErrorMessage(error)}`);
      }
    }

    // 3. 返回结果
    return this.formatResponse(rawData, analysis, fileInfo);

  } catch (error) {
    return this.handleError(error);
  }
}
```

#### 5. 文件保存错误处理

```typescript
private saveAnalysisToFile(content: string, metadata: any): { filePath: string; fileName: string } {
  try {
    // 验证输入
    if (!content || content.trim().length === 0) {
      throw new Error('Content is empty or invalid');
    }

    // 创建目录
    const toolDataDir = path.join(process.cwd(), '.sii', this.name);
    if (!fs.existsSync(toolDataDir)) {
      fs.mkdirSync(toolDataDir, { recursive: true });
    }

    // 生成文件路径
    const filePath = this.generateUniqueFilePath(toolDataDir, baseName, 'md');

    // 写入文件
    fs.writeFileSync(filePath, content, 'utf8');

    // 验证文件写入成功
    if (!fs.existsSync(filePath)) {
      throw new Error('File was not created successfully');
    }

    return { filePath, fileName: path.basename(filePath) };

  } catch (error) {
    console.error(`Failed to save file: ${getErrorMessage(error)}`);
    throw new Error(`File save failed: ${getErrorMessage(error)}`);
  }
}
```

### 用户确认机制实现

基于 SII 工具的实现经验，以下是用户确认机制的最佳实践：
基于 SII 工具的实现经验，以下是用户确认机制的最佳实践：

#### 1. shouldConfirmExecute 方法实现

**基本结构**：
```typescript
async shouldConfirmExecute(
  params: YourToolParams,
  abortSignal: AbortSignal,
): Promise<ToolCallConfirmationDetails | false> {
  // 1. 检查 ApprovalMode，自动模式跳过确认
  if (this.config.getApprovalMode() === ApprovalMode.AUTO_EDIT) {
    return false;
  }

  // 2. 验证参数
  const validationError = this.validateToolParams(params);
  if (validationError) {
    return false;
  }

  try {
    // 3. 生成确认信息
    const confirmationInfo = this.generateConfirmationInfo(params);

    // 4. 返回确认详情
    const confirmationDetails: ToolInfoConfirmationDetails = {
      type: 'info',
      title: 'Confirm Operation',
      prompt: confirmationInfo.prompt,
      onConfirm: async (outcome: ToolConfirmationOutcome) => {
        // 确认后的处理逻辑（如果需要）
      },
    };

    return confirmationDetails;

  } catch (error) {
    console.error(`Error in shouldConfirmExecute: ${getErrorMessage(error)}`);
    return false;
  }
}
```

#### 2. ApprovalMode 集成

**ApprovalMode 类型说明**：
```typescript
enum ApprovalMode {
  DEFAULT = 'default',      // 每次都显示确认对话框
  AUTO_EDIT = 'autoEdit',   // 自动执行，跳过确认
  YOLO = 'yolo'            // 自动执行所有操作
}
```

**集成示例**：
```typescript
async shouldConfirmExecute(params: YourToolParams): Promise<ToolCallConfirmationDetails | false> {
  const approvalMode = this.config.getApprovalMode();

  // 根据不同模式处理
  switch (approvalMode) {
    case ApprovalMode.AUTO_EDIT:
    case ApprovalMode.YOLO:
      // 自动执行，跳过确认
      return false;

    case ApprovalMode.DEFAULT:
    default:
      // 显示确认对话框
      return this.createConfirmationDetails(params);
  }
}
```

#### 3. 确认对话框信息展示最佳实践

**信息层次结构**：
```typescript
private generateConfirmationInfo(params: YourToolParams): { prompt: string } {
  const lines = [
    `${this.displayName} - 操作确认`,
    '',
    '即将执行以下操作：',
    `• 数据源: ${params.source}`,
    `• 操作类型: ${this.getOperationType(params)}`,
    '',
    '文件保存信息：',
    `• 保存位置: ${this.getFilePath(params)}`,
    `• 文件格式: Markdown (.md)`,
    `• 预估大小: ${this.estimateFileSize(params)}`,
    '',
    '是否继续执行此操作？'
  ];

  return { prompt: lines.join('\n') };
}
```

**具体实现示例（基于 YouTube 工具）**：
```typescript
async shouldConfirmExecute(
  params: YoutubeAnalyseToolParams,
  abortSignal: AbortSignal,
): Promise<ToolCallConfirmationDetails | false> {
  // 跳过自动模式
  if (this.config.getApprovalMode() === ApprovalMode.AUTO_EDIT) {
    return false;
  }

  const validationError = this.validateToolParams(params);
  if (validationError) {
    return false;
  }

  try {
    // 生成文件信息用于确认
    const videoId = this.extractVideoId(params.video_url);
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const fileName = `YouTube_Analysis_${videoId}_${timestamp}.md`;
    const filePath = path.join('.sii', 'youtube-transcripts', fileName);

    const confirmationDetails: ToolInfoConfirmationDetails = {
      type: 'info',
      title: 'Confirm YouTube Video Analysis',
      prompt: `分析 YouTube 视频并保存转录文件？

视频信息：
• 视频 URL: ${params.video_url}
• 视频 ID: ${videoId}

文件保存：
• 文件名: ${fileName}
• 保存路径: ${filePath}
• 文件格式: Markdown 格式，包含转录和认知分析

是否继续执行分析？`,
      onConfirm: async (outcome: ToolConfirmationOutcome) => {
        // 确认后的处理（如果需要）
      },
    };

    return confirmationDetails;
  } catch (error) {
    console.error(`Error in shouldConfirmExecute: ${getErrorMessage(error)}`);
    return false;
  }
}
```

#### 4. 确认机制的测试

**测试用例结构**：
```typescript
describe('shouldConfirmExecute', () => {
  it('should return false for auto edit mode', async () => {
    const mockConfigAutoEdit = {
      getApprovalMode: vi.fn().mockReturnValue(ApprovalMode.AUTO_EDIT),
      // ... 其他配置
    } as unknown as Config;

    const tool = new YourTool(mockConfigAutoEdit);
    const result = await tool.shouldConfirmExecute(validParams, signal);
    expect(result).toBe(false);
  });

  it('should return false for invalid parameters', async () => {
    const tool = new YourTool(mockConfig);
    const result = await tool.shouldConfirmExecute(invalidParams, signal);
    expect(result).toBe(false);
  });

  it('should return confirmation details for valid parameters', async () => {
    const tool = new YourTool(mockConfig);
    const result = await tool.shouldConfirmExecute(validParams, signal);

    expect(result).not.toBe(false);
    if (result !== false) {
      expect(result.type).toBe('info');
      expect(result.title).toContain('Confirm');
      expect((result as any).prompt).toContain('expected content');
    }
  });
});
```

#### 5. 参考实现模式

**参考 sii-deep-research.ts 的实现**：
**参考 sii-deep-research.ts 的实现**：
```typescript
// 从 sii-deep-research.ts 学习的模式
async shouldConfirmExecute(params: SIIDeepResearchToolParams): Promise<ToolCallConfirmationDetails | false> {
// 从 sii-deep-research.ts 学习的模式
async shouldConfirmExecute(params: SIIDeepResearchToolParams): Promise<ToolCallConfirmationDetails | false> {
  if (this.config.getApprovalMode() === ApprovalMode.AUTO_EDIT) {
    return false;
  }

  const validationError = this.validateToolParams(params);
  if (validationError) {
    return false;
  }

  // 根据操作类型生成不同的确认信息
  if (params.action === 'save_results') {
    return {
      type: 'info',
      title: 'Confirm Save Research Results',
      prompt: `Save research results to local file?

Query: ${params.query}
File: research_results_${Date.now()}.md
Location: .sii/research-reports/

This will create a new file with the research findings.`,
      onConfirm: async (outcome: ToolConfirmationOutcome) => {
        // 处理确认结果
      },
    };
  }

  // 其他操作类型的确认逻辑...
  return false;
}
```

### 工具开发流程改进

基于 YouTube 分析工具的完整开发经历，以下是改进的开发流程：

#### 1. 问题分析到解决方案的完整流程

**第一阶段：需求分析和问题识别**
```
1. 明确工具功能需求
   ├── API 调用需求
   ├── 数据处理需求
   ├── 文件保存需求
   └── 用户交互需求

2. 识别潜在问题
   ├── 重复操作风险
   ├── 数据格式兼容性
   ├── 文件冲突处理
   └── 错误处理策略
```

**第二阶段：技术方案设计**
```typescript
// 设计阶段的关键决策记录
interface ToolDesignDecisions {
  // API 集成策略
  apiIntegration: {
    endpoint: string;
    authentication: 'SII' | 'API_KEY' | 'NONE';
    authentication: 'SII' | 'API_KEY' | 'NONE';
    retryStrategy: boolean;
    errorHandling: 'graceful' | 'strict';
  };

  // 数据处理策略
  dataProcessing: {
    preserveOriginalFormat: boolean;
    additionalFormatting: string[];
    validationRules: string[];
  };

  // 文件保存策略
  fileSaving: {
    directory: string;
    format: 'txt' | 'md' | 'json';
    namingPattern: string;
    conflictResolution: 'overwrite' | 'increment' | 'timestamp';
  };

  // 用户交互策略
  userInteraction: {
    confirmationRequired: boolean;
    approvalModeSupport: boolean;
    progressFeedback: boolean;
  };
}
```

**第三阶段：迭代开发和问题解决**
```
开发迭代循环：
1. 实现基础功能
2. 编写测试用例
3. 发现问题
4. 分析根本原因
5. 设计解决方案
6. 实施修复
7. 验证修复效果
8. 更新文档
```

#### 2. API 响应数据的格式化和保存

**数据处理管道设计**：
```typescript
class DataProcessingPipeline {
  // 1. 原始数据验证
  private validateRawData(data: any): boolean {
    return data && typeof data === 'object' && data.status === 'success';
  }

  // 2. 数据提取和清理
  private extractData(response: any): ProcessedData {
    return {
      primary: response.raw_transcript || '',
      secondary: response.cognitions || [],
      metadata: {
        source: response.video_url,
        length: response.transcript_length,
        sessionIds: {
          engineer: response.engineer_session_id,
          conversation: response.conversation_session_id,
        },
        timestamp: new Date().toISOString(),
      },
    };
  }

  // 3. 格式化处理
  private formatForSaving(data: ProcessedData): string {
    // 保持原始格式的完整性
    // 添加结构化的元数据
    // 应用一致的 Markdown 格式
    return this.generateMarkdownContent(data);
  }

  // 4. 保存处理
  private saveProcessedData(content: string, metadata: any): SaveResult {
    // 单次保存，避免重复
    // 处理文件名冲突
    // 提供详细的保存结果
    return this.saveToFile(content, metadata);
  }
}
```

**实际实现示例**：
```typescript
async execute(params: ToolParams): Promise<ToolResult> {
  try {
    // 1. API 调用
    const response = await this.callAPI(params);

    // 2. 数据验证
    if (!this.validateResponse(response)) {
      throw new Error('Invalid API response');
    }

    // 3. 数据提取
    const extractedData = this.extractResponseData(response);

    // 4. 格式化处理
    const formattedContent = this.formatContentForSaving(extractedData);

    // 5. 单次保存（关键：避免重复保存）
    let fileInfo = null;
    if (formattedContent) {
      fileInfo = this.saveAnalysisFile(formattedContent, extractedData.metadata);
    }

    // 6. 生成用户反馈
    return this.generateSuccessResponse(extractedData, fileInfo);

  } catch (error) {
    return this.generateErrorResponse(error);
  }
}
```

#### 3. 测试用例的编写和验证策略

**测试金字塔结构**：
```
单元测试 (70%)
├── 参数验证测试
├── 数据处理测试
├── 文件操作测试
└── 错误处理测试

集成测试 (20%)
├── API 调用测试
├── 端到端流程测试
└── 文件系统集成测试

端到端测试 (10%)
├── 完整用户场景测试
└── 性能和稳定性测试
```

**关键测试用例模板**：
```typescript
describe('YourTool', () => {
  // 1. 参数验证测试
  describe('validateToolParams', () => {
    it('should reject invalid parameters', () => {
      // 测试各种无效输入
    });

    it('should accept valid parameters', () => {
      // 测试有效输入
    });
  });

  // 2. 确认机制测试
  describe('shouldConfirmExecute', () => {
    it('should respect ApprovalMode settings', () => {
      // 测试不同的批准模式
    });

    it('should generate appropriate confirmation details', () => {
      // 测试确认信息的生成
    });
  });

  // 3. 核心功能测试
  describe('execute', () => {
    it('should handle successful API responses', () => {
      // 模拟成功的 API 响应
    });

    it('should handle API errors gracefully', () => {
      // 模拟 API 错误
    });

    it('should save files correctly', () => {
      // 测试文件保存功能
    });

    it('should avoid duplicate file saves', () => {
      // 关键：测试不会重复保存文件
    });
  });

  // 4. 文件操作测试
  describe('file operations', () => {
    it('should generate unique file names', () => {
      // 测试文件名唯一性
    });

    it('should create proper directory structure', () => {
      // 测试目录创建
    });

    it('should handle file system errors', () => {
      // 测试文件系统错误处理
    });
  });
});
```

#### 4. 文档同步更新的重要性

**文档更新检查清单**：
```
□ 工具功能描述更新
□ 参数说明更新
□ 输出格式说明更新
□ 错误处理说明更新
□ 使用示例更新
□ 最佳实践补充
□ 已知问题和解决方案
□ 版本更新日志
```

**文档结构模板**：
```markdown
# 工具名称

## 概述
- 功能描述
- 使用场景
- 依赖要求

## 功能特性
- 核心功能列表
- 新增功能说明
- 改进内容

## 使用方法
- 基本用法
- 参数说明
- 输出格式

## 文件保存
- 保存位置
- 文件格式
- 命名规则

## 错误处理
- 常见错误
- 解决方案
- 故障排除

## 开发说明
- 实现细节
- 设计决策
- 已知限制

## 更新日志
- 版本历史
- 问题修复
- 功能改进
```

**文档维护最佳实践**：
```typescript
// 在代码中添加文档注释
/**
 * YouTube 分析工具
 *
 * 功能：分析 YouTube 视频，提取转录和认知分析
 * 文件保存：.sii/youtube-transcripts/ 目录，Markdown 格式
 * 确认机制：支持 ApprovalMode 设置
 *
 * 重要改进：
 * - v1.1.0: 修复重复文件保存问题
 * - v1.1.0: 改进 Markdown 格式化
 * - v1.1.0: 优化用户确认体验
 *
 * @example
 * const tool = new YoutubeAnalyseTool(config);
 * const result = await tool.execute({
 *   video_url: 'https://www.youtube.com/watch?v=VIDEO_ID'
 * });
 */
```

### 常见问题和解决方案

基于实际开发经验，以下是工具开发中的常见问题和经过验证的解决方案：

#### 1. 重复文件保存问题

**问题表现**：
- 同一操作生成多个文件
- 文件名带有 `(1)`, `(2)` 等后缀
- 前几个文件内容不完整，最后一个文件才包含完整数据

**根本原因分析**：
```typescript
// ❌ 问题代码模式
async execute(params: ToolParams): Promise<ToolResult> {
  // 第一次保存 - 只有部分数据
  if (rawData) {
    this.saveToFile(rawData, metadata);  // 保存 1
  }

  // 处理更多数据...
  const processedData = await this.processData(rawData);

  // 第二次保存 - 重复保存原始数据
  if (rawData) {
    this.saveToFile(rawData, metadata);  // 保存 2
  }

  // 第三次保存 - 尝试保存完整数据
  if (processedData) {
    this.saveToFile(rawData, metadata, processedData);  // 保存 3
  }
}
```

**解决方案**：
```typescript
// ✅ 正确的实现模式
async execute(params: ToolParams): Promise<ToolResult> {
  try {
    // 1. 收集所有需要的数据
    const response = await this.callAPI(params);
    const rawData = response.raw_data || '';
    const processedData = response.processed_data || [];
    const metadata = this.extractMetadata(response, params);

    // 2. 单次保存完整内容
    let fileInfo = null;
    if (rawData) {
      const completeContent = this.formatCompleteContent(rawData, processedData, metadata);
      fileInfo = this.saveAnalysisFile(completeContent, metadata);
    }

    // 3. 返回结果
    return this.formatResponse(rawData, processedData, fileInfo);

  } catch (error) {
    return this.handleError(error);
  }
}
```

**预防措施**：
- 在 `execute` 方法中只调用一次文件保存
- 确保保存时包含所有必要的数据
- 使用明确的数据收集和保存分离

#### 2. 文件格式优化的考虑因素

**问题：如何选择合适的文件格式**

**决策矩阵**：
```
格式选择考虑因素：
├── 内容类型
│   ├── 纯文本 → .txt
│   ├── 结构化数据 → .json
│   ├── 混合内容 → .md (推荐)
│   └── 表格数据 → .csv 或 .md
├── 可读性要求
│   ├── 人类阅读 → .md (推荐)
│   ├── 机器处理 → .json
│   └── 通用兼容 → .txt
├── 后续处理需求
│   ├── 需要格式化 → .md
│   ├── 需要解析 → .json
│   └── 简单存储 → .txt
```

**Markdown 格式的优势**：
```markdown
# 结构化标题
## 清晰的层次结构
### 便于导航和阅读

**重要信息突出显示**
*斜体强调*

- 列表项目
- 易于扫描

```代码块```
支持语法高亮

| 表格 | 支持 |
|------|------|
| 数据 | 展示 |

> 引用块
> 突出重要内容
```

**实现建议**：
```typescript
private determineFileFormat(contentType: string, userPreference?: string): string {
  // 优先级：用户偏好 > 内容类型 > 默认值
  if (userPreference && this.isValidFormat(userPreference)) {
    return userPreference;
  }

  switch (contentType) {
    case 'structured_analysis':
      return 'md';  // 推荐用于分析报告
    case 'raw_data':
      return 'json'; // 推荐用于原始数据
    case 'simple_text':
      return 'txt';  // 推荐用于简单文本
    default:
      return 'md';   // 默认推荐 Markdown
  }
}
```

#### 3. API 原始数据格式完整性保持

**问题：如何在处理数据时保持原始格式的完整性**

**最佳实践**：
```typescript
class DataIntegrityManager {
  // 1. 原始数据保护
  private preserveOriginalData(apiResponse: any): {
    original: any;
    processed: any;
  } {
    // 深拷贝原始数据，避免意外修改
    const original = JSON.parse(JSON.stringify(apiResponse));

    // 创建处理版本
    const processed = this.processData(apiResponse);

    return { original, processed };
  }

  // 2. 格式验证
  private validateDataFormat(data: any, expectedFormat: string): boolean {
    switch (expectedFormat) {
      case 'markdown':
        return this.isValidMarkdown(data);
      case 'json':
        return this.isValidJSON(data);
      case 'table':
        return this.isValidTable(data);
      default:
        return true; // 默认接受任何格式
    }
  }

  // 3. 安全的格式转换
  private safeFormatConversion(data: string, fromFormat: string, toFormat: string): string {
    try {
      // 如果格式相同，直接返回
      if (fromFormat === toFormat) {
        return data;
      }

      // 验证源格式
      if (!this.validateDataFormat(data, fromFormat)) {
        console.warn(`Invalid source format: ${fromFormat}`);
        return data; // 返回原始数据
      }

      // 执行转换
      return this.convertFormat(data, fromFormat, toFormat);

    } catch (error) {
      console.error(`Format conversion failed: ${error}`);
      return data; // 转换失败时返回原始数据
    }
  }
}
```

**YouTube 工具的实际应用**：
```typescript
private formatCompleteContent(transcript: string, cognitions: any[], metadata: any): string {
  // 1. 保持转录的原始 Markdown 格式
  const originalTranscript = transcript; // 不做任何修改

  // 2. 只对认知分析部分进行格式化
  const formattedCognitions = this.formatCognitionsAsMarkdown(cognitions);

  // 3. 组合内容，保持原始部分的完整性
  return `# YouTube视频分析报告

## 基本信息
${this.formatMetadata(metadata)}

## 视频转录
${originalTranscript}

## 认知分析
${formattedCognitions}`;
}
```

#### 4. 错误处理和恢复策略

**分层错误处理**：
```typescript
class ErrorHandlingStrategy {
  // 1. 参数验证错误
  private handleValidationError(error: string): ToolResult {
    return {
      llmContent: `❌ **参数验证失败**\n\n错误: ${error}`,
      returnDisplay: 'Parameter validation failed',
    };
  }

  // 2. API 调用错误
  private handleAPIError(error: any, params: any): ToolResult {
    const errorMessage = this.extractErrorMessage(error);

    return {
      llmContent: `❌ **API 调用失败**\n\n错误信息: ${errorMessage}\n参数: ${JSON.stringify(params, null, 2)}`,
      returnDisplay: 'API call failed',
    };
  }

  // 3. 文件保存错误
  private handleFileSaveError(error: any, content: string): ToolResult {
    // 尝试保存到临时位置
    const tempFile = this.saveToTempLocation(content);

    return {
      llmContent: `⚠️ **文件保存失败**\n\n错误: ${error.message}\n\n内容已保存到临时位置: ${tempFile}`,
      returnDisplay: 'File save failed, content saved to temp location',
    };
  }

  // 4. 通用错误处理
  private handleGenericError(error: any): ToolResult {
    console.error('Unexpected error:', error);

    return {
      llmContent: `❌ **操作失败**\n\n发生了意外错误，请检查日志获取详细信息。`,
      returnDisplay: 'Operation failed due to unexpected error',
    };
  }
}
```

#### 5. 性能优化建议

**文件操作优化**：
```typescript
class PerformanceOptimizer {
  // 1. 批量文件操作
  private async batchFileOperations(operations: FileOperation[]): Promise<void> {
    // 避免频繁的文件系统调用
    const directories = new Set(operations.map(op => path.dirname(op.filePath)));

    // 批量创建目录
    for (const dir of directories) {
      await fs.promises.mkdir(dir, { recursive: true });
    }

    // 并行写入文件
    await Promise.all(operations.map(op =>
      fs.promises.writeFile(op.filePath, op.content, 'utf8')
    ));
  }

  // 2. 内存使用优化
  private processLargeContent(content: string): string {
    // 对于大文件，使用流式处理
    if (content.length > 10 * 1024 * 1024) { // 10MB
      return this.streamProcessContent(content);
    }

    return this.standardProcessContent(content);
  }

  // 3. 缓存机制
  private cache = new Map<string, any>();

  private getCachedResult(key: string, generator: () => any): any {
    if (this.cache.has(key)) {
      return this.cache.get(key);
    }

    const result = generator();
    this.cache.set(key, result);
    return result;
  }
}
```

这些最佳实践和解决方案基于 YouTube 分析工具的实际开发经验，可以帮助开发者避免常见陷阱，提高工具的质量和用户体验。

---

## 总结

通过 YouTube 分析工具的开发经历，我们学到了以下关键经验：

1. **预防胜于治疗**：在设计阶段就考虑潜在问题，比后期修复更有效
2. **单一职责原则**：每个方法应该只做一件事，避免复杂的多重操作
3. **数据完整性**：保持 API 原始数据的完整性，避免不必要的格式转换
4. **用户体验优先**：提供清晰的确认信息和错误反馈
5. **测试驱动开发**：完善的测试用例能够及早发现问题
6. **文档同步更新**：代码变更必须同步更新文档

这些实践不仅适用于 SII CLI 工具开发，也是通用的软件开发最佳实践。
