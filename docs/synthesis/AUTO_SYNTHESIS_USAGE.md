# SII CLI 自动数据合成模式使用指南

## 概述

自动数据合成模式允许您自动化处理PR数据，通过CLI执行代码修改，并使用Judge API评估结果质量。整个过程高度自动化且可追溯。

## 功能特性

✅ **自动路径检测** - 自动判断单文件/批量模式  
✅ **科研级轨迹记录** - 完整过程记录，可上传至opensii.ai  
✅ **Judge集成** - 自动评估代码质量并迭代改进  
✅ **工作空间隔离** - 安全的Git仓库克隆和管理  
✅ **高度可配置** - 灵活的参数配置选项  

## 快速开始

### 1. 准备PR数据文件

创建JSON文件，格式如下：

```json
{
  "test_query": "Fix the bug in user authentication",
  "repo_id": "12345",
  "pr_id": "678", 
  "task_category": "bug_fix",
  "modified_files": ["src/auth.js", "tests/auth.test.js"],
  "related_files": ["src/user.js"],
  "reasoning": "The authentication logic has a null pointer exception",
  "repo_url": "https://github.com/example/repo",
  "patch": [
    {
      "path": "src/auth.js",
      "patch": "- return user;\n+ return user || null;"
    }
  ],
  "head_sha": "abc123",
  "base_sha": "def456"
}
```

### 2. 基础使用

```bash
# 单文件处理
sii --auto-synthesize pr.json --synthesize-workspace ./workspace

# 批量处理（自动检测）
sii --auto-synthesize ./pr_data/ --synthesize-workspace ./workspace
```

### 3. 高级配置

```bash
# 完整配置示例
sii --auto-synthesize ./pr_data/ \
    --synthesize-workspace ./workspace \
    --synthesize-max-turns 5 \
    --synthesize-git-timeout-minutes 45 \
    --synthesize-execution-timeout-minutes 60 \
    --synthesize-judge-model gpt-4 \
    --synthesize-username your_username \
    --synthesize-password your_password \
    --yolo
```

## 参数说明

| 参数 | 描述 | 默认值 |
|------|------|--------|
| `--auto-synthesize` | JSON文件或目录路径 | 必需 |
| `--synthesize-workspace` | 工作空间目录 | `./synthesis-workspace` |
| `--synthesize-max-turns` | 最大迭代轮数 | `3` |
| `--synthesize-git-timeout-minutes` | Git操作超时时间（分钟，-1禁用） | `30` |
| `--synthesize-execution-timeout-minutes` | 模型执行超时时间（分钟，-1禁用） | `30` |
| `--synthesize-judge-model` | Judge模型覆盖 | 使用主模型 |
| `--synthesize-username` | SII用户名覆盖 | 可选 |
| `--synthesize-password` | SII密码覆盖 | 可选 |
| `--synthesize-api-url` | SII API URL覆盖 | 可选 |

## 执行流程

1. **初始化** - 解析输入，设置轨迹记录
2. **仓库设置** - 克隆仓库，切换分支
3. **执行循环** - CLI执行 → 生成diff → Judge评估 → 反馈迭代
4. **轨迹上传** - 完整过程记录上传至opensii.ai
5. **清理** - 自动清理工作空间

## 输出示例

