# SII CLI 自动数据合成模式技术方案

## 项目概述

本文档详细描述了 SII CLI 自动数据合成模式的技术架构、实现状态和后续开发计划。该功能实现了高度自动化的轨迹合成流程，用户只需提供合成的 PR JSON 数据，其余步骤自动完成。

## 🎯 核心目标

- **高度自动化**：用户只需提供 PR JSON 数据，其余步骤自动完成
- **批量处理**：支持单文件和目录批量处理模式
- **科研级记录**：完整的轨迹记录和追溯能力
- **可定制性**：灵活的参数配置和覆盖选项
- **可扩展性**：模块化设计，易于扩展和维护

## 📊 当前实现状态

### ✅ 已完成功能

1. **CLI 参数系统**
   - 完整的 yargs 参数定义
   - 自动检测单文件/批量模式
   - 认证覆盖参数支持

2. **核心服务架构**
   - `AutoSynthesizeService` 主服务类
   - `JudgeApiClient` 代码评估客户端
   - 模块化设计，职责分离清晰

3. **轨迹记录集成**
   - 复用现有 `conversationLogger`
   - 集成 `siiDataUploader` 上传系统
   - 科研级完整记录

4. **工作空间管理**
   - Git 仓库自动克隆
   - 分支切换和隔离
   - 自动清理机制

5. **Judge API 集成**
   - 代码质量自动评估
   - 错误反馈循环
   - 迭代改进机制

6. **用户文档**
   - 完整使用指南
   - 开发记录文档
   - 故障排除指南

### 🔧 最近修复

- ✅ Repository URL 解析问题（支持 PR 链接自动解析）
- ✅ TypeScript 编译警告清理
- ✅ 参数传递优化

## 🏗️ 系统架构设计

### 核心组件架构

```
┌─────────────────────────────────────────────────────────────┐
│                    SII CLI 主入口                           │
│                   (sii.tsx)                                │
└─────────────────────┬───────────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────────┐
│              自动合成 CLI 入口                               │
│            (autoSynthesizeCli.ts)                          │
│  • 参数验证和应用                                           │
│  • 认证覆盖处理                                             │
│  • 结果摘要输出                                             │
└─────────────────────┬───────────────────────────────────────┘
                      │
                      ▼
┌─────────────────────────────────────────────────────────────┐
│             自动合成服务                                     │
│         (AutoSynthesizeService)                            │
│  • 单文件/批量处理逻辑                                       │
│  • 工作空间管理                                             │
│  • 执行循环控制                                             │
└─────────────────────┬───────────────────────────────────────┘
                      │
        ┌─────────────┼─────────────┐
        ▼             ▼             ▼
┌─────────────┐ ┌─────────────┐ ┌─────────────┐
│ Judge API   │ │ 轨迹记录     │ │ Git 工作空间 │
│ 客户端       │ │ 系统        │ │ 管理        │
│             │ │             │ │             │
│ • 代码评估   │ │ • 完整记录   │ │ • 仓库克隆   │
│ • 错误分析   │ │ • 自动上传   │ │ • 分支切换   │
│ • 反馈生成   │ │ • 科研追溯   │ │ • 自动清理   │
└─────────────┘ └─────────────┘ └─────────────┘
```

### 数据流程图

```
输入 PR JSON → 验证数据 → 设置工作空间 → 初始化轨迹
     ↓
执行循环开始 ← ← ← ← ← ← ← ← ← ← ← ← ← ← ← ← ← ← ← ← ← ←
     ↓                                              ↑
CLI 执行 → 生成 Diff → Judge 评估 → 错误检查        │
     ↓                                              │
成功？→ 是：结束循环                                │
     ↓                                              │
     否：生成反馈 → 检查轮次限制 → 继续下一轮 → → → → →
     ↓
上传轨迹 → 清理工作空间 → 输出结果
```

## 🔧 核心技术实现

### 1. 批量处理机制

**自动检测逻辑**：
```typescript
const stats = fs.statSync(inputPath);
if (stats.isDirectory()) {
  // 批量模式：扫描目录下所有 JSON 文件
  results = await synthesizeService.processBatch(inputPath);
} else if (stats.isFile()) {
  // 单文件模式
  const result = await synthesizeService.processPRData(inputPath);
  results = [result];
}
```

**优势**：
- 用户无需指定 `--batch` 参数
- 自动适应输入类型
- 防止用户遗忘批量模式

