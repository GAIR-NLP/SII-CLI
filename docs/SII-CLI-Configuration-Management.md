# SII CLI 配置管理机制详解

## 概述

SII CLI 采用多层级的配置管理机制，支持从多个来源加载环境变量，并按照明确的优先级规则进行合并。本文档详细说明了配置源、优先级规则、技术实现和最佳实践。

## 配置源类型

### 1. 进程环境变量 (Process Environment Variables)
- **来源**: `process.env`
- **设置方式**:
  - Shell 配置文件 (`.bashrc`, `.zshrc`, `.profile`, `.bash_profile` 等)
  - `export` 命令临时设置
  - 程序启动时的环境变量
  - 系统级环境变量
- **特点**: 运行时可用，优先级最高

### 2. 项目级配置文件
- **路径**: `./.sii/.env` (当前工作目录)
- **作用域**: 仅当前项目
- **用途**: 项目特定的配置，覆盖全局设置

### 3. 全局配置文件
- **路径**: `~/.sii/.env` (用户主目录)
- **作用域**: 用户级别，跨项目共享
- **用途**: 用户的默认配置

### 4. 系统默认值
- **来源**: 代码中定义的默认配置
- **位置**: `packages/core/src/config/defaults.ts`
- **作用**: 提供最后的回退值

## 优先级规则

根据实际测试验证，SII CLI 的环境变量优先级为：

```
🥇 进程环境变量 (process.env)
   ↓ 覆盖
🥈 项目级配置 (./.sii/.env)
   ↓ 覆盖
🥉 全局配置 (~/.sii/.env)
   ↓ 覆盖
🏅 系统默认值
```

### 具体场景示例

假设同一个变量在多个地方都有定义：

```bash
# ~/.bashrc (进程环境变量)
export SII_USERNAME="shell_user"

# ~/.sii/.env (全局配置)
SII_USERNAME="global_user"
SII_PASSWORD="global_pass"

# ./.sii/.env (项目配置)
SII_USERNAME="project_user"
SII_BASE_URL="https://project.example.com"
```

**最终生效的值**:
- `SII_USERNAME`: `"shell_user"` (进程环境变量优先)
- `SII_PASSWORD`: `"global_pass"` (全局配置提供)
- `SII_BASE_URL`: `"https://project.example.com"` (项目配置提供)

## 技术实现原理

### 1. 配置加载流程

```typescript
// 启动时调用链
loadSettings() 
  → loadEnvironment() 
    → loadSIIEnvironmentFiles()
```

### 2. loadSIIEnvironmentFiles() 函数

```typescript
function loadSIIEnvironmentFiles(): void {
  const envPaths = [
    // 1. 项目级配置 (优先加载)
    path.join(process.cwd(), '.sii', '.env'),
    // 2. 全局配置
    path.join(homedir(), '.sii', '.env')
  ];

  for (const envPath of envPaths) {
    if (fs.existsSync(envPath)) {
      const result = dotenv.config({
        path: envPath,
        override: false  // 关键：不覆盖已存在的环境变量
      });
      
      // 手动确保变量设置到 process.env
      if (result.parsed) {
        Object.entries(result.parsed).forEach(([key, value]) => {
          if (key.startsWith('SII_') && !process.env[key]) {
            process.env[key] = value;
          }
        });
      }
    }
  }
}
```

### 3. 关键技术细节

#### override: false 参数
- `dotenv.config({ override: false })` 确保不覆盖已存在的环境变量
- 这是实现优先级的核心机制

#### 手动环境变量设置
```typescript
if (key.startsWith('SII_') && !process.env[key]) {
  process.env[key] = value;
}
```
- 双重保险，确保变量被正确设置
- 只设置不存在的变量，保持优先级

#### 加载顺序的重要性
- 先加载项目配置，再加载全局配置
- 配合 `override: false`，实现项目配置优先于全局配置

## 配置管理工具

### EnvFileManager 类

提供了完整的配置管理功能：

```typescript
// 获取合并后的配置
const mergedVars = EnvFileManager.getMergedSIIVariables();

// 检测现有配置
const detection = EnvFileManager.detectExistingConfigurations();

// 配置迁移
const result = await EnvFileManager.migrateToGlobalConfig();
```

### CLI 命令

```bash
# 查看配置状态
/config config-status

# 迁移到全局配置
/config migrate-to-global

# 重新加载环境变量
/config reload-env
```

## 最佳实践

### 1. 推荐配置方式

**个人用户**:
- 使用全局配置 `~/.sii/.env` 存储常用设置
- 避免在 shell 配置文件中设置 SII 变量

**团队项目**:
- 使用项目配置 `./.sii/.env` 覆盖特定设置
- 将 `.sii/.env` 添加到 `.gitignore` (包含敏感信息)

**CI/CD 环境**:
- 使用进程环境变量设置敏感信息
- 通过 `export` 或容器环境变量注入

### 2. 避免配置冲突

