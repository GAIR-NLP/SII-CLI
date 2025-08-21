# DAIR Deep Research Tool

## 概述

DAIR Deep Research Tool 是一个企业级的智能研究工具，基于 DAIR 后端服务构建。该工具能够进行多步骤的深度研究，包括网络搜索、认知分析和文档生成，支持长时间运行任务的进度监控、暂停/恢复功能和结果持久化。

## 核心特性

### 🔬 智能研究引擎
- **多源信息整合**: 网络搜索 + 认知数据库 + 文档分析
- **自动化研究流程**: 从问题分析到报告生成的全自动化
- **智能内容生成**: AI 驱动的研究报告自动生成
- **可配置研究策略**: 灵活的研究参数配置

### 📊 实时进度监控
- **进度百分比**: 0-100% 的精确进度显示
- **步骤跟踪**: 已完成步骤、当前步骤、下一步计划
- **实时更新**: 通过流式响应实时更新研究状态
- **预计完成时间**: 智能估算剩余时间

### 🎛️ 灵活的会话控制
- **暂停/恢复**: 支持研究过程的暂停和恢复
- **强制完成**: 在任意时刻强制完成并获取当前结果
- **优雅终止**: 安全终止研究过程
- **状态查询**: 随时查看研究状态和进度

### 💾 结果持久化
- **自动保存**: 研究结果自动保存到后端
- **文件导出**: 支持将结果保存为 Markdown 文件
- **完整报告**: 包含研究信息、配置、进度和结果的完整报告

## 使用方法

### 基本用法

```typescript
// 开始新的深度研究
const result = await tool.execute({
  research_question: "人工智能在医疗领域的最新应用有哪些？",
  language: "zh",
  config: {
    web_search_enabled: true,
    cognition_search_enabled: true,
    max_iterations: 2,
    skip_clarification: true,
    auto_start_research: true
  }
}, signal, updateOutput);
```

### 参数说明

#### 必需参数
- `research_question` (string): 研究问题

#### 可选参数
- `language` (string): 语言设置，支持 'zh' (中文) 或 'en' (英文)，默认 'zh'
- `action` (string): 操作类型，支持：
  - `start`: 开始新研究（默认）
  - `pause`: 暂停研究
  - `resume`: 恢复研究
  - `stop`: 停止研究并保存结果
  - `force_complete`: 强制完成研究
  - `terminate`: 终止研究（不保存结果）
  - `status`: 获取研究状态
  - `results`: 获取研究结果
- `session_id` (string): 会话ID（控制操作时必需）
- `save_results` (boolean): 是否保存结果，默认 true
- `save_to_file` (boolean): 是否保存到文件，默认 false
- `output_file` (string): 输出文件路径

#### 配置选项 (config)
- `web_search_enabled` (boolean): 启用网络搜索，默认 true
- `cognition_search_enabled` (boolean): 启用认知搜索，默认 true
- `max_iterations` (number): 最大迭代次数，默认 2
- `skip_clarification` (boolean): 跳过澄清阶段，默认 true
- `auto_start_research` (boolean): 自动开始研究，默认 true

## 使用示例

### 1. 开始深度研究

```typescript
const result = await dairDeepResearchTool.execute({
  research_question: "区块链技术在供应链管理中的应用前景",
  language: "zh",
  config: {
    web_search_enabled: true,
    cognition_search_enabled: true,
    max_iterations: 3
  }
}, signal, (output) => {
  console.log("研究进度:", output);
});

console.log("会话ID:", result.session_id);
```

### 2. 监控研究进度

```typescript
const statusResult = await dairDeepResearchTool.execute({
  research_question: "", // 不需要，因为是状态查询
  action: "status",
  session_id: "research_1234567890_abc123"
}, signal);

console.log("研究状态:", statusResult.status);
console.log("进度:", statusResult.progress?.progress_percentage + "%");
```

### 3. 暂停和恢复研究

```typescript
// 暂停研究
await dairDeepResearchTool.execute({
  research_question: "",
  action: "pause",
  session_id: "research_1234567890_abc123"
}, signal);

// 恢复研究
await dairDeepResearchTool.execute({
  research_question: "",
  action: "resume",
  session_id: "research_1234567890_abc123"
}, signal, (output) => {
  console.log("恢复进度:", output);
});
```

### 4. 获取研究结果并保存到文件

```typescript
const resultsResult = await dairDeepResearchTool.execute({
  research_question: "",
  action: "results",
  session_id: "research_1234567890_abc123",
  save_to_file: true,
  output_file: "./research_reports/blockchain_supply_chain.md"
}, signal);

console.log("研究结果:", resultsResult.results?.final_content);
```

### 5. 强制完成研究

```typescript
const forceCompleteResult = await dairDeepResearchTool.execute({
  research_question: "",
  action: "force_complete",
  session_id: "research_1234567890_abc123",
  save_results: true
}, signal);

console.log("强制完成状态:", forceCompleteResult.status);
```

## 进度显示

工具通过 `updateOutput` 回调提供实时进度更新：

```typescript
const updateOutput = (output: string) => {
  // 解析进度信息
  if (output.includes("进度更新")) {
    // 更新UI进度条
  } else if (output.includes("思考过程")) {
    // 显示AI思考过程
  } else if (output.includes("研究流程结束")) {
    // 研究完成处理
  }
};
```

## 错误处理

工具提供完善的错误处理机制：

```typescript
try {
  const result = await dairDeepResearchTool.execute(params, signal, updateOutput);
  
  if (result.llmContent.includes("Error")) {
    console.error("研究过程中发生错误:", result.returnDisplay);
  } else {
    console.log("研究成功:", result);
  }
} catch (error) {
  console.error("工具执行失败:", error);
}
```

## 最佳实践

### 1. 长时间运行任务管理
- 定期检查研究状态
- 合理设置最大迭代次数
- 使用暂停/恢复功能管理资源

### 2. 结果保存策略
- 重要研究启用自动保存
- 定期导出研究结果到文件
- 保留会话ID以便后续查询

### 3. 错误恢复
- 实现自动重试机制
- 监听 AbortSignal 处理用户取消
- 保存中间结果防止数据丢失

## 注意事项

1. **认证要求**: 需要设置 DAIR 认证环境变量
2. **网络依赖**: 依赖 DAIR 后端服务的可用性
3. **资源消耗**: 深度研究可能消耗较多计算资源
4. **时间估算**: 复杂研究可能需要较长时间完成

## 故障排除

### 常见问题

1. **认证失败**: 检查 `SII_DAIR_USERNAME` 和 `SII_DAIR_PASSWORD` 环境变量
2. **会话不存在**: 确认会话ID正确且会话未被终止
3. **网络超时**: 检查网络连接和 DAIR 服务状态
4. **权限不足**: 确认账户有足够的研究配额

### 调试技巧

1. 启用详细日志输出
2. 监控 `updateOutput` 回调信息
3. 检查研究状态和进度信息
4. 使用状态查询诊断问题
