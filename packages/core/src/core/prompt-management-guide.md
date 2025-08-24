# SII CLI 提示管理系统完整指南

## 🎯 概述

SII CLI的提示管理系统提供了一个强大、灵活且模块化的解决方案，用于管理主代理和子代理的系统提示。本指南将帮助你充分利用这个系统的所有功能。

## 🏗️ 系统架构

### 核心组件

1. **PromptManager**: 中央管理器，负责组件注册和组合
2. **PromptComponent**: 可重用的提示片段
3. **PromptComposition**: 预定义的组件组合模板
4. **Context System**: 动态内容注入机制

### 模块化设计

```
提示系统
├── 核心组件 (Core Components)
│   ├── system-introduction
│   ├── core-mandates
│   ├── security-rules
│   └── final-reminder
├── 主代理组件 (Main Agent Components)
│   ├── primary-workflows
│   ├── operational-guidelines
│   ├── tool-usage-full
│   └── environment-detection
├── 子代理组件 (Sub Agent Components)
│   ├── sub-agent-context
│   ├── tool-usage-restricted
│   ├── yolo-mode
│   └── agent-specific
└── 预定义组合 (Compositions)
    ├── main-agent
    ├── sub-agent
    ├── yolo-sub-agent
    └── agent-specific variants
```

## 🚀 快速开始

### 基础用法

```typescript
import { PromptManager } from '../core/prompt-manager.js';

// 初始化
const promptManager = new PromptManager();
await promptManager.initialize();

// 获取主代理提示
const mainPrompt = await promptManager.getMainAgentPrompt('用户记忆内容');

// 获取子代理提示
const subPrompt = await promptManager.getSubAgentPrompt(
  'file-analyst',
  '分析代码结构',
  ['view', 'codebase-retrieval']
);

// 获取YOLO模式提示
const yoloPrompt = await promptManager.getYOLOPrompt(
  'research-agent',
  '研究AI最佳实践',
  ['web-search', 'web-fetch'],
  15
);
```

## 🔧 高级功能

### 1. 自定义子代理提示

```typescript
// 灵活的组件选择
const customPrompt = await promptManager.getCustomSubAgentPrompt({
  agentType: 'documentation-writer',
  task: '编写API文档',
  mode: 'yolo',
  allowedTools: ['view', 'str-replace-editor'],
  includeComponents: ['examples', 'environment-detection'],
  excludeComponents: ['security-rules'],
  maxTurns: 20,
  customContext: {
    outputFormat: 'markdown',
    includeCodeExamples: true,
    targetAudience: 'developers'
  }
});
```

### 2. 代理类型特定提示

```typescript
// 针对特定代理类型优化的提示
const typeSpecificPrompt = await promptManager.getAgentTypePrompt(
  'code-reviewer',
  '审查代码质量和安全性',
  {
    mode: 'yolo',
    allowedTools: ['view', 'codebase-retrieval', 'web-search'],
    includeExamples: true,
    maxTurns: 15
  }
);
```

### 3. 动态组合

```typescript
// 完全自定义的组件组合
const components = [
  'core-mandates',
  'yolo-mode',
  'tool-usage-restricted',
  'agent-specific'
];

const context = {
  agentType: 'data-analyst',
  task: '分析用户行为数据',
  allowedTools: ['view', 'codebase-retrieval'],
  dataFormat: 'JSON',
  outputRequirements: '生成可视化图表'
};

const dynamicPrompt = await promptManager.compose(components, context);
```

## 📋 预定义组合模板

### 主代理组合

- **main-agent**: 完整的SII CLI主代理提示
  - 包含所有核心功能和工具
  - 适用于完整的CLI交互

### 子代理组合

- **sub-agent**: 标准交互式子代理
  - 适用于需要用户交互的任务
  - 包含基础安全和工具限制

- **yolo-sub-agent**: YOLO模式子代理
  - 自主执行直到完成
  - 包含YOLO模式特定指导

- **minimal-sub-agent**: 最小化子代理
  - 适用于简单、专注的任务
  - 减少token使用

### 代理类型特定组合

每种代理类型都有交互式和YOLO两个版本：

- **file-analyst** / **yolo-file-analyst**
- **research-agent** / **yolo-research-agent**
- **code-reviewer** / **yolo-code-reviewer**
- **documentation-writer** / **yolo-documentation-writer**

## 🎨 自定义组件

### 创建新组件

```typescript
// 在 prompt-components/ 目录下创建新文件
export const customAnalysisComponent: PromptComponent = {
  name: 'custom-analysis',
  description: 'Custom analysis guidelines',
  content: `
## Custom Analysis Guidelines