```bash
# ❌ 避免在 shell 配置中设置
echo 'export SII_USERNAME="user"' >> ~/.bashrc

# ✅ 推荐使用配置文件
echo 'SII_USERNAME="user"' >> ~/.sii/.env
```

### 3. 调试配置问题

```bash
# 查看当前生效的配置
/config config-status

# 检查环境变量
env | grep SII_

# 查看配置文件
cat ~/.sii/.env
cat ./.sii/.env
```

## 常见问题

### Q: 为什么我的配置没有生效？

**A**: 检查优先级顺序：
1. 确认是否有进程环境变量覆盖了配置文件
2. 检查项目配置是否覆盖了全局配置
3. 使用 `/config config-status` 查看详细状态

### Q: 如何临时覆盖配置？

**A**: 使用环境变量：
```bash
SII_USERNAME="temp_user" sii
```

### Q: 如何在不同项目中使用不同配置？

**A**: 在项目目录创建 `.sii/.env` 文件：
```bash
mkdir -p .sii
echo 'SII_USERNAME="project_user"' > .sii/.env
```

## 安全注意事项

1. **敏感信息保护**:
   - 不要将包含密码的 `.env` 文件提交到版本控制
   - 使用 `.gitignore` 排除 `.sii/.env` 文件

2. **权限控制**:
   - 确保 `~/.sii/.env` 文件权限为 600 (仅用户可读写)
   - 避免在共享环境中使用明文密码

3. **环境隔离**:
   - 开发、测试、生产环境使用不同的配置
   - 通过项目配置或环境变量区分环境

## 调试和故障排除

### 配置加载日志

在开发模式下，SII CLI 会输出详细的配置加载日志：

```bash
[INFO] Loaded 4 SII variables from /path/to/project/.sii/.env
[INFO] Loaded 3 SII variables from /home/user/.sii/.env
```

### 调试命令

```bash
# 查看详细配置状态
/config config-status

# 输出示例
📋 SII CLI 配置状态报告
══════════════════════════════════════════════════

📁 配置文件状态：
  全局配置 (~/.sii/.env): ✅ 存在
  项目配置 (./.sii/.env): ✅ 存在
  旧配置 (./.env): ❌ 不存在

🔧 当前生效的配置：
  SII_USERNAME: user@example.com
  SII_PASSWORD: ***
  SII_BASE_URL: https://api.example.com

📚 配置层级（优先级从高到低）：
  1. 进程环境变量 (export SII_*=...)
  2. 项目配置 (./.sii/.env)
  3. 全局配置 (~/.sii/.env)
  4. 默认值
```

### 手动验证配置

```bash
# 检查环境变量
env | grep SII_ | sort

# 查看配置文件内容
echo "=== 全局配置 ==="
cat ~/.sii/.env 2>/dev/null || echo "文件不存在"

echo "=== 项目配置 ==="
cat ./.sii/.env 2>/dev/null || echo "文件不存在"

# 测试配置加载
node -e "
const { loadSettings } = require('./packages/cli/dist/src/config/settings.js');
loadSettings(process.cwd());
console.log('SII Variables:');
Object.entries(process.env)
  .filter(([k]) => k.startsWith('SII_'))
  .forEach(([k, v]) => console.log(\`  \${k}: \${k.includes('PASSWORD') ? '***' : v}\`));
"
```

## 高级配置场景

### 1. 多环境配置

```bash
# 开发环境
echo 'SII_BASE_URL="https://dev.api.example.com"' > .sii/.env

# 生产环境 (通过环境变量)
export SII_BASE_URL="https://prod.api.example.com"
```

### 2. 团队配置模板

```bash
# 创建配置模板
cat > .sii/.env.template << EOF
# SII CLI Configuration Template
# Copy to .sii/.env and fill in your values

SII_USERNAME="your-username"
SII_PASSWORD="your-password"
SII_BASE_URL="https://api.example.com"
EOF

# 团队成员复制并填写
cp .sii/.env.template .sii/.env
```

### 3. 配置验证脚本

```bash
#!/bin/bash
# validate-config.sh

echo "🔍 验证 SII CLI 配置..."

required_vars=("SII_USERNAME" "SII_PASSWORD" "SII_BASE_URL")
missing_vars=()

for var in "${required_vars[@]}"; do
    if [[ -z "${!var}" ]]; then
        missing_vars+=("$var")
    fi
done

if [[ ${#missing_vars[@]} -eq 0 ]]; then
    echo "✅ 所有必需的配置都已设置"
else
    echo "❌ 缺少以下配置:"
    printf '  %s\n' "${missing_vars[@]}"
    exit 1
fi
```

## 总结

SII CLI 的配置管理机制提供了灵活而强大的多层级配置支持，通过明确的优先级规则确保配置的可预测性。理解这些规则有助于：

- 正确配置和使用 SII CLI
- 避免配置冲突和意外行为
- 在不同环境中灵活部署
- 有效调试配置问题

遵循最佳实践可以确保配置的安全性和可维护性。
