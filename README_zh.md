# SII CLI（中文版）

[English README](./README.md) 的中文翻译与同步版。

SII CLI 是由 GAIR-NLP 开发的 AI 认知智能伙伴，围绕 vibe coding 与 research 两大核心场景进行深度优化。不仅是软件开发的 CLI 助手，更面向研究全流程，帮助开发者与研究者更高效、安全地完成从需求理解、实现与调试，到检索、实验与分析的全链路任务。

## 🎯 产品定位与亮点（vibe coding × research）

- 场景专精：聚焦 vibe coding 与 research 两大高频场景，提供端到端的工作流支持（需求/检索 → 实现/实验 → 调试/分析 → 追溯/协作）。
- 专业化模型：基于 GLM 4.5 的场景化 SFT 微调，持续结合真实数据与反馈优化模型效果与成本。
- 模块化协同：
    - Research 侧：Deep Research、Web Search & Fetch、Cognition（extract & upload / search & fetch）
    - Vibe Coding 侧：VSCode 扩展“多重追踪”（命令历史、文件变更、会话管理），以及云端 WebSocket 会话
- 数据飞轮与 Agent：内置 Agent 自动运行与轨迹收集机制，形成“数据合成 → 代理交互 → 训练迭代”的持续进化闭环。
- 可度量评测：自研 Agency Bench，从首轮功能完整性（FTFC）、平均迭代轮数（AIR）、失败率（FR）、Token 消耗（TC）等多维追踪质量与效率。

## 📦 独立可执行文件（无需 Node.js）

最新发布提供独立可执行文件，免除本地安装 Node.js 的需要：

| 平台 | 文件 | 大小（约） |
|------|------:|:---------:|
| 🐧 Linux (x64) | `sii-linux` | ~111MB |
| 🍎 macOS (Intel) | `sii-macos` | ~75MB |
| 🍎 macOS (Apple Silicon) | `sii-macos-arm64` | ~69MB |
| 🪟 Windows (x64) | `sii-windows.exe` | ~125MB |

使用方法示例（Linux/macOS）：

```bash
chmod +x sii-*
./sii-linux --help
```

有关独立可执行文件的详细说明，请参见 `STANDALONE_EXECUTABLES.md`。

## 背景

- **原始项目**：`gemini-cli`（Google 内部项目，含遥测系统）
- **第一派生**：`qwen-code`（在 `gemini-cli` 基础上去除了遥测）
- **当前项目**：`sii-cli`（基于 `qwen-code`，恢复并扩展了遥测系统以便改进产品）

## 主要功能

- 🎛️ 场景化工作流：
    - Vibe Coding：从需求理解 → 代码实现 → 调试优化 → 变更追溯的全链路协作
    - Research：检索与抓取 → 提取与关联 → 实验脚本编写/复现实验 → 结果分析与写作
- 🧠 Cognition 能力：Cognition（extract & upload / search & fetch）支持结构化信息提取、知识检索与复用
- 🔎 Deep Research 与 Web Search & Fetch：强化科研检索、网页抓取与要点总结
- 🧩 VSCode 扩展三重追踪：记录命令历史、文件变更、文件快照，助力可追溯的协作与回放
- 🌐 WebSocket 云端 CLI：打破本地终端限制，支持浏览器远程会话与长任务挂载
- 🤖 AI 驱动的代码助手：代码分析、生成、修改建议
- 🌍 多语言支持：TypeScript、JavaScript、Python、Go 等
- 🛡️安全沙箱：提供多种沙箱选项，降低代码执行风险
- 📦 项目感知：自动识别项目结构与约定
- 🎨 现代命令行 UI：基于 React + Ink
- 🔍 智能搜索与代码查询能力

## 系统要求

- Node.js >= 20.0.0（仅在从源码运行时）
- 操作系统：Linux / macOS / Windows
- Git：用于版本控制相关功能

## 安装

推荐两种方式：使用 npm 全局安装或直接使用独立可执行文件。

### 1) 推荐：通过 npm 全局安装

```bash
npm install -g @gair/sii-cli
sii --version
sii --help
```

如果遇到权限问题，可参见下文“权限与 PATH”部分。

### 2) 无需安装：使用 npx

