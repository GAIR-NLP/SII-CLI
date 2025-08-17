# SII CLI 工具开发指南

## 概述

本指南基于 DAIR cognitions 工具的完整开发和修复经历，提供了在 SII CLI 中开发新工具的最佳实践、常见问题解决方案和标准化流程。

## 目录

1. [工具开发流程](#工具开发流程)
2. [常见问题和解决方案](#常见问题和解决方案)
3. [开发最佳实践](#开发最佳实践)
4. [代码示例](#代码示例)
5. [注意事项](#注意事项)

## 工具开发流程

### 1. 需求分析和设计

#### 1.1 API 文档研究

- **必须首先查阅官方 API 文档**
- 确认 API 端点、参数、请求方法和响应格式
- 注意参数命名约定（如 `skip` vs `page`）
- 确认默认值和限制条件

#### 1.2 工具类型确定

- 确定是否需要认证（如 DAIR 工具需要 Bearer Token）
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

#### 4.1 在 Config 类中添加选择器方法

```typescript
private selectYourTool(authType?: AuthType): YourTool | null {
  if (authType === AuthType.USE_DAIR) {
    return new YourTool(this);
  }
  return null;
}
```

#### 4.2 在 createToolRegistry 中注册

```typescript
const yourTool = this.selectYourTool(authType);
if (yourTool) {
  registry.registerTool(yourTool);
}
```

#### 4.3 添加刷新方法（如果需要认证）

```typescript
private async refreshYourTools(): Promise<void> {
  if (!this.toolRegistry) {
    return;
  }

  // 移除现有工具
  const toolName = 'your_tool_name';
  if (this.toolRegistry.getTool(toolName)) {
    this.toolRegistry.unregisterTool(toolName);
  }

  // 重新注册工具
  const authType = this.getContentGeneratorConfig()?.authType;
  const yourTool = this.selectYourTool(authType);
  if (yourTool) {
    this.toolRegistry.registerTool(yourTool);
  }

  // 更新客户端
  if (this.geminiClient) {
    await this.geminiClient.setTools();
  }
}
```

#### 4.4 在 refreshAuthDependentTools 中调用

```typescript
private async refreshAuthDependentTools(): Promise<void> {
  await this.refreshSearchTools();
  await this.refreshWebFetchTools();
  await this.refreshCognitionsTools();
  await this.refreshYourTools(); // 添加新工具的刷新
}
```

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
[DEBUG] AuthType does not match USE_DAIR, returning null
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
DAIR API returned status 400: BAD REQUEST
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

```typescript
export class YourTool extends BaseTool<YourToolParams, YourToolResult> {
  static readonly Name: string = 'tool_name';
  private baseUrl: string;
  private token: string | null = null;

  constructor(private readonly config: Config) { ... }

  validateToolParams(params: YourToolParams): string | null { ... }
  getDescription(params: YourToolParams): string { ... }
  async execute(params: YourToolParams, signal: AbortSignal): Promise<YourToolResult> { ... }

  // 私有辅助方法
  private async ensureValidToken(): Promise<string> { ... }
  private async makeRequestWithRetry(): Promise<Response> { ... }
}
```

### 2. 认证管理

#### 2.1 Token 管理模式

```typescript
private async ensureValidToken(forceRefresh: boolean = false): Promise<string> {
  if (forceRefresh) {
    this.token = null;
    delete process.env.SII_DAIR_TOKEN;
  }

  if (this.token && !forceRefresh) {
    return this.token;
  }

  const envToken = process.env.SII_DAIR_TOKEN;
  if (envToken && !forceRefresh) {
    this.token = envToken;
    return envToken;
  }

  // 获取新 token 的逻辑
  return await this.acquireNewToken();
}
```

#### 2.2 请求重试模式

```typescript
private async makeRequestWithRetry(requestFn: () => Promise<Response>): Promise<Response> {
  let response = await requestFn();

  if (response.status === 401) {
    console.log('🔄 Token expired, refreshing...');
    await this.ensureValidToken(true);
    response = await requestFn();

    if (response.status === 401) {
      throw new Error('Authentication failed even after token refresh.');
    }
  }

  return response;
}
```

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

### A. 完整的 DAIR Cognitions 工具实现示例

```typescript
export class DAIRCognitionsTool extends BaseTool<
  DAIRCognitionsToolParams,
  ToolResult
> {
  static readonly Name: string = 'dair_cognitions';
  private dairBaseUrl: string;
  private dairToken: string | null = null;

  constructor(private readonly config: Config) {
    super(
      DAIRCognitionsTool.Name,
      'DAIRCognitions',
      'Access and search cognitions from DAIR backend. Only available when authenticated with DAIR.',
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

    this.dairBaseUrl =
      process.env.SII_DAIR_BASE_URL || 'http://www.opensii.ai:8001';
    this.dairToken = null;
  }

  validateToolParams(params: DAIRCognitionsToolParams): string | null {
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
    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      return 'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.';
    }

    return null;
  }

  async execute(
    params: DAIRCognitionsToolParams,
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
      const errorMessage = `Error during DAIR cognitions ${params.action}: ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error accessing DAIR cognitions.`,
      };
    }
  }

  private async getCognitionsList(
    params: DAIRCognitionsToolParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const cognitionsUrl = `${this.dairBaseUrl}/engineer/cognitions`;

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
    console.log(`[DEBUG] DAIR Cognitions request URL: ${fullUrl}`);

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

    console.log(`[DEBUG] DAIR Cognitions response status: ${response.status}`);

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      console.error(`[DEBUG] DAIR Cognitions error response:`, errorText);
      throw new Error(
        `DAIR cognitions API returned status ${response.status}: ${response.statusText}. Response: ${errorText}`,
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

  private async ensureValidToken(
    forceRefresh: boolean = false,
  ): Promise<string> {
    if (forceRefresh) {
      this.dairToken = null;
      delete process.env.SII_DAIR_TOKEN;
    }

    if (this.dairToken && !forceRefresh) {
      return this.dairToken;
    }

    const envToken = process.env.SII_DAIR_TOKEN;
    if (envToken && !forceRefresh) {
      this.dairToken = envToken;
      return envToken;
    }

    const username = process.env.SII_DAIR_USERNAME;
    const password = process.env.SII_DAIR_PASSWORD;

    if (!username || !password) {
      throw new Error(
        'DAIR credentials not found. Please set SII_DAIR_USERNAME and SII_DAIR_PASSWORD environment variables.',
      );
    }

    console.log('🔐 Authenticating with DAIR service...');

    const response = await fetch(`${this.dairBaseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: `username=${encodeURIComponent(username)}&password=${encodeURIComponent(password)}`,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => 'No response body');
      throw new Error(
        `Failed to authenticate with DAIR (${response.status}): ${errorText}. Please check your credentials.`,
      );
    }

    const data = await response.json();
    const token = data.access_token;

    if (!token) {
      throw new Error(
        'Failed to get access token from DAIR authentication response.',
      );
    }

    console.log('✅ DAIR authentication successful');

    this.dairToken = token;
    process.env.SII_DAIR_TOKEN = token;

    return token;
  }

  private async makeRequestWithRetry(
    requestFn: () => Promise<Response>,
  ): Promise<Response> {
    let response: Response;

    try {
      response = await requestFn();
    } catch (error: any) {
      console.error('DAIR request failed:', error);
      throw new Error(`DAIR request failed: ${getErrorMessage(error)}`);
    }

    if (response.status === 401) {
      console.log('🔄 DAIR token expired, refreshing...');

      try {
        await this.ensureValidToken(true);
        response = await requestFn();

        if (response.status === 401) {
          throw new Error(
            'DAIR authentication failed even after token refresh. Please check your credentials.',
          );
        }
      } catch (retryError: any) {
        console.error('DAIR token refresh failed:', retryError);
        throw new Error(
          `DAIR authentication failed after token refresh: ${getErrorMessage(retryError)}`,
        );
      }
    }

    return response;
  }
}
```

### B. Config 类中的工具管理示例

```typescript
// 在 Config 类中添加工具选择器
private selectCognitionsTool(authType?: AuthType): DAIRCognitionsTool | null {
  console.log(`[DEBUG] selectCognitionsTool called with authType: ${authType}`);

  if (authType === AuthType.USE_DAIR) {
    console.log(`[DEBUG] Creating DAIRCognitionsTool instance`);
    return new DAIRCognitionsTool(this);
  }

  console.log(`[DEBUG] AuthType does not match USE_DAIR, returning null`);
  return null;
}

// 添加工具刷新方法
private async refreshCognitionsTools(): Promise<void> {
  if (!this.toolRegistry) {
    return;
  }

  const cognitionsToolName = 'dair_cognitions';
  if (this.toolRegistry.getTool(cognitionsToolName)) {
    this.toolRegistry.unregisterTool(cognitionsToolName);
  }

  const authType = this.getContentGeneratorConfig()?.authType;
  const cognitionsTool = this.selectCognitionsTool(authType);

  if (cognitionsTool) {
    console.log(`[DEBUG] Registering cognitions tool: ${cognitionsTool.name}`);
    this.toolRegistry.registerTool(cognitionsTool);
  }

  if (this.geminiClient) {
    await this.geminiClient.setTools();
  }
}

// 在 refreshAuthDependentTools 中调用
private async refreshAuthDependentTools(): Promise<void> {
  await this.refreshSearchTools();
  await this.refreshWebFetchTools();
  await this.refreshCognitionsTools(); // 添加这行
}

// 在 createToolRegistry 中注册
async createToolRegistry(): Promise<ToolRegistry> {
  const registry = new ToolRegistry(this);

  // ... 注册其他工具

  const authType = this.getContentGeneratorConfig()?.authType;

  // DAIR cognitions tool (only available with DAIR authentication)
  const cognitionsTool = this.selectCognitionsTool(authType);
  if (cognitionsTool) {
    console.log(`[DEBUG] Registering cognitions tool: ${cognitionsTool.name}`);
    registry.registerTool(cognitionsTool);
  }

  await registry.discoverAllTools();
  return registry;
}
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

- [ ] 在 Config 类中添加了选择器方法
- [ ] 在 `createToolRegistry` 中注册
- [ ] 如果需要认证，添加了刷新逻辑

#### 测试检查

- [ ] 编写了单元测试
- [ ] 测试了参数验证
- [ ] 测试了成功和失败场景
- [ ] 进行了集成测试

遵循这个检查清单可以确保新工具的质量和稳定性。
