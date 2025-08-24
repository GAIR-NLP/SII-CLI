# SII CLI 模块化提示词系统开发手册

## 📋 目录

1. [系统概览](#系统概览)
2. [架构设计](#架构设计)
3. [核心组件](#核心组件)
4. [使用指南](#使用指南)
5. [扩展开发](#扩展开发)
6. [测试与验证](#测试与验证)
7. [最佳实践](#最佳实践)
8. [故障排除](#故障排除)

## 🎯 系统概览

### 背景与动机

SII CLI 的原始提示词系统使用单体式架构，将所有指令集中在一个400+行的巨型提示词中。这种设计存在以下问题：

- **维护困难**: 修改任何部分都需要编辑巨型文件
- **复用性差**: 无法针对不同Agent类型定制提示词
- **扩展性限制**: 添加新功能需要修改核心提示词
- **测试复杂**: 难以独立测试提示词组件

### 解决方案

新的模块化提示词系统采用**组合模式**，将单体提示词分解为多个可复用的组件：

```
原始系统: [巨型提示词文件 400+ 行]
新系统: [核心组件] + [主Agent组件] + [SubAgent组件] + [专用组件]
```

### 核心优势

✅ **模块化**: 13+个独立组件，各司其职  
✅ **可复用**: 组件可在不同Agent类型间复用  
✅ **可扩展**: 轻松添加新组件和组合  
✅ **向后兼容**: 100%兼容现有API  
✅ **可测试**: 每个组件独立可测试  

## 🏗️ 架构设计

### 核心架构图

```mermaid
graph TB
    PM[PromptManager] --> CC[Core Components]
    PM --> MAC[Main Agent Components]
    PM --> SAC[SubAgent Components]
    PM --> ASC[Agent-Specific Components]
    
    CC --> CM[core-mandates]
    CC --> SR[security-rules]
    CC --> FR[final-reminder]
    CC --> UM[user-memory]
    
    MAC --> PW[primary-workflows]
    MAC --> OG[operational-guidelines]
    MAC --> TUF[tool-usage-full]
    MAC --> ED[environment-detection]
    MAC --> EX[examples]
    
    SAC --> YM[yolo-mode]
    SAC --> TUR[tool-usage-restricted]
    SAC --> SC[sub-agent-context]
    
    ASC --> AS[agent-specific]
    
    PM --> COMP[Compositions]
    COMP --> MAIN[main-agent]
    COMP --> SUB[sub-agent]
    COMP --> YOLO[yolo-sub-agent]
```

### 文件结构

```
packages/core/src/core/
├── prompt-manager.ts              # 核心管理器
├── prompts.ts                     # 向后兼容API
└── prompt-components/             # 组件目录
    ├── core-mandates.ts          # 核心行为规则
    ├── security-rules.ts         # 安全规则
    ├── final-reminder.ts         # 最终提醒
    ├── user-memory.ts            # 用户记忆集成
    ├── primary-workflows.ts      # 主要工作流
    ├── operational-guidelines.ts # 操作指南
    ├── tool-usage-full.ts        # 完整工具使用说明
    ├── tool-usage-restricted.ts  # 受限工具使用说明
    ├── environment-detection.ts  # 环境检测
    ├── examples.ts              # 示例对话
    ├── yolo-mode.ts             # YOLO自主执行模式
    ├── sub-agent-context.ts     # SubAgent上下文
    └── agent-specific.ts        # 特定Agent指令
```

## 🧩 核心组件

### 1. PromptManager (核心管理器)

**文件**: `packages/core/src/core/prompt-manager.ts`

```typescript
export class PromptManager {
  // 组件注册与管理
  registerComponent(component: PromptComponent): void
  getComponent(name: string): PromptComponent | undefined
  
  // 组合注册与管理
  registerComposition(composition: PromptComposition): void
  getComposition(name: string): PromptComposition | undefined
  
  // 提示词生成
  async compose(componentNames: string[], context: PromptContext = {}): Promise<string>
  async composeFromTemplate(compositionName: string, context: PromptContext = {}): Promise<string>
  
  // 预定义方法
  async getMainAgentPrompt(userMemory?: string, config?: SystemPromptConfig): Promise<string>
  async getSubAgentPrompt(agentType: string, task: string, allowedTools: string[], maxTurns?: number): Promise<string>
  async getYOLOPrompt(agentType: string, task: string, allowedTools: string[], maxTurns?: number): Promise<string>
}
```

### 2. PromptComponent (组件接口)

```typescript
export interface PromptComponent {
  name: string;                                    // 组件名称
  description: string;                             // 组件描述
  content: string | ((context: PromptContext) => string); // 静态内容或动态生成函数
  dependencies?: string[];                         // 依赖组件列表
  category: 'core' | 'main-agent' | 'sub-agent' | 'agent-specific'; // 组件分类
}
```

### 3. PromptComposition (组合配置)

```typescript
export interface PromptComposition {
  name: string;                    // 组合名称
  description: string;             // 组合描述
  components: string[];            // 组件列表
  requiredContext?: (keyof PromptContext)[]; // 必需上下文
}
```

### 4. PromptContext (上下文对象)

```typescript
export interface PromptContext {
  userMemory?: string;    // 用户记忆
  agentType?: string;     // Agent类型
  task?: string;          // 任务描述
  allowedTools?: string[]; // 允许的工具
  maxTurns?: number;      // 最大轮次
  config?: SystemPromptConfig; // 系统配置
  [key: string]: any;     // 扩展字段
}
```

## 📖 使用指南

### 基本使用

#### 1. 获取主Agent提示词

```typescript
import { promptManager } from '../core/prompt-manager.js';

// 基础使用
const prompt = await promptManager.getMainAgentPrompt();

// 带用户记忆
const promptWithMemory = await promptManager.getMainAgentPrompt(
  "用户偏好TypeScript，使用VS Code开发"
);

// 带系统配置
const promptWithConfig = await promptManager.getMainAgentPrompt(
  userMemory,
  systemConfig
);
```

#### 2. 获取SubAgent提示词

```typescript
// 交互式SubAgent
const subAgentPrompt = await promptManager.getSubAgentPrompt(
  'code-reviewer',                          // Agent类型
  '审查认证模块的安全性问题',                 // 任务描述
  ['read_file', 'grep', 'glob'],           // 允许工具
  10                                       // 最大轮次
);

// YOLO模式SubAgent
const yoloPrompt = await promptManager.getYOLOPrompt(
  'file-analyst',
  '分析项目结构并创建摘要',
  ['read_file', 'glob', 'grep'],
  15
);
```

#### 3. 自定义组合

```typescript
// 组合特定组件
const customPrompt = await promptManager.compose([
  'core-mandates',
  'security-rules',
  'tool-usage-restricted'
], {
  agentType: 'security-auditor',
  allowedTools: ['read_file', 'grep']
});

// 使用预定义组合
const templatePrompt = await promptManager.composeFromTemplate(
  'sub-agent',
  {
    agentType: 'researcher',
    task: '研究GraphQL的最佳实践',
    allowedTools: ['web_search', 'read_file']
  }
);
```

### 向后兼容性

新系统完全兼容原有API：

```typescript
// 原有API继续工作
import { getCoreSystemPrompt } from '../core/prompts.js';

const prompt = await getCoreSystemPrompt(userMemory, config);
// 内部自动使用PromptManager生成
```

### 在SubAgent中使用

#### SubAgent类集成

```typescript
// 在SubAgent.initializeConversation中
try {
  const agentPrompt = await promptManager.getSubAgentPrompt(
    this.config.type,
    task,
    this.config.allowedTools,
    this.config.maxTurns
  );
  // 使用生成的提示词
} catch (error) {
  // 降级到原有提示词
  console.error('Failed to generate modular prompt, using fallback:', error);
}
```

#### YOLO SubAgent集成

```typescript
// 在YOLOSubAgent.generateYOLOSystemPrompt中
try {
  const yoloPrompt = await promptManager.getYOLOPrompt(
    this.config.type,
    task,
    this.config.allowedTools,
    this.config.maxTurns
  );
  return yoloPrompt;
} catch (error) {
  // 降级到硬编码提示词
  return fallbackPrompt;
}
```

## 🔧 扩展开发

### 添加新组件

#### 1. 创建组件文件

```typescript
// packages/core/src/core/prompt-components/my-new-component.ts
import { PromptComponent, PromptContext } from '../prompt-manager.js';

export const myNewComponent: PromptComponent = {
  name: 'my-new-component',
  description: '我的新组件功能描述',
  category: 'core', // 或 'main-agent', 'sub-agent', 'agent-specific'
  dependencies: ['core-mandates'], // 可选：依赖组件
  content: (context: PromptContext) => {
    // 动态内容生成
    return `# 我的新组件\n\n任务: ${context.task || '未指定'}`;
  }
};
```

#### 2. 注册组件

在 `prompt-manager.ts` 的 `loadAndRegisterComponents` 方法中添加：

```typescript
private async loadAndRegisterComponents(): Promise<void> {
  // ... 现有导入
  
  const { myNewComponent } = await import('./prompt-components/my-new-component.js');
  
  // ... 现有注册
  
  this.registerComponent(myNewComponent);
}
```

### 添加新组合

```typescript
// 在registerDefaultCompositions方法中
this.registerComposition({
  name: 'my-specialized-agent',
  description: '我的专用Agent组合',
  components: [
    'core-mandates',
    'security-rules', 
    'my-new-component',
    'tool-usage-restricted'
  ],
  requiredContext: ['agentType', 'task']
});
```

### 支持新的Agent类型

在 `agent-specific.ts` 中添加：

```typescript
const AGENT_INSTRUCTIONS: Record<string, string> = {
  // ... 现有类型
  
  'my-new-agent-type': `## 我的新Agent类型指令

您是专门从事特定领域的AI助手。您的职责是：

**主要责任：**
- 执行特定领域任务
- 提供专业建议
- 遵循领域最佳实践

**方法论：**
- 系统性分析问题
- 应用专业知识
- 提供可行建议

**输出格式：**
- 结构化分析报告
- 清晰的建议列表
- 具体的行动步骤`
};
```

## 🧪 测试与验证

### 运行测试

```bash
# 运行向后兼容性测试
npm test -- prompt-compatibility.test.ts

# 运行PromptManager测试  
npm test -- prompt-manager.test.ts

# 运行所有提示词相关测试
npm test -- __tests__/prompt*.test.ts
```

### 测试覆盖

1. **向后兼容性测试** (`prompt-compatibility.test.ts`)
   - 验证新系统输出与原系统一致
   - 测试各种输入场景
   - 检查环境变量处理
   - 验证确定性输出

2. **PromptManager功能测试** (`prompt-manager.test.ts`)
   - 组件管理功能
   - 组合生成功能
   - 错误处理
   - 上下文处理

### 快照测试

系统使用Jest快照测试确保输出稳定性：

```typescript
// 自动生成和验证快照
expect(result).toMatchSnapshot(`${testCase.name}.txt`);
```

### 手动验证

```typescript
// 开发时快速验证
import { promptManager } from '../core/prompt-manager.js';

const prompt = await promptManager.getMainAgentPrompt();
console.log('Generated prompt length:', prompt.length);
console.log('First 200 chars:', prompt.substring(0, 200));
```

## 💡 最佳实践

### 组件设计原则

1. **单一职责**: 每个组件专注一个功能领域
2. **松耦合**: 组件间依赖最小化
3. **高复用**: 组件可在多种场景使用
4. **清晰命名**: 组件名称直观反映功能

### 内容编写规范

1. **一致性**: 使用统一的语言风格和术语
2. **简洁性**: 避免冗余信息，保持内容精炼
3. **可读性**: 使用清晰的结构和格式
4. **动态性**: 利用上下文生成相关内容

### 性能优化

1. **懒加载**: 组件按需加载
2. **缓存**: 避免重复计算
3. **异步**: 使用异步操作避免阻塞

```typescript
// 好的实践：异步组件加载
private async loadAndRegisterComponents(): Promise<void> {
  const { component1 } = await import('./component1.js');
  const { component2 } = await import('./component2.js');
  // 批量注册避免多次操作
}
```

### 错误处理策略

1. **优雅降级**: 失败时回退到备用方案
2. **详细日志**: 记录错误详情便于调试
3. **用户友好**: 向用户提供有用的错误信息

```typescript
try {
  return await promptManager.getYOLOPrompt(/* ... */);
} catch (error) {
  console.error('Modular prompt generation failed:', error);
  return fallbackHardcodedPrompt;
}
```

## 🔍 故障排除

### 常见问题

#### 1. 组件加载失败

**症状**: `Failed to generate system prompt with PromptManager`

**排查**:
```bash
# 检查组件文件是否存在
ls packages/core/src/core/prompt-components/

# 检查TypeScript编译错误
npm run typecheck
```

**解决方案**:
- 确保所有组件文件存在且语法正确
- 检查导入路径是否正确
- 验证组件导出语法

#### 2. 组合配置错误

**症状**: `Unknown prompt composition` 或 `Missing required context`

**排查**:
```typescript
// 检查可用组合
const compositions = await promptManager.listCompositions();
console.log('Available compositions:', compositions.map(c => c.name));

// 检查组合要求
const composition = await promptManager.getComposition('sub-agent');
console.log('Required context:', composition?.requiredContext);
```

**解决方案**:
- 使用正确的组合名称
- 提供所有必需的上下文参数

#### 3. 上下文参数缺失

**症状**: SubAgent提示词生成不完整

**排查**:
```typescript
// 验证传入的上下文
console.log('Context:', {
  agentType: 'code-reviewer',
  task: 'Review authentication module', 
  allowedTools: ['read_file', 'grep'],
  maxTurns: 10
});
```

**解决方案**:
- 确保传入所有必需参数
- 检查参数类型是否正确

#### 4. 向后兼容性问题

**症状**: 原有API行为发生变化

**排查**:
```bash
# 运行兼容性测试
npm test -- prompt-compatibility.test.ts

# 对比输出
node -e "
import { getCoreSystemPrompt } from './packages/core/src/core/prompts.js';
console.log(await getCoreSystemPrompt());
"
```

**解决方案**:
- 检查环境变量设置
- 确认用户记忆处理逻辑
- 验证工具名称一致性

### 调试技巧

#### 1. 启用详细日志

```typescript
// 临时添加详细日志
console.debug('[PromptManager] Composing with components:', componentNames);
console.debug('[PromptManager] Using context:', context);
```

#### 2. 组件独立测试

```typescript
// 测试单个组件
import { coreMandatesComponent } from '../prompt-components/core-mandates.js';
const content = typeof coreMandatesComponent.content === 'function'
  ? coreMandatesComponent.content({})
  : coreMandatesComponent.content;
console.log('Core mandates content:', content);
```

#### 3. 组合步骤跟踪

```typescript
// 在compose方法中添加调试
for (const componentName of resolvedComponents) {
  const component = this.components.get(componentName);
  console.debug(`Processing component: ${componentName}`);
  // ...
}
```

### 性能问题

#### 1. 初始化缓慢

**原因**: 组件加载耗时

**解决方案**:
- 预先初始化PromptManager
- 使用异步加载避免阻塞

#### 2. 内存使用过高

**原因**: 大量组件内容缓存

**解决方案**:
- 按需加载组件
- 实现组件内容缓存策略

## 📚 参考资料

### 核心文件

- `packages/core/src/core/prompt-manager.ts` - 核心管理器
- `packages/core/src/core/prompts.ts` - 向后兼容API
- `packages/core/src/core/prompt-components/` - 组件目录

### 相关测试

- `packages/core/src/core/__tests__/prompt-compatibility.test.ts` - 兼容性测试
- `packages/core/src/core/__tests__/prompt-manager.test.ts` - 功能测试

### SubAgent集成

- `packages/core/src/tools/agent-tool/sub-agent.ts` - SubAgent集成
- `packages/core/src/tools/agent-tool/yolo-sub-agent.ts` - YOLO SubAgent集成

### 设计文档

- 原始需求：用户希望"好好设计一下如何管理提示词"
- 设计目标：模块化、可复用、向后兼容
- 实现原则：直面问题、高代码质量、系统性解决

---

## 📋 总结

新的模块化提示词系统成功实现了以下目标：

✅ **完全模块化**: 13+个独立组件替代400行单体提示词  
✅ **完全兼容**: 现有API无缝工作，0破坏性更改  
✅ **高度灵活**: 支持多种Agent类型和执行模式  
✅ **易于扩展**: 轻松添加新组件和组合  
✅ **完善测试**: 覆盖向后兼容性和功能完整性  

系统现在已准备好投入生产使用，为SII CLI的SubAgent架构提供强大的提示词管理能力。

---

*文档版本: 1.0*  
*最后更新: 2025年1月*