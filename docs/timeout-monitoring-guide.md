# 通用超时监控系统使用指南

## 概述

SII CLI 现在提供了一个通用的超时监控系统，用于管理长时间运行的工具操作。该系统提供了友好的用户交互、进度报告和优雅的超时处理。

## 核心特性

### ✅ **已实施的功能**

1. **全局超时配置**
   - 3分钟信息性警告
   - 10分钟用户交互询问（可配置）
   - 无硬性最大超时限制
   - 环境变量支持
   - 自动检测交互式环境

2. **智能用户交互**
   - 友好的信息性警告（3分钟）
   - 非阻塞式用户询问（10分钟）
   - 工具在用户决策期间继续运行
   - 用户选择（继续/中断）
   - 自动适应非交互式环境

3. **优雅的错误处理**
   - AbortSignal 支持
   - 优雅关闭机制
   - 详细的错误信息
   - 正确的键盘中断指导（Esc键）

## 环境变量配置

```bash
# 警告阈值（毫秒）- 默认3分钟
export SII_TIMEOUT_WARNING_THRESHOLD=180000

# 用户交互询问阈值（毫秒）- 默认10分钟
export SII_TIMEOUT_USER_INTERACTION=600000

# 用户交互询问间隔（毫秒）- 默认10分钟
export SII_TIMEOUT_USER_INTERACTION_INTERVAL=600000

# 进度报告间隔（毫秒）- 默认30秒
export SII_TIMEOUT_PROGRESS_INTERVAL=30000

# 禁用进度报告
export SII_TIMEOUT_PROGRESS=false

# 禁用用户交互（自动化环境）
export SII_TIMEOUT_INTERACTIVE=false

# 优雅关闭超时（毫秒）- 默认5秒
export SII_TIMEOUT_GRACEFUL=5000
```

## 工具开发者使用指南

### 基本用法

```typescript
import { BaseTool } from './tools.js';

class MyLongRunningTool extends BaseTool<MyParams, MyResult> {
  async execute(params: MyParams, signal: AbortSignal): Promise<ToolResult> {
    // 使用超时监控包装长时间运行的操作
    const result = await this.executeWithTimeout(
      async (timeoutSignal) => {
        return await this.performLongOperation(params, timeoutSignal);
      },
      {
        toolName: 'MyTool',
        operationDescription: 'Processing large dataset',
        // 可选：自定义超时配置
        timeoutConfig: {
          warningThreshold: 5 * 60 * 1000, // 5分钟警告
          userInteractionThreshold: 20 * 60 * 1000, // 20分钟用户交互询问
          userInteractionInterval: 15 * 60 * 1000, // 15分钟后续询问间隔
        },
        signal, // 传递原始信号
      }
    );

    return { llmContent: result, returnDisplay: result };
  }

  private async performLongOperation(
    params: MyParams, 
    signal: AbortSignal
  ): Promise<string> {
    // 你的长时间运行逻辑
    // 确保定期检查 signal.aborted
    for (let i = 0; i < 1000000; i++) {
      if (signal.aborted) {
        throw new Error('Operation was aborted');
      }
      // 执行工作...
    }
    return 'Operation completed';
  }
}
```

### 高级配置

```typescript
// 自定义用户交互处理器
import { UserInteractionHandler, UserResponse } from './timeout-monitor.js';

class CustomInteractionHandler implements UserInteractionHandler {
  showWarning(data: TimeoutEventData): void {
    // 自定义警告逻辑
    console.log(`Custom warning for ${data.toolName}`);
  }

  showProgress(data: TimeoutEventData): void {
    // 自定义进度显示
    console.log(`Custom progress: ${data.elapsedTime}ms`);
  }

  async showUserInteraction(data: TimeoutEventData): Promise<UserResponse> {
    // 自定义用户交互处理
    console.log(`Custom user interaction for ${data.toolName}`);
    return UserResponse.CONTINUE;
  }
}

// 在工具中使用自定义处理器
const result = await this.executeWithTimeout(
  operation,
  {
    userInteractionHandler: new CustomInteractionHandler(),
    timeoutConfig: {
      warningThreshold: 2 * 60 * 1000,
      userInteractionThreshold: 15 * 60 * 1000,
      userInteractionInterval: 10 * 60 * 1000,
    },
  }
);
```

## 用户体验

### 信息性警告示例（3分钟）

```
⏱️  Tool running for 3m15s, press Esc to interrupt
```

### 用户交互询问示例（10分钟）

SII会显示一个确认对话框：

```
┌─ Long Running Operation ─────────────────────────────────┐
│                                                          │
│ SearchText has been running for 10 minutes.             │
│                                                          │
│ The tool continues running in the background.           │
│ Would you like to continue or stop the operation?       │
│                                                          │
│ ○ Yes, allow once                                        │
│ ○ No (esc)                                               │
│                                                          │
└──────────────────────────────────────────────────────────┘
```

### 进度报告示例

```
⏳ SearchText running... 4m30s
```

## 最佳实践

### 1. 工具设计原则

- **始终支持 AbortSignal**：确保操作可以被优雅中断
- **定期检查中断信号**：在长循环中定期检查 `signal.aborted`
- **提供有意义的操作描述**：帮助用户理解正在进行的操作
- **合理设置超时阈值**：根据操作特性调整警告和最大超时时间

### 2. 性能优化

- **避免不必要的超时监控**：只对真正长时间运行的操作使用
- **合理的进度报告间隔**：避免过于频繁的进度更新
- **优雅的资源清理**：确保在中断时正确清理资源

### 3. 用户体验

- **清晰的操作描述**：让用户知道工具在做什么
- **有用的优化建议**：在警告中提供改进建议
- **一致的交互模式**：所有工具使用相同的超时交互模式

## 故障排除

### 常见问题

1. **超时监控不工作**
   - 检查是否正确调用了 `executeWithTimeout`
   - 确认环境变量配置正确

2. **用户交互不显示**
   - 检查 `SII_TIMEOUT_INTERACTIVE` 环境变量
   - 确认运行在交互式终端中

3. **操作无法中断**
   - 确保在长循环中检查 `signal.aborted`
   - 验证 AbortSignal 正确传递

### 调试技巧

```bash
# 启用详细日志
export DEBUG=sii:timeout

# 测试超时配置
export SII_TIMEOUT_WARNING_THRESHOLD=10000  # 10秒警告
export SII_TIMEOUT_MAX=30000                # 30秒最大超时
```

## 向后兼容性

- 现有工具无需修改即可正常运行
- 超时监控是可选功能，不影响现有功能
- 所有配置都有合理的默认值

## 未来扩展

计划中的功能：
- 图形化进度界面
- 更智能的超时预测
- 操作历史和性能分析
- 自定义超时策略