```bash
npx @gair/sii-cli
```

### 3) 从源码构建（开发人员/打包者）

```bash
git clone https://github.com/GAIR-NLP/sii-cli.git
cd sii-cli
npm install
npm run build && npm run bundle

# 从 bundle 运行
./bundle/sii.js

# 或者全局安装本地构建
npm install -g .
```

#### 干净构建（当更新源码或遇到构建问题时）

```bash
npm run clean
rm -rf node_modules bundle packages/*/dist packages/*/node_modules
npm cache clean --force
npm install
npm run build && npm run bundle
```

## 升级与替换旧包名

如果之前安装过旧包名，先卸载再安装最新包：

```bash
npm uninstall -g @sii-cli/sii-cli
npm uninstall -g @gair/sii-cli
npm cache clean --force
npm install -g @gair/sii-cli
```

## 使用（快速开始）

```bash
# 如果全局安装
sii

# 使用 npx
npx @gair/sii-cli

# 从源码运行
npm start
```

常用命令示例：

```bash
sii --help        # 显示帮助
sii --version     # 显示版本
sii --model gpt-4 # 指定模型
sii --debug       # 调试模式
sii --prompt "Explain this code"  # 非交互式运行
```

## 首次运行与认证

首次运行会显示交互式认证对话，支持两种主要方式：

- OpenAI 兼容 API（包括 OpenAI、OpenRouter、Alibaba Cloud 等）— 输入 API Key、Base URL 与模型
- SII 账号（推荐）— 输入 SII 帐号与密码，可使用 GAIR 的专用模型与搜索能力

认证完成后，配置信息会保存在用户环境中并进行验证。

### 环境变量示例

```bash
export SII_OPENAI_API_KEY="your_api_key"
export SII_OPENAI_BASE_URL="https://api.example.com"
export SII_OPENAI_MODEL="your_model"

# 或者 SII 账号
export SII_USERNAME="your_username"
export SII_PASSWORD="your_password"
export SII_BASE_URL="https://www.opensii.ai/backend"
```

## 会话与 Token 管理

可以通过配置会话令牌上限控制 token 使用：编辑 `~/.sii/config.json`，例如：

```json
{
    "sessionTokenLimit": 32000
}
```

内置会话命令：

- `/compress`：压缩会话历史以节省 token
- `/clear`：清除会话历史
- `/status`：查看当前 token 使用情况

## API 提供商与区域说明

支持多家 OpenAI 兼容服务。推荐使用交互式认证（sii）以便自动验证与配置。

中国大陆用户常用选项：Alibaba Cloud Bailian、ModelScope（包含免费额度）等，示例配置见英文文档。

国际用户可使用 Alibaba Cloud ModelStudio、OpenRouter 等提供商。

## 常见任务举例

- 代码分析、架构梳理、重构建议
- 生成或补全单元测试
- 自动化 Git 操作（生成 changelog、查找 TODO）
- 代码安全审计与敏感信息检测

## 版本发布（简要）

仓库为 monorepo，版本在各 package 之间一致。常用发布脚本：

```bash
npm run release:version patch    # 更新版本号
npm run release:build            # 构建
npm run release:publish          # 发布到 npm
npm run release:git              # 提交并打 tag
```

发布顺序：先发布 core 包（@gair/sii-cli-core），再发布 cli 包（@gair/sii-cli）。

## 故障排查

常见问题与解决：

- 命令未找到：检查 npm 全局路径并添加到 PATH（`npm config get prefix`）
- 权限错误：可使用 `sudo` 或配置 `~/.npm-global` 并更新 PATH
- API 配置错误：运行 `sii` 重新交互式配置或检查 `~/.sii/config.json`
- 构建失败：执行干净构建步骤并重新安装依赖

诊断命令示例：

```bash
node --version
npm --version
which sii
sii --version
cat ~/.sii/config.json
```

## 开发与贡献

欢迎贡献！基本流程：Fork → 新分支 → 实现 → 测试 → 提交 PR。请遵守项目的 TypeScript 风格与测试要求，详见 `CONTRIBUTING.md`。

## 许可证

本项目遵循仓库根目录中的 `LICENSE` 文件中的许可条款。