```
🚀 Starting Auto-Synthesis Mode
📁 Input: ./pr_data/
🏠 Workspace: ./workspace
🔄 Max turns: 3
⏰ Git timeout: 30 minutes
⏰ Execution timeout: 30 minutes

📁 Detected directory input - Running in batch mode
🔍 Found 5 JSON files to process

📋 Starting synthesis for: ./pr_data/pr_123.json
🔄 Cloning repository: https://github.com/example/repo
🔄 Checking out base SHA: def456
📝 Initialized trajectory session: synthesis-123-1645123456

🔄 Turn 1/3
🚀 Executing CLI command (Turn 1): "Fix the bug in user authentication"
🔍 Calling Judge API for patch evaluation
⚠️ Turn 1: Found 2 critical errors

🔄 Turn 2/3  
💬 Providing feedback for next iteration
🚀 Executing CLI command (Turn 2): "Please fix the following critical errors..."
✅ Turn 2: No critical errors found - SUCCESS!

📤 Successfully uploaded trajectory for synthesis-123-1645123456
📊 Session stats: 12 messages, 8 events
🧹 Cleaned up workspace: ./workspace/repo-123-1645123456

📊 SYNTHESIS RESULTS SUMMARY
═══════════════════════════════
📈 Total processed: 5
✅ Successful: 4
❌ Failed: 0
⏰ Total timeouts: 1
  📥 Git timeouts: 1
  🤖 Execution timeouts: 0
📊 Success rate: 80.0%

📋 DETAILED RESULTS:
  ✅ pr_123: 2 turns - SUCCESS
  ✅ pr_124: 1 turns - SUCCESS  
  ✅ pr_125: 3 turns - SUCCESS
  ✅ pr_126: 2 turns - SUCCESS
  📥 pr_127: 0 turns - GIT_TIMEOUT (Git operations timed out after 30 minutes)
```

## 轨迹记录

每次合成过程都会生成详细的轨迹记录，包含：

- **系统事件** - 合成开始/结束，轮次开始等
- **用户查询** - 原始测试查询和反馈查询
- **工具调用** - git diff生成，Judge API调用
- **Judge结果** - 完整的错误分析和建议

轨迹自动上传至opensii.ai，可用于：
- 训练数据收集
- 过程分析和优化  
- 科研实验追溯

## 故障排除

### 常见问题

**Q: "GeminiClient not available" 错误**  
A: 请确保已正确配置SII认证信息，检查环境变量或使用覆盖参数。

**Q: Git克隆失败**  
A: 检查网络连接和仓库URL，确保有访问权限。

**Q: Judge API调用失败**  
A: 检查模型配置和API访问权限，可尝试使用不同的Judge模型。

**Q: 轨迹上传失败**  
A: 这不会影响主流程，检查SII配置和网络连接。

### 超时控制

#### 双层超时机制

系统采用双层超时控制，精确区分不同操作阶段：

```bash
# 基础超时配置
sii --auto-synthesize pr.json \
    --synthesize-git-timeout-minutes 45 \      # Git操作超时：克隆、切换分支等
    --synthesize-execution-timeout-minutes 30   # 模型执行超时：整个合成循环

# 禁用超时（用于调试或特殊场景）
sii --auto-synthesize pr.json \
    --synthesize-git-timeout-minutes -1 \      # 禁用Git超时
    --synthesize-execution-timeout-minutes -1   # 禁用执行超时
```

#### 超时类型说明

| 超时类型 | 图标 | 作用范围 | 默认值 | 典型场景 |
|----------|------|----------|--------|----------|
| **Git超时** | 📥 | 仓库克隆、分支切换 | 30分钟 | 大仓库下载、网络慢 |
| **执行超时** | 🤖 | 完整合成流程（所有轮次） | 30分钟 | 模型响应慢、复杂任务 |
| **禁用超时** | ⚪ | 设置为-1时无限等待 | 调试模式 | 开发调试、特殊任务 |

#### 超时配置指南

**大仓库处理**:
```bash
# 大仓库可能需要更长Git超时
sii --auto-synthesize pr.json \
    --synthesize-git-timeout-minutes 60 \
    --synthesize-execution-timeout-minutes 30
```

**复杂任务处理**:
```bash
# 复杂任务需要更长执行时间
sii --auto-synthesize pr.json \
    --synthesize-git-timeout-minutes 30 \
    --synthesize-execution-timeout-minutes 90
```

**批量处理优化**:
```bash
# 批量处理时平衡效率和成功率
sii --auto-synthesize batch_data/ \
    --synthesize-git-timeout-minutes 45 \
    --synthesize-execution-timeout-minutes 45 \
    --synthesize-max-turns 5
```

