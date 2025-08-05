# Sii CLI

Sii CLI 是由 Sii Group 开发的交互式命令行工具，专门用于软件工程任务。它是一个基于 AI 的智能助手，可以帮助开发者高效、安全地完成各种编程任务。

## 功能特性

- 🤖 **AI 驱动的代码助手**：基于先进的 AI 模型，提供智能的代码分析、生成和修改建议
- 🔧 **多语言支持**：支持 TypeScript、JavaScript、Python、Go 等多种编程语言
- 🛡️ **安全沙箱环境**：提供多种沙箱选项，确保代码执行的安全性
- 📦 **项目感知**：自动识别项目结构和约定，提供符合项目规范的建议
- 🎨 **现代化 UI**：基于 React 和 Ink 构建的美观命令行界面
- 🔍 **智能搜索**：强大的代码搜索和分析功能

## 系统要求

- **Node.js**: >= 20.0.0
- **操作系统**: Linux, macOS, Windows
- **Git**: 用于版本控制功能

## 安装

### 从源码构建

1. **克隆仓库**
   ```bash
   git clone https://github.com/GAIR-NLP/sii-cli.git
   cd sii-cli
   ```

2. **安装依赖**
   ```bash
   npm install
   ```

3. **构建项目**
   ```bash
   npm run build
   # 或者全局安装
   npm install -g .
   ```

4. **运行 CLI**
   ```bash
   npm start
   # 或者如果已经全局安装
   # sii
   ```

## 使用方法

### 基本命令

启动 Sii CLI：
```bash
npm start
# 或者如果已经全局安装
# sii
```

### 调试模式

启动调试模式：
```bash
npm run debug
```

### 沙箱环境

Sii CLI 支持多种沙箱环境以确保代码执行的安全性：

#### macOS Seatbelt
在 macOS 上，默认使用 Seatbelt 沙箱：
```bash
# 设置环境变量启用沙箱
export GEMINI_SANDBOX=true
```

#### 容器沙箱（推荐）
支持 Docker 或 Podman：
```bash
# 使用 Docker
export GEMINI_SANDBOX=docker

# 使用 Podman  
export GEMINI_SANDBOX=podman

# 构建沙箱容器
npm run build:all
```

## 项目结构

```
sii-cli/
├── packages/
│   ├── cli/           # 命令行界面
│   ├── core/          # 核心逻辑
│   └── vscode-ide-companion/  # VS Code 扩展
├── scripts/           # 构建和开发脚本
├── integration-tests/ # 集成测试
├── docs/             # 文档
└── .aoneci/          # CI/CD 配置
```

## 开发指南

### 运行测试

```bash
# 运行单元测试
npm run test

# 运行集成测试
npm run test:e2e

# 运行所有测试
npm run test:ci
```

### 代码质量检查

```bash
# 代码格式化
npm run format

# 代码检查
npm run lint

# 类型检查
npm run typecheck

# 完整预检查（推荐在提交前运行）
npm run preflight
```

### 调试

#### VS Code 调试
1. 按 `F5` 启动调试模式
2. 或者运行：
   ```bash
   npm run debug
   ```

#### React DevTools
调试 CLI 的 React UI：
```bash
# 启动开发模式
DEV=true npm start

# 安装并运行 React DevTools
npx react-devtools@4.28.5
```

## 配置

### 环境变量

在项目根目录创建 `.env` 文件：

```bash
# 启用沙箱
GEMINI_SANDBOX=true

# 设置 API 密钥（如果需要）
GEMINI_API_KEY=your_api_key_here

# 调试模式
DEBUG=1

# 开发模式
DEV=true
```

### 沙箱配置

#### 自定义沙箱配置
在项目的 `.sii/` 目录下创建自定义配置：

```bash
# 自定义 Dockerfile
.sii/sandbox.Dockerfile

# 自定义启动脚本
.sii/sandbox.bashrc

# 自定义 macOS 沙箱配置
.sii/sandbox-macos-custom.sb
```

#### 网络代理
配置沙箱网络代理：
```bash
export GEMINI_SANDBOX_PROXY_COMMAND="your_proxy_command"
```

## 贡献指南

我们欢迎社区贡献！请遵循以下步骤：

1. **Fork 仓库**并创建功能分支
2. **遵循代码规范**：
   - 使用 TypeScript
   - 遵循现有的代码风格
   - 编写测试用例
3. **运行预检查**：
   ```bash
   npm run preflight
   ```
4. **提交 Pull Request**

### 代码规范

- 优先使用函数式编程和 React Hooks
- 避免使用 `any` 类型，优先使用 `unknown`
- 使用 ES 模块语法进行封装
- 遵循项目的 TypeScript 和 React 最佳实践

## 许可证

本项目采用 [LICENSE](LICENSE) 文件中指定的许可证。

## 支持

- **问题报告**：请在 [GitHub Issues](https://github.com/GAIR-NLP/sii-cli/issues) 中提交
- **功能请求**：同样在 GitHub Issues 中提交
- **文档**：查看 `docs/` 目录获取更多详细信息

## 更新日志

查看 [ROADMAP.md](ROADMAP.md) 了解项目规划和更新计划。

---

**注意**：本项目正在积极开发中，API 和功能可能会发生变化。建议在生产环境使用前进行充分测试。