# SII CLI 自动数据合成模式开发记录

## 核心实现状态

### ✅ 已完成的功能
- **CLI参数解析** - 完整实现auto-synthesize相关参数
- **核心服务类** - AutoSynthesizeService和JudgeApiClient
- **轨迹记录集成** - 复用现有conversationLogger和siiDataUploader
- **批量/单文件自动检测** - 基于文件类型自动判断处理模式
- **工作空间管理** - Git仓库克隆和分支切换
- **Judge API集成** - 代码质量评估和反馈循环
- **完整用户文档** - AUTO_SYNTHESIS_USAGE.md

### 🔧 当前修复中的问题

#### 1. Repository URL解析问题 (关键)
**问题**: 代码试图克隆PR链接而不是仓库URL
**位置**: `packages/cli/src/services/autoSynthesizeService.ts:194-235`
**解决方案**: 已添加`parseRepositoryUrl()`方法处理PR链接解析

```typescript
// 修复前: 直接使用prData.repo_url
await execAsync(`git clone ${prData.repo_url} .`, { cwd: workspacePath });

// 修复后: 解析并验证URL
const repoUrl = this.parseRepositoryUrl(prData.repo_url);
await execAsync(`git clone ${repoUrl} .`, { cwd: workspacePath });
```

#### 2. TypeScript诊断警告
- `GitService`未使用 (Line 10:18) - 可移除
- `workspacePath`未使用 (Line 515:5) - 需检查
- 不必要的await (Line 672:20) - 需清理

### 📁 核心文件结构

```
packages/cli/src/
├── config/
│   └── config.ts                    # CLI参数扩展
├── services/
│   └── autoSynthesizeService.ts     # 核心服务实现
├── autoSynthesizeCli.ts            # CLI入口点
└── sii.tsx                         # 主CLI文件修改

packages/core/src/telemetry/
├── conversationLogger.ts           # 轨迹记录 (复用)
└── siiDataUploader.ts              # 数据上传 (复用)
```

### 🔄 完整的数据处理流程

1. **输入验证**: 自动检测文件/目录，解析PR JSON数据
2. **仓库设置**: 解析repo_url，克隆到隔离工作空间
3. **轨迹初始化**: 使用conversationLogger启动科研级记录
4. **执行循环**: CLI执行 → diff生成 → Judge评估 → 反馈迭代
5. **结果处理**: 记录成功/失败，上传轨迹数据
6. **清理**: 自动清理工作空间目录

### 📋 JSON数据格式标准

```json
{
  "test_query": "描述任务的字符串",
  "repo_id": "仓库标识符",
  "pr_id": "PR标识符", 
  "task_category": "任务类别",
  "modified_files": ["文件路径数组"],
  "related_files": ["相关文件数组"],
  "reasoning": "任务原因说明",
  "repo_url": "仓库URL (支持PR链接自动解析)",
  "patch": [{"path": "文件路径", "patch": "diff内容"}],
  "head_sha": "HEAD commit SHA",
  "base_sha": "BASE commit SHA"
}
```

### 🛠️ CLI命令参考

```bash
# 基础使用
sii --auto-synthesize pr.json --synthesize-workspace ./workspace

# 批量处理 
sii --auto-synthesize ./pr_data/ --synthesize-workspace ./workspace

# 高级配置
sii --auto-synthesize ./pr_data/ \
    --synthesize-workspace ./workspace \
    --synthesize-max-turns 5 \
    --synthesize-judge-model gpt-4 \
    --synthesize-username username \
    --synthesize-password password \
    --yolo
```

## 🚨 已知问题与解决方案

### 问题1: Repository URL解析错误
**错误**: `fatal: repository 'https://github.com/org/repo/pull/123/' not found`
**原因**: PR URL被直接用于git clone
**状态**: ✅ 已修复 - 实现parseRepositoryUrl()方法

### 问题2: 测试数据无效
**问题**: 测试用的repo_url指向不存在的仓库
**解决**: 需要使用真实存在的GitHub仓库进行测试

