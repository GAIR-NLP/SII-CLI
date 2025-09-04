# SII CLI 配置快速参考

## 🎯 优先级规则 (从高到低)

```
1. 🥇 进程环境变量    export SII_USERNAME="user"
2. 🥈 项目配置        ./.sii/.env
3. 🥉 全局配置        ~/.sii/.env  
4. 🏅 系统默认值      代码中定义
```

## 📁 配置文件位置

| 类型 | 路径 | 作用域 | 用途 |
|------|------|--------|------|
| 全局配置 | `~/.sii/.env` | 用户级别 | 默认设置，跨项目共享 |
| 项目配置 | `./.sii/.env` | 项目级别 | 项目特定设置 |

## 🔧 常用命令

```bash
# 查看配置状态
/config config-status

# 迁移到全局配置
/config migrate-to-global

# 重新加载配置
/config reload-env

# 检查环境变量
env | grep SII_
```

## ⚡ 快速设置

### 首次配置 (推荐)
```bash
# 创建全局配置
mkdir -p ~/.sii
cat > ~/.sii/.env << EOF
SII_USERNAME="your-username"
SII_PASSWORD="your-password"
SII_BASE_URL="https://api.example.com"
EOF
```

### 项目特定配置
```bash
# 创建项目配置
mkdir -p .sii
cat > .sii/.env << EOF
SII_USERNAME="project-user"
SII_BASE_URL="https://project.api.example.com"
EOF
```

### 临时覆盖
```bash
# 临时使用不同配置
SII_USERNAME="temp-user" sii

# 或者
export SII_USERNAME="temp-user"
sii
```

## 🐛 故障排除

### 配置没有生效？
```bash
# 1. 检查优先级
env | grep SII_

# 2. 查看配置状态
/config config-status

# 3. 检查文件内容
cat ~/.sii/.env
cat ./.sii/.env
```

### 常见问题
- ❌ Shell 配置覆盖了文件配置
- ❌ 项目配置覆盖了全局配置
- ❌ 文件权限问题
- ❌ 路径错误

## 🔒 安全提示

```bash
# 设置正确的文件权限
chmod 600 ~/.sii/.env
chmod 600 ./.sii/.env

# 添加到 .gitignore
echo '.sii/.env' >> .gitignore
```

## 📋 配置变量

| 变量名 | 必需 | 说明 | 示例 |
|--------|------|------|------|
| `SII_USERNAME` | ✅ | 用户名 | `user@example.com` |
| `SII_PASSWORD` | ✅ | 密码 | `your-password` |
| `SII_BASE_URL` | ✅ | API 地址 | `https://api.example.com` |
| `SII_OPENAI_MODEL` | ❌ | 模型名称 | `gpt-4` |

## 🎨 配置模板

### 基础模板
```bash
# SII CLI Configuration
SII_USERNAME="your-username"
SII_PASSWORD="your-password"
SII_BASE_URL="https://www.opensii.ai/backend"
SII_OPENAI_MODEL="anthropic/claude-sonnet-4"
```

### 开发环境模板
```bash
# Development Environment
SII_USERNAME="dev-user"
SII_PASSWORD="dev-password"
SII_BASE_URL="https://dev.api.example.com"
SII_OPENAI_MODEL="gpt-4"
```

### 生产环境模板
```bash
# Production Environment (use environment variables)
# export SII_USERNAME="prod-user"
# export SII_PASSWORD="prod-password"
# export SII_BASE_URL="https://api.example.com"
```

## 🚀 最佳实践

### ✅ 推荐做法
- 使用全局配置存储常用设置
- 项目配置仅覆盖必要的设置
- 生产环境使用环境变量
- 定期检查配置状态

### ❌ 避免做法
- 在 shell 配置文件中设置 SII 变量
- 将包含密码的文件提交到 Git
- 在多个地方重复设置相同变量
- 忽略文件权限设置

## 📞 获取帮助

```bash
# 查看帮助
sii --help

# 查看配置相关命令
/config --help

# 查看详细状态
/config config-status
```
