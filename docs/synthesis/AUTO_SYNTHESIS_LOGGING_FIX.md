# 自动合成数据功能记录修复报告

## 问题描述

用户发现自动合成数据功能记录有严重的缺损，主要包括：

1. **缺少完整的 API full request 事件记录**
2. **缺少 assistant 的消息记录**
3. **缺少完整的 API response 记录**

## 修复内容

### 1. 完整的 API Request 记录

**位置**: `packages/cli/src/services/autoSynthesizeService.ts`

**修复内容**:
- 在 Judge API 调用前添加了 `conversationLogger.addApiRequest()` 调用
- 记录完整的请求数据，包括：
  - messages（消息内容）
  - system_instruction（系统指令）
  - tools（工具配置）
  - config（配置参数）
  - request_text（请求文本）
  - 触发源和上下文信息

```typescript
// 记录完整的Judge API请求事件
conversationLogger.addApiRequest(
  this.config.getModel(),
  judgePromptId,
  {
    messages: [{ role: 'user', parts: [{ text: judgePrompt }] }],
    system_instruction: this.judgeConfig?.systemInstruction || 'You are an expert code reviewer.',
    tools: [], // Judge API 不使用工具
    config: {
      temperature: this.judgeConfig?.temperature || 0.1,
      maxOutputTokens: 4000
    },
    request_text: judgePrompt
  },
  {
    trigger_source: 'auto_synthesis_judge',
    trigger_context: {
      turn: currentTurn + 1,
      pr_id: prData.pr_id,
      repo_id: prData.repo_id,
      diff_length: finalDiff.length
    },
    is_internal: false,
    is_streaming: false,
    auth_type: this.config.getContentGeneratorConfig()?.authType || 'unknown',
    call_stack: 'autoSynthesizeService.executeSynthesisLoop',
    parent_request_id: judgePromptId
  }
);
```

### 2. Assistant 消息记录

**位置**: `packages/cli/src/services/autoSynthesizeService.ts`

**修复内容**:
- 在 CLI 执行完成后添加了 assistant 消息记录
- 创建了 `generateCLIResponseSummary()` 方法来生成响应摘要
- 记录包含 diff 统计信息和执行结果

```typescript
// 记录CLI执行的结果作为assistant消息
const cliResponseSummary = this.generateCLIResponseSummary(finalDiff, currentTurn + 1);
conversationLogger.addMessage('assistant', cliResponseSummary, {
  is_internal: false,
  metadata: {
    turn: currentTurn + 1,
    type: 'cli_execution_result',
    source: 'autoSynthesize',
    diff_length: finalDiff.length,
    has_changes: finalDiff.trim().length > 0,
    timestamp: new Date().toISOString()
  }
});
```

### 3. 完整的 API Response 记录

**位置**: `packages/cli/src/services/autoSynthesizeService.ts`

**修复内容**:
- 在 Judge API 响应后添加了 `conversationLogger.addApiCall()` 调用
- 记录响应时长、状态码和完整响应内容

```typescript
// 记录完整的Judge API响应事件
conversationLogger.addApiCall(
  'response',
  this.config.getModel(),
  false, // 不是内部调用
  {
    prompt_id: judgePromptId,
    status_code: 200,
    response_text: JSON.stringify(judgeResult, null, 2),
    auth_type: this.config.getContentGeneratorConfig()?.authType || 'unknown'
  },
  {
    duration_ms: judgeDuration,
    tokens: {
      input: 0, // Judge API 不返回token信息，设为0
      output: 0,
      total: 0,
      cached: 0
    }
  }
);
```

### 4. 非交互式 CLI 的记录增强

**位置**: `packages/cli/src/nonInteractiveCli.ts`

**修复内容**:
- 在 API 调用前添加了完整的请求记录
- 在助手响应后添加了完整的响应记录

```typescript
// 记录完整的API请求事件（如果有外部logger）
if (externalLogger) {
  externalLogger.addApiRequest(
    config.getModel(),
    prompt_id,
    {
      messages: currentMessages,
      system_instruction: undefined, // 系统指令在更高层处理
      tools: requestConfig.tools,
      config: requestConfig,
      request_text: currentMessages[0]?.parts?.map(p => p.text || '').join(' ') || ''
    },
    {
      trigger_source: 'noninteractive_cli',
      trigger_context: {
        turn: turnCount,
        session_id: noninteractiveSessionId,
        max_turns: config.getMaxSessionTurns()
      },
      is_internal: false,
      is_streaming: true,
      auth_type: config.getContentGeneratorConfig()?.authType || 'unknown',
      call_stack: 'runNonInteractive',
      parent_request_id: prompt_id
    }
  );
}
```

## 新增方法

### `generateCLIResponseSummary()`

**位置**: `packages/cli/src/services/autoSynthesizeService.ts`

**功能**: 生成 CLI 执行结果的摘要，包括：
- 是否有代码变更
- Diff 长度统计
- 修改文件数量
- 添加/删除行数统计

## 修复的技术问题

1. **修复了 `buildJudgePrompt` 方法调用** - 使用正确的静态方法 `JudgeApiClient.buildJudgePrompt()`
2. **修复了 `judgeConfig` 空值检查** - 添加了安全的空值检查
3. **移除了未使用的变量和方法** - 清理了代码警告
4. **修复了不必要的 await** - 提高了代码质量

## 影响和好处

1. **完整的轨迹记录** - 现在可以完整追踪自动合成过程中的所有 API 调用
2. **科研级数据质量** - 记录包含完整的请求/响应数据，适合科研分析
3. **更好的调试能力** - 完整的日志有助于问题诊断和性能分析
4. **数据一致性** - 与现有的 conversationLogger 系统完全兼容

## 验证建议

1. **运行自动合成测试** - 使用真实的 PR 数据测试完整流程
2. **检查轨迹文件** - 验证生成的轨迹文件包含所有必要的事件
3. **上传验证** - 确认轨迹数据可以正确上传到 SII 系统

## 相关文件

- `packages/cli/src/services/autoSynthesizeService.ts` - 主要修复
- `packages/cli/src/nonInteractiveCli.ts` - CLI 记录增强
- `packages/core/src/telemetry/conversationLogger.ts` - 记录接口（未修改）

---

**修复完成时间**: 2025-01-07  
**修复状态**: ✅ 完成  
**测试状态**: 🔄 待验证