### 问题3: TypeScript编译警告
**状态**: 🔧 需清理 - 移除未使用的imports和variables

## 🧪 测试建议

### 创建有效测试数据
```bash
# 使用真实的GitHub仓库
echo '{
  "test_query": "Add console.log statement", 
  "repo_id": "nodejs",
  "pr_id": "test",
  "repo_url": "https://github.com/nodejs/node",
  "base_sha": "main",
  "head_sha": "main",
  "modified_files": ["test.js"],
  "related_files": [],
  "patch": [{"path": "test.js", "patch": "+ console.log(\"test\");"}]
}' > valid_test_pr.json
```

### 测试命令序列
```bash
# 1. 编译代码
npm run build

# 2. 测试基础功能
sii --auto-synthesize valid_test_pr.json --synthesize-workspace /tmp/test-ws

# 3. 测试批量处理
mkdir test_batch && cp valid_test_pr.json test_batch/
sii --auto-synthesize test_batch/ --synthesize-workspace /tmp/batch-ws
```

## 🎯 下一步开发优先级

### 高优先级 (立即修复)
1. **清理TypeScript警告** - 移除未使用代码
2. **验证轨迹记录** - 确保conversationLogger集成正确
3. **测试Judge API** - 验证代码质量评估流程

### 中优先级 (功能完善)
1. **错误处理增强** - 更好的Git操作错误处理
2. **并发控制** - 批量处理时的资源管理
3. **进度报告** - 批量处理进度可视化

### 低优先级 (优化改进)
1. **性能优化** - 大批量数据处理优化
2. **配置验证** - 更严格的输入数据验证
3. **日志分级** - 不同详细程度的日志输出

## 🔍 核心代码位置

### AutoSynthesizeService核心方法
```typescript
// packages/cli/src/services/autoSynthesizeService.ts

// 主要处理方法
async processPRData(jsonPath: string): Promise<SynthesisResult>
async processBatch(directoryPath: string): Promise<SynthesisResult[]> 

// 关键私有方法
private parseRepositoryUrl(url: string): string  // URL解析
private setupRepoWorkspace(prData: PRData): Promise<string>  // 仓库设置
private executeSynthesisLoop(...): Promise<SynthesisResult>  // 主执行循环
```

### CLI集成点
```typescript
// packages/cli/src/sii.tsx:251-253
if (argv.autoSynthesize) {
  const { runAutoSynthesize } = await import('./autoSynthesizeCli.js');
  return runAutoSynthesize(config, argv);
}
```

## 📊 架构决策记录

### 决策1: 复用现有轨迹系统
**选择**: conversationLogger + siiDataUploader
**原因**: 避免重复开发，确保数据格式一致性
**影响**: 需要适配现有API而不是设计新接口

### 决策2: 自动检测处理模式  
**选择**: 基于文件系统类型自动判断
**原因**: 简化用户接口，减少参数复杂度
**实现**: `fs.statSync(inputPath).isDirectory()`

### 决策3: YOLO模式集成
**选择**: 复用现有nonInteractive CLI执行
**原因**: 保持执行行为一致性
**好处**: 自动批准所有操作，无需人工干预

## 💾 重要提醒

1. **科研级轨迹记录** - 每个步骤都必须完整记录，确保可追溯性
2. **向后兼容** - 不破坏现有CLI功能和接口
3. **安全隔离** - 每个PR处理使用独立工作空间
4. **资源清理** - 处理完成后自动清理临时文件
5. **错误恢复** - 单个PR失败不应影响批量处理的其他项目

---

**文档创建时间**: $(date)
**分支**: compress  
**最后修改**: packages/cli/src/services/autoSynthesizeService.ts (Repository URL解析修复)
**编译状态**: ✅ 通过 (有TypeScript警告需清理)
**下次启动**: 先清理TypeScript警告，然后创建有效测试数据验证完整流程