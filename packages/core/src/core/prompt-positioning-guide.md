# 子代理提示位置最佳实践指南

## 概述

本指南明确了在SII CLI系统中，子代理专属提示应该如何放置和管理，以实现最佳的性能和可维护性。

## 🎯 核心原则

### 1. **系统级 vs 用户级提示的选择**

#### **系统级提示（推荐）**
- **用途**: 定义代理的身份、能力和行为模式
- **内容**: 角色定义、工作模式、安全规则、工具使用指南
- **优势**: 
  - 不占用对话上下文
  - 模型更容易理解和遵循
  - 更好的一致性和稳定性

#### **用户级提示**
- **用途**: 具体的任务描述和动态指令
- **内容**: 任务详情、特定要求、上下文信息
- **优势**: 
  - 灵活性高
  - 可以包含动态内容
  - 便于任务特定的调整

### 2. **推荐的提示架构**

```
系统提示 = 基础组件 + 代理特定组件 + 模式特定组件
用户提示 = 任务描述 + 上下文信息 + 特定要求
```

## 📋 具体实施策略

### **YOLO模式子代理**

#### **系统提示组成**:
```typescript
const yoloSystemPrompt = await promptManager.composeFromTemplate('yolo-sub-agent', {
  agentType: 'file-analyst',
  allowedTools: ['view', 'codebase-retrieval'],
  maxTurns: 10
});
```

**包含组件**:
- `core-mandates`: 基础行为准则
- `security-rules`: 安全约束
- `yolo-mode`: YOLO模式特定指导
- `tool-usage-restricted`: 受限工具使用指南
- `sub-agent-context`: 子代理上下文
- `agent-specific`: 代理类型特定指导

#### **用户提示组成**:
```typescript
const userPrompt = `请分析以下文件的主要功能和结构：${filePath}

要求：
1. 识别主要类和函数
2. 分析代码架构模式
3. 提供改进建议

完成后请明确表示"分析完成"。`;
```

### **交互模式子代理**

#### **系统提示组成**:
```typescript
const interactiveSystemPrompt = await promptManager.composeFromTemplate('sub-agent', {
  agentType: 'research-agent',
  allowedTools: ['web-search', 'web-fetch'],
  task: taskDescription
});
```

#### **用户提示组成**:
```typescript
const userPrompt = `开始执行分配的研究任务。如需澄清或遇到问题，请随时询问。`;
```

## 🔧 技术实现

### **1. 使用PromptManager API**

#### **基础用法**:
```typescript
// 获取标准YOLO提示
const prompt = await promptManager.getYOLOPrompt(
  'file-analyst',
  '分析代码结构',
  ['view', 'codebase-retrieval'],
  10
);

// 获取自定义组合提示
const customPrompt = await promptManager.getCustomSubAgentPrompt({
  agentType: 'research-agent',
  task: '研究AI最佳实践',
  mode: 'yolo',
  includeComponents: ['examples'],
  excludeComponents: ['security-rules'],
  allowedTools: ['web-search'],
  maxTurns: 15
});

// 获取代理类型特定提示
const typeSpecificPrompt = await promptManager.getAgentTypePrompt(
  'code-reviewer',
  '审查代码质量',
  {
    mode: 'yolo',
    allowedTools: ['view', 'codebase-retrieval'],
    includeExamples: true
  }
);
```

#### **高级用法**:
```typescript
// 动态组合提示
const components = ['core-mandates', 'yolo-mode', 'agent-specific'];
const context = {
  agentType: 'documentation-writer',
  task: '编写API文档',
  allowedTools: ['view', 'str-replace-editor'],
  includeExamples: true,
  outputFormat: 'markdown'
};

const dynamicPrompt = await promptManager.compose(components, context);
```

### **2. 在子代理中的集成**