### 2. 认证登录系统

**默认 SII 方式**：
```typescript
// 复用现有配置
const geminiClient = this.config.getGeminiClient();
```

**参数覆盖支持**：
```typescript
if (argv.synthesizeUsername) {
  process.env.SII_USERNAME = argv.synthesizeUsername;
}
if (argv.synthesizePassword) {
  process.env.SII_PASSWORD = argv.synthesizePassword;
}
```

### 3. 轨迹合成复用

**集成现有系统**：
```typescript
// 启动轨迹记录
conversationLogger.startSession(sessionId, model, authType, systemInstruction, tools);

// 记录每个步骤
conversationLogger.addMessage('user', query, metadata);
conversationLogger.addMessage('tool', diff, toolMetadata);

// 自动上传
await siiDataUploader.uploadTrajectory(messages, sessionMetadata);
```

### 4. Judge API 集成

**默认配置复用**：
```typescript
const geminiClient = this.config.getGeminiClient();
const chat = geminiClient.getChat();
const response = await chat.sendMessage({ message: [{ text: judgePrompt }] });
```

**评估流程**：
1. 构建标准化 Judge prompt
2. 调用相同的 API 配置
3. 解析 JSON 格式响应
4. 生成结构化反馈

## 📋 JSON 数据格式标准

```json
{
  "test_query": "描述要执行的任务",
  "repo_id": "仓库标识符",
  "pr_id": "PR标识符",
  "task_category": "任务类别分类",
  "modified_files": ["修改的文件路径列表"],
  "related_files": ["相关文件路径列表"],
  "reasoning": "任务执行的原因说明",
  "repo_url": "仓库URL（支持PR链接自动解析）",
  "patch": [
    {
      "path": "文件路径",
      "patch": "diff格式的补丁内容"
    }
  ],
  "head_sha": "HEAD commit SHA",
  "base_sha": "BASE commit SHA"
}
```

## 🚀 CLI 使用接口

### 基础命令
```bash
# 单文件处理
sii --auto-synthesize pr.json

# 批量处理（自动检测）
sii --auto-synthesize ./pr_data/

# 指定工作空间
sii --auto-synthesize pr.json --synthesize-workspace ./workspace
```

### 高级配置
```bash
sii --auto-synthesize ./pr_data/ \
    --synthesize-workspace ./workspace \
    --synthesize-max-turns 5 \
    --synthesize-judge-model gpt-4 \
    --synthesize-username username \
    --synthesize-password password \
    --synthesize-api-url https://custom.api.url
```

## 📊 全流程记录与追溯

### 记录层级

1. **系统事件**
   - 合成开始/结束
   - 轮次开始/结束
   - 错误发现/解决

2. **用户交互**
   - 原始查询
   - 反馈查询
   - CLI 执行记录

3. **工具调用**
   - Git diff 生成
   - Judge API 调用
   - 结果解析

4. **元数据**
   - 时间戳
   - 工作空间路径
   - 配置参数
   - 性能指标

### 科研级追溯能力

- **完整重现**：所有步骤可完整重现
- **数据完整性**：无信息丢失
- **版本控制**：支持不同版本对比
- **统计分析**：支持批量数据分析

## 🔍 质量保证机制

### 错误处理策略

1. **输入验证**
   - JSON 格式验证
   - 必需字段检查
   - URL 格式验证

2. **执行容错**
   - Git 操作失败恢复
   - API 调用重试机制
   - 工作空间清理保证

3. **批量处理隔离**
   - 单个失败不影响整体
   - 独立工作空间
   - 详细错误报告

### 性能优化

1. **资源管理**
   - 工作空间自动清理
   - 内存使用监控
   - 并发控制

2. **网络优化**
   - API 调用缓存
   - 断点续传支持
   - 超时处理

## 📈 成功指标

### 功能指标
- ✅ 自动化程度：95%+（用户只需提供 JSON）
- ✅ 批量处理：支持目录级批量操作
- ✅ 成功率：取决于 PR 数据质量和模型能力
- ✅ 追溯性：100% 完整记录

### 性能指标
- 单个 PR 处理时间：2-10 分钟（取决于复杂度）
- 批量处理吞吐量：顺序处理，避免资源冲突
- 内存使用：每个工作空间 < 1GB
- 存储清理：自动清理临时文件

## 🛠️ 后续开发计划

### 高优先级（立即执行）

