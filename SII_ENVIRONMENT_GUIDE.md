# SII CLI 环境变量配置指南

## 🎯 概述

SII CLI 现在使用独立的 `SII_` 前缀环境变量系统，确保与其他工具的环境变量不冲突，并提供更高的安全性。

## 🔧 环境变量配置

### 必需的环境变量

```bash
# OpenAI API 密钥（必需）
export SII_OPENAI_API_KEY="your-openai-api-key"

# OpenAI 模型（必需）
export SII_OPENAI_MODEL="gpt-4"
```

### 可选的环境变量

```bash
# OpenAI API 端点（可选，默认为官方端点）
export SII_OPENAI_BASE_URL="https://api.openai.com/v1"
```

## 🚀 快速设置

### 方法 1: 手动设置

#### macOS/Linux (Bash/Zsh)

```bash
# 临时设置（当前会话）
export SII_OPENAI_API_KEY="your-api-key"
export SII_OPENAI_MODEL="gpt-4"

# 永久设置（添加到 ~/.bashrc 或 ~/.zshrc）
echo 'export SII_OPENAI_API_KEY="your-api-key"' >> ~/.bashrc
echo 'export SII_OPENAI_MODEL="gpt-4"' >> ~/.bashrc
source ~/.bashrc
```

#### Windows PowerShell

```powershell
# 临时设置（当前会话）
$env:SII_OPENAI_API_KEY="your-api-key"
$env:SII_OPENAI_MODEL="gpt-4"

# 永久设置（添加到 PowerShell 配置文件）
notepad $PROFILE
# 在打开的文件中添加上述环境变量设置
```

#### Windows CMD

```cmd
set SII_OPENAI_API_KEY=your-api-key
set SII_OPENAI_MODEL=gpt-4
```

### 方法 2: 自动迁移（适用于现有用户）

如果您之前使用传统的 `OPENAI_*` 环境变量，可以使用自动迁移功能：

```bash
# 启动 SII CLI，系统会自动检测传统环境变量并提示迁移

# 或者使用一键迁移命令
/config migrate --auto
```

## 📋 配置管理命令

### 查看配置状态

```bash
/config env-status
```

### 获取设置指南

```bash
/config env-guide
```

### 迁移传统配置

```bash
# 查看迁移指导
/config migrate

# 自动迁移（如果条件满足）
/config migrate --auto
```

## 🔍 配置验证

### 检查配置是否正确

启动 SII CLI 后，系统会自动显示配置状态：

```
⚙️ SII CLI 配置状态
============================================================
当前 SII 配置：
- API 密钥: ✅ 已设置
- 模型: ✅ gpt-4
- API 端点: ⚪ 使用默认

配置状态： ✅ 完整
============================================================
```

### 常见问题排查

1. **配置不完整**
   - 确保设置了 `SII_OPENAI_API_KEY` 和 `SII_OPENAI_MODEL`
   - 运行 `/config env-status` 查看详细状态

2. **环境变量未生效**
   - 重启终端或运行 `source ~/.bashrc`
   - 确保使用正确的 `SII_` 前缀

3. **API 密钥无效**
   - 检查 API 密钥格式是否正确
   - 确保 API 密钥有效且有足够的配额

## 🛡️ 安全性特性

### API 密钥保护

- 所有显示 API 密钥的地方都使用安全掩码（如 `sk-...abc123`）
- 迁移命令使用占位符而不是真实密钥值
- 状态报告不会泄露完整的敏感信息

### 配置隔离

- SII CLI 只读取 `SII_` 前缀的环境变量
- 传统环境变量仅用于检测和迁移提示
- 避免与其他工具的环境变量冲突

## 🔄 从传统配置迁移

### 自动检测和提示

当系统检测到传统的 `OPENAI_*` 环境变量时，会自动显示迁移建议：

```
🔄 SII CLI 配置迁移建议
============================================================
检测到传统的 OpenAI 环境变量配置

为了避免与其他工具冲突，SII CLI 使用 SII_ 前缀的环境变量。
检测到以下传统环境变量：

  OPENAI_API_KEY: sk-...def
  OPENAI_MODEL: gpt-4

建议的迁移命令：

  export SII_OPENAI_API_KEY="your-api-key"
  export SII_OPENAI_MODEL="gpt-4"

💡 运行 `/config migrate` 获取详细的迁移指导
============================================================
```

### 一键迁移

```bash
# 自动复制传统环境变量到 SII 前缀变量
/config migrate --auto
```

迁移条件：

- 必须有完整的传统环境变量配置（至少有 `OPENAI_API_KEY`）
- SII 环境变量尚未设置（避免覆盖现有配置）

## 🎯 推荐的模型选项

```bash
# 最新的 GPT-4 模型
export SII_OPENAI_MODEL="gpt-4"

# GPT-4 Omni 模型
export SII_OPENAI_MODEL="gpt-4o"

# 更快更便宜的选择
export SII_OPENAI_MODEL="gpt-3.5-turbo"
```

## 💡 最佳实践

1. **使用 .env 文件**（可选）

   ```bash
   # 创建 .env 文件
   echo "SII_OPENAI_API_KEY=your-api-key" > .env
   echo "SII_OPENAI_MODEL=gpt-4" >> .env

   # 加载环境变量
   source .env
   ```

2. **团队协作**
   - 在项目文档中说明所需的 SII 环境变量
   - 提供 `.env.example` 文件作为模板
   - 确保 `.env` 文件不被提交到版本控制

3. **CI/CD 集成**
   ```yaml
   # GitHub Actions 示例
   env:
     SII_OPENAI_API_KEY: ${{ secrets.SII_OPENAI_API_KEY }}
     SII_OPENAI_MODEL: 'gpt-4'
   ```

## 🆘 获取帮助

如果遇到配置问题，可以：

1. 运行 `/config env-status` 查看详细状态
2. 运行 `/config env-guide` 获取设置指南
3. 运行 `/config migrate` 获取迁移帮助

---

**注意**: SII CLI 现在完全独立于传统的 OpenAI 环境变量，确保了更好的安全性和兼容性。