#### **YOLO子代理示例**:
```typescript
class YOLOSubAgent {
  private async initializeYOLOConversation(task: string): Promise<void> {
    // 系统提示：使用PromptManager生成
    const systemPrompt = await this.promptManager.getYOLOPrompt(
      this.config.type,
      task,
      this.config.allowedTools,
      this.config.maxTurns
    );
    
    this.conversationHistory = [
      {
        role: 'system',
        parts: [{ text: systemPrompt }]
      }
    ];
  }
  
  private async runYOLOLoop(): Promise<void> {
    // 用户提示：简单的启动指令
    const initialMessage = "开始自主执行分配的任务。";
    
    // 后续轮次不需要额外的用户提示
    // YOLO模式依赖系统提示中的指导
  }
}
```

#### **交互式子代理示例**:
```typescript
class InteractiveSubAgent {
  private async initializeConversation(task: string): Promise<void> {
    // 系统提示：基础能力和约束
    const systemPrompt = await this.promptManager.composeFromTemplate('sub-agent', {
      agentType: this.config.type,
      task: task,
      allowedTools: this.config.allowedTools
    });
    
    this.conversationHistory = [
      {
        role: 'system',
        parts: [{ text: systemPrompt }]
      }
    ];
  }
  
  private async sendTaskMessage(task: string): Promise<void> {
    // 用户提示：具体任务和要求
    const taskMessage = `请执行以下任务：${task}

如果需要澄清或遇到问题，请随时询问。`;
    
    // 发送任务消息
    await this.chat.sendMessage(taskMessage);
  }
}
```

## 📊 性能考虑

### **Token使用优化**

1. **系统提示优化**:
   - 使用模块化组件，只包含必要的指导
   - 避免重复内容
   - 针对特定代理类型优化

2. **用户提示优化**:
   - 保持任务描述简洁明确
   - 避免在用户提示中重复系统级指导
   - 使用结构化格式提高理解效率

### **上下文管理**

1. **系统提示**:
   - 一次设置，整个会话有效
   - 不占用对话历史空间
   - 提供稳定的行为基准

2. **用户提示**:
   - 每轮对话都会消耗token
   - 应该专注于任务特定信息
   - 可以根据进展动态调整

## 🛡️ 安全考虑

### **系统提示安全**
- 在系统提示中定义安全边界
- 限制危险操作和工具访问
- 设置明确的行为约束

### **用户提示安全**
- 验证用户输入的任务描述
- 过滤潜在的提示注入攻击
- 确保任务范围在允许的边界内

## 📝 最佳实践总结

### **DO（推荐做法）**

1. **系统提示**:
   - ✅ 使用PromptManager的预定义组合
   - ✅ 包含代理身份和能力定义
   - ✅ 设置明确的安全和行为约束
   - ✅ 针对特定模式（YOLO/交互）优化

2. **用户提示**:
   - ✅ 专注于具体任务描述
   - ✅ 提供必要的上下文信息
   - ✅ 使用清晰的完成标准
   - ✅ 保持简洁和结构化

### **DON'T（避免做法）**

1. **系统提示**:
   - ❌ 包含任务特定的详细信息
   - ❌ 使用过于冗长的描述
   - ❌ 重复用户提示中的内容

2. **用户提示**:
   - ❌ 重复系统级的角色定义
   - ❌ 包含安全规则和约束
   - ❌ 使用模糊不清的任务描述

## 🔄 迁移指南

### **从旧系统迁移**

如果你当前在用户提示中包含了系统级指导，可以按以下步骤迁移：

1. **识别系统级内容**:
   - 角色定义
   - 工具使用指南
   - 安全规则
   - 行为约束

2. **移动到系统提示**:
   ```typescript
   // 旧方式
   const userMessage = `你是一个文件分析专家。请分析文件...`;
   
   // 新方式
   const systemPrompt = await promptManager.getAgentTypePrompt('file-analyst', task);
   const userMessage = `请分析以下文件...`;
   ```

3. **测试和验证**:
   - 确保行为一致性
   - 验证性能改进
   - 检查安全约束有效性

通过遵循这些最佳实践，你可以构建更高效、更安全、更易维护的子代理系统。