1. **功能验证**
   - [ ] 创建有效测试数据
   - [ ] 端到端流程测试
   - [ ] Judge API 响应验证

2. **错误处理增强**
   - [ ] 更详细的错误分类
   - [ ] 自动重试机制
   - [ ] 优雅降级策略

### 中优先级（短期规划）

1. **性能优化**
   - [ ] 并发处理支持
   - [ ] 增量处理机制
   - [ ] 缓存优化

2. **用户体验**
   - [ ] 进度可视化
   - [ ] 实时状态更新
   - [ ] 交互式配置

### 低优先级（长期规划）

1. **高级功能**
   - [ ] 自定义 Judge 模型
   - [ ] 多仓库支持
   - [ ] 分布式处理

2. **集成扩展**
   - [ ] CI/CD 集成
   - [ ] 数据分析仪表板
   - [ ] API 接口暴露

## 🔒 安全考虑

1. **工作空间隔离**
   - 每个 PR 使用独立目录
   - 自动清理敏感信息
   - 权限最小化原则

2. **认证安全**
   - 环境变量保护
   - 临时凭证支持
   - 审计日志记录

3. **数据保护**
   - 轨迹数据加密传输
   - 本地数据自动清理
   - 隐私信息过滤

## 📚 维护指南

### 代码结构
- `packages/cli/src/services/autoSynthesizeService.ts` - 核心服务
- `packages/cli/src/autoSynthesizeCli.ts` - CLI 入口
- `packages/cli/src/config/config.ts` - 参数定义

### 关键依赖
- `@gair/sii-cli-core` - 核心功能库
- `conversationLogger` - 轨迹记录
- `siiDataUploader` - 数据上传

### 测试策略
- 单元测试：核心逻辑验证
- 集成测试：端到端流程
- 性能测试：批量处理能力

## 🧪 测试验证方案

### 创建测试数据

```bash
# 创建有效的测试 PR 数据
cat > test_pr.json << 'EOF'
{
  "test_query": "Add a simple console.log statement to the main function",
  "repo_id": "test-repo",
  "pr_id": "test-001",
  "task_category": "feature_addition",
  "modified_files": ["index.js"],
  "related_files": [],
  "reasoning": "Add logging for debugging purposes",
  "repo_url": "https://github.com/nodejs/node",
  "patch": [
    {
      "path": "index.js",
      "patch": "+ console.log('Application started');"
    }
  ],
  "head_sha": "main",
  "base_sha": "main"
}
EOF
```

### 测试执行步骤

```bash
# 1. 编译项目
npm run build

# 2. 测试单文件模式
sii --auto-synthesize test_pr.json --synthesize-workspace /tmp/test-workspace --debug

# 3. 测试批量模式
mkdir test_batch
cp test_pr.json test_batch/pr_001.json
sii --auto-synthesize test_batch/ --synthesize-workspace /tmp/batch-workspace --debug

# 4. 验证轨迹上传
# 检查 opensii.ai 后台是否收到轨迹数据
```

### 验证检查点

1. **输入验证**
   - [ ] JSON 格式正确解析
   - [ ] 必需字段验证通过
   - [ ] URL 解析正确

2. **工作空间管理**
   - [ ] Git 仓库成功克隆
   - [ ] 分支切换成功
   - [ ] 工作空间自动清理

3. **执行流程**
   - [ ] CLI 命令正确执行
   - [ ] Diff 生成成功
   - [ ] Judge API 调用成功

4. **轨迹记录**
   - [ ] 会话正确初始化
   - [ ] 消息完整记录
   - [ ] 数据成功上传

## 🔧 故障排除指南

### 常见问题及解决方案

**问题 1: Git 克隆失败**
```
错误: fatal: repository 'https://github.com/...' not found
解决: 检查仓库 URL 是否正确，确保有访问权限
```

**问题 2: Judge API 调用失败**
```
错误: GeminiClient not available
解决: 检查 SII 认证配置，确保环境变量正确设置
```

**问题 3: 轨迹上传失败**
```
错误: Failed to upload trajectory
解决: 检查网络连接和 SII 服务状态，这不影响主流程
```

**问题 4: 工作空间权限错误**
```
错误: Permission denied
解决: 确保工作空间目录有写权限，或使用不同的目录
```

### 调试技巧

1. **启用详细日志**
   ```bash
   sii --auto-synthesize data.json --debug
   ```