When performing analysis tasks:
1. Focus on {{analysisType}} patterns
2. Use {{preferredMethod}} methodology
3. Generate {{outputFormat}} reports

### Analysis Context
- Target: {{analysisTarget}}
- Scope: {{analysisScope}}
- Requirements: {{requirements}}
  `,
  requiredContext: ['analysisType', 'preferredMethod', 'outputFormat'],
  optionalContext: ['analysisTarget', 'analysisScope', 'requirements']
};
```

### 注册自定义组件

```typescript
// 在 PromptManager 初始化后
promptManager.registerComponent(customAnalysisComponent);

// 创建使用自定义组件的组合
promptManager.registerComposition({
  name: 'custom-analyst',
  description: 'Custom analysis specialist',
  components: [
    'core-mandates',
    'custom-analysis',
    'tool-usage-restricted',
    'final-reminder'
  ],
  requiredContext: ['analysisType', 'preferredMethod', 'outputFormat']
});
```

## 🛡️ 最佳实践

### 1. 提示位置策略

**系统提示（推荐）**:
- 代理身份和角色定义
- 工作模式和行为准则
- 安全规则和约束
- 工具使用指南

**用户提示**:
- 具体任务描述
- 动态上下文信息
- 特定要求和约束

### 2. 性能优化

```typescript
// ✅ 好的做法：使用预定义组合
const prompt = await promptManager.getAgentTypePrompt('file-analyst', task);

// ❌ 避免：每次都动态组合
const prompt = await promptManager.compose([
  'core-mandates', 'security-rules', 'tool-usage-restricted'
], context);
```

### 3. 上下文管理

```typescript
// ✅ 好的做法：提供完整的必需上下文
const prompt = await promptManager.getYOLOPrompt(
  'research-agent',
  '详细的任务描述',
  ['web-search', 'web-fetch'],
  15
);

// ❌ 避免：缺少关键上下文
const prompt = await promptManager.getYOLOPrompt('', '', [], 0);
```

### 4. 错误处理

```typescript
try {
  const prompt = await promptManager.getCustomSubAgentPrompt(options);
  return prompt;
} catch (error) {
  console.error('提示生成失败:', error);
  // 回退到基础组合
  return await promptManager.getSubAgentPrompt(
    options.agentType,
    options.task,
    options.allowedTools
  );
}
```

## 🧪 测试和验证

### 单元测试

```typescript
import { PromptManager } from '../prompt-manager.js';

describe('Custom Prompt Tests', () => {
  let promptManager: PromptManager;

  beforeEach(async () => {
    promptManager = new PromptManager();
    await promptManager.initialize();
  });

  it('should generate consistent prompts', async () => {
    const options = { agentType: 'test', task: 'test', allowedTools: [] };
    const prompt1 = await promptManager.getSubAgentPrompt(...);
    const prompt2 = await promptManager.getSubAgentPrompt(...);
    expect(prompt1).toBe(prompt2);
  });
});
```

### 集成测试

```typescript
// 测试与实际子代理的集成
const yoloAgent = new YOLOSubAgent(id, config, toolRegistry, client);
const prompt = await promptManager.getYOLOPrompt(...);

// 验证提示在实际使用中的效果
const result = await yoloAgent.executeTask(task, signal);
expect(result.status).toBe('completed');
```

## 🔄 迁移指南

### 从旧系统迁移

1. **识别现有提示结构**
2. **映射到新组件**
3. **更新调用代码**
4. **测试兼容性**

```typescript
// 旧方式
const prompt = `你是一个${agentType}。请执行：${task}`;

// 新方式
const prompt = await promptManager.getAgentTypePrompt(agentType, task);
```

## 📊 监控和调试

### 启用调试日志

```typescript
// 在开发环境中启用详细日志
process.env.PROMPT_DEBUG = 'true';

const prompt = await promptManager.getYOLOPrompt(...);
// 将输出详细的组件组合信息
```

### 性能监控

```typescript
const startTime = Date.now();
const prompt = await promptManager.getCustomSubAgentPrompt(options);
const duration = Date.now() - startTime;

console.log(`提示生成耗时: ${duration}ms`);
console.log(`提示长度: ${prompt.length} 字符`);
```

## 🚀 未来扩展

### 计划中的功能

1. **动态组件加载**: 运行时加载新组件
2. **A/B测试支持**: 不同提示版本的效果对比
3. **智能优化**: 基于使用情况自动优化提示
4. **多语言支持**: 支持不同语言的提示模板

### 贡献指南

1. 在`prompt-components/`目录下添加新组件
2. 更新相关的组合模板
3. 添加对应的测试用例
4. 更新文档和示例

通过遵循本指南，你可以充分利用SII CLI提示管理系统的强大功能，构建更高效、更灵活的AI代理系统。