**调试模式**:
```bash
# 开发调试时禁用所有超时
sii --auto-synthesize debug_case.json \
    --synthesize-git-timeout-minutes -1 \
    --synthesize-execution-timeout-minutes -1 \
    --debug
```

#### 超时状态识别

输出中的超时状态标识：
- `📥 GIT_TIMEOUT`: Git操作超时，通常是仓库下载问题
- `🤖 EXECUTION_TIMEOUT`: 模型执行超时，通常是任务复杂或API响应慢
- `✅ SUCCESS`: 正常完成，无超时
- `❌ FAILED`: 失败但非超时原因

### Judge API 配置

#### 基础配置
```bash
# 使用默认Judge模型（与主模型相同）
sii --auto-synthesize pr.json --synthesize-workspace ./workspace

# 使用专门的Judge模型  
sii --auto-synthesize pr.json \
    --synthesize-judge-model "gpt-4" \
    --synthesize-judge-temperature 0.05
```

#### 高级配置
```bash
# 使用自定义Judge系统提示词
sii --auto-synthesize pr.json \
    --synthesize-judge-system-prompt "./custom-judge-prompt.txt"

# 完整的Judge配置示例（含超时控制）
sii --auto-synthesize batch_data/ \
    --synthesize-workspace ./workspace \
    --synthesize-git-timeout-minutes 45 \
    --synthesize-execution-timeout-minutes 60 \
    --synthesize-judge-model "claude-sonnet" \
    --synthesize-judge-temperature 0.1 \
    --synthesize-judge-system-prompt "./strict-judge.txt" \
    --synthesize-max-turns 5
```

#### Judge隔离保证
- ✅ **完全隔离**: 每次评估使用全新客户端实例
- ✅ **无历史污染**: Judge无法访问任何对话历史  
- ✅ **无工具调用**: Judge专注于纯评估，无工具能力
- ✅ **参数化配置**: 支持不同模型和温度设置
- ✅ **资源清理**: 评估完成后立即销毁客户端

#### 可用的Judge配置参数

| 参数 | 类型 | 默认值 | 说明 |
|------|------|--------|------|
| `--synthesize-judge-model` | string | (主模型) | Judge使用的模型名称 |
| `--synthesize-judge-temperature` | number | 0.1 | Judge评估的温度参数(0-1) |
| `--synthesize-judge-system-prompt` | string | (内置) | 自定义Judge系统提示词文件路径 |

#### 自定义Judge提示词示例

创建 `strict-judge.txt`:
```
You are a strict code reviewer focused on finding critical bugs and security issues.

REQUIREMENTS:
- Flag ANY potential security vulnerability
- Check for memory leaks and resource issues  
- Verify proper error handling
- Ensure input validation

OUTPUT ONLY in JSON format: {"critical_errors": [...]}
```

### 调试模式

使用 `--debug` 参数启用调试输出：

```bash
sii --auto-synthesize data.json --synthesize-workspace ./workspace --debug
```

## 最佳实践

1. **工作空间管理** - 使用专用的工作空间目录，避免与现有项目冲突
2. **超时配置优化**:
   - 大仓库：增加Git超时至45-60分钟
   - 复杂任务：增加执行超时至60-90分钟  
   - 批量处理：平衡超时时间和处理效率
3. **批量处理策略** - 对于大量PR数据，考虑分批处理以避免资源竞争
4. **错误分析** - 查看失败的轨迹记录，区分超时类型并调整配置
5. **参数调优** - 根据项目特点调整最大轮数、超时时间和模型选择

## 贡献和反馈

如发现问题或有改进建议，请通过以下方式反馈：
- GitHub Issues
- 内部反馈渠道
- 轨迹记录分析

---

**注意**：此功能处于活跃开发阶段，API和参数可能会有变化。建议定期查看更新文档。