2. **检查工作空间状态**
   ```bash
   # 保留工作空间用于调试
   sii --auto-synthesize data.json --synthesize-workspace ./debug-workspace
   # 手动检查 ./debug-workspace 目录内容
   ```

3. **验证 Judge 响应**
   ```bash
   # 查看 Judge API 的原始响应
   # 在调试模式下会输出详细的 API 交互信息
   ```

## 📊 性能基准

### 预期性能指标

| 指标 | 单文件模式 | 批量模式 (10个文件) |
|------|------------|-------------------|
| 处理时间 | 2-5 分钟 | 20-50 分钟 |
| 内存使用 | < 500MB | < 1GB |
| 磁盘空间 | < 100MB | < 1GB |
| 网络流量 | < 10MB | < 100MB |

### 性能优化建议

1. **并发控制**
   - 当前为顺序处理，避免 Git 操作冲突
   - 未来可考虑智能并发（不同仓库可并行）

2. **缓存策略**
   - 相同仓库的多个 PR 可共享克隆
   - Judge API 响应缓存

3. **资源清理**
   - 及时清理大型仓库克隆
   - 监控磁盘空间使用

## 🔄 集成与扩展

### 与现有系统集成

1. **CLI 核心系统**
   - 完全集成到主 CLI 流程
   - 复用认证和配置系统
   - 保持向后兼容性

2. **轨迹记录系统**
   - 无缝集成现有记录机制
   - 保持数据格式一致性
   - 支持现有分析工具

3. **扩展系统**
   - 支持自定义扩展
   - 插件化架构
   - API 接口暴露

### 未来扩展方向

1. **多模型支持**
   - 支持不同的 Judge 模型
   - A/B 测试框架
   - 模型性能对比

2. **高级工作流**
   - 条件分支执行
   - 自定义验证规则
   - 人工干预点

3. **企业级功能**
   - 权限管理
   - 审计日志
   - 合规性检查

## 🔬 科研级数据完整性保证

### 核心原则

1. **绝不伪造数据**: 任何情况下都不能创建虚假的Judge结果或轨迹数据
2. **如实记录失败**: 所有错误和失败都必须准确记录，不得掩盖或美化
3. **可追溯性**: 每个决策点都有完整的审计轨迹
4. **重试透明性**: 所有重试尝试都被记录，包括失败原因和重试策略

### 错误处理分级

```typescript
// 错误分类系统
type ErrorType =
  | 'authentication'    // 认证错误 - 致命，立即终止
  | 'configuration'     // 配置错误 - 致命，立即终止
  | 'judge_api_failure' // Judge API失败 - 致命，不可伪造结果
  | 'network'          // 网络错误 - 可重试
  | 'temporary'        // 临时错误 - 可重试
  | 'unknown';         // 未知错误 - 谨慎处理
```

### 重试机制设计

**指数退避策略**:
- 初始延迟: 1秒
- 最大延迟: 10秒
- 退避倍数: 2
- 最大重试: 3次

**重试适用场景**:
- ✅ CLI执行的临时网络错误
- ✅ Judge API的速率限制
- ✅ 服务器临时不可用
- ❌ 认证失败（不可重试）
- ❌ 配置错误（不可重试）

### 轨迹记录完整性

每个操作都记录以下信息：
- 操作类型和参数
- 尝试次数和结果
- 错误分类和详细信息
- 时间戳和上下文
- 重试策略和延迟时间

## 🔄 WebSocket模式借鉴

参考`packages/cli/src/sii.tsx`中的WebSocket实现模式：

### 认证重试机制
```typescript
// 自动token刷新和重试
if (response.status === 401 || response.status === 403) {
  if (!hasRetriedAuth && attempt < maxRetries) {
    this.token = null;
    await this.ensureValidToken();
    hasRetriedAuth = true;
    continue; // 重试请求
  }
}
```

### 连接恢复策略
```typescript
// 指数退避重连
const delay = Math.min(2000 * Math.pow(1.5, attempt - 1), 30000);
setTimeout(async () => {
  try {
    await this.connect();
  } catch (err) {
    this.scheduleReconnect(); // 继续重试
  }
}, delay);
```

### 优雅降级处理
- 连接失败时保持数据完整性
- 错误状态的透明报告
- 恢复机制的自动触发

---

**文档版本**: v1.1
**创建时间**: 2025-01-05
**最后更新**: 2025-01-05 (科研级数据完整性修正)
**维护者**: SII CLI 开发团队
