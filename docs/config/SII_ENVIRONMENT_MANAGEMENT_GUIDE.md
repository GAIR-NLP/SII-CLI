# SII CLI 环境变量管理完整指南

## 🎯 核心问题解答

### 为什么使用 .env 文件后仍需要重启终端？

**简短回答：** 使用我们优化后的 SII CLI，您**不再需要**重启终端！

**详细解释：**
- **传统方式**：修改 ~/.bashrc 等 shell 配置文件后，需要重启终端或运行 `source ~/.bashrc` 来重新加载环境变量
- **SII CLI 优化方式**：我们实现了智能的环境变量同步机制，.env 文件的修改会立即同步到 `process.env`，无需重启终端

### .env 文件是否真正算作"写入环境变量"？

**技术角度：**
- .env 文件本身**不是**系统环境变量，它是一个配置文件
- SII CLI 在启动时会读取 .env 文件，并将内容**同步到** `process.env`
- 这样既享受了文件配置的便利性，又保持了环境变量的即时可用性

**用户角度：**
- 您可以把 .env 文件理解为"自动管理的环境变量"
- 修改 .env 文件 = 修改环境变量，但更简单、更安全

### 系统是直接从文件读取还是从环境变量读取？

**SII CLI 的读取流程：**
1. **启动时**：自动读取 .env 文件并同步到 `process.env`
2. **运行时**：代码直接从 `process.env.SII_*` 读取
3. **配置更新时**：立即重新同步，确保一致性

**优势：**
- 兼容现有代码（无需修改大量 `process.env.SII_*` 的调用）
- 提供文件配置的便利性
- 确保配置的即时生效

## 🔧 配置源优先级详解

### 优先级顺序（从高到低）

1. **运行时环境变量**（最高优先级）
   - 通过 `export SII_USERNAME=value` 设置的临时变量
   - 通过命令行传递的环境变量
   - 这些变量**不会被** .env 文件覆盖

2. **项目级 .env 文件**
   - 路径：`./.sii/.env`（当前工作目录）
   - 覆盖全局配置
   - 适用于项目特定的配置

3. **全局 .env 文件**
   - 路径：`~/.sii/.env`（用户主目录）
   - 跨项目共享的基础配置
   - 新用户的默认配置位置

4. **Shell 配置文件**（向后兼容）
   - ~/.bashrc, ~/.zshrc, ~/.profile 等
   - 仅在没有 .env 文件时作为 fallback
   - 不推荐新用户使用

5. **默认值**（最低优先级）
   - 代码中定义的默认配置
   - 确保系统基本可用

### 具体场景分析

**场景 1：多层配置覆盖**
```bash
# 全局配置 (~/.sii/.env)
SII_USERNAME=global_user
SII_OPENAI_MODEL=gpt-4

# 项目配置 (./.sii/.env)
SII_USERNAME=project_user

# 运行时环境变量
export SII_OPENAI_MODEL=claude-3

# 最终结果：
# SII_USERNAME=project_user (项目配置覆盖全局)
# SII_OPENAI_MODEL=claude-3 (运行时变量最高优先级)
```

**场景 2：配置迁移**
```bash
# 如果用户同时有 shell 配置和 .env 文件
# ~/.bashrc: export SII_USERNAME=old_user
# ./.sii/.env: SII_USERNAME=new_user

# 结果：SII_USERNAME=new_user (.env 文件优先级更高)
```

## 🚀 技术实现原理

### 环境变量加载机制

```typescript
// 启动时自动执行
function loadSIIEnvironmentFiles(): void {
  // 1. 记录运行时已存在的 SII 环境变量（最高优先级）
  const runtimeSIIVars = new Set(
    Object.keys(process.env).filter(key => key.startsWith('SII_'))
  );

  // 2. 按优先级加载 .env 文件
  const envPaths = [
    path.join(homedir(), '.sii', '.env'),      // 全局配置
    path.join(process.cwd(), '.sii', '.env')   // 项目配置
  ];

  // 3. 手动控制变量设置，保护运行时环境变量
  for (const envPath of envPaths) {
    const result = dotenv.config({ path: envPath, override: true });
    if (result.parsed) {
      Object.entries(result.parsed).forEach(([key, value]) => {
        if (key.startsWith('SII_') && !runtimeSIIVars.has(key)) {
          process.env[key] = value;  // 只设置不冲突的变量
        }
      });
    }
  }
}
```

### 配置同步策略

1. **启动时同步**：SII CLI 启动时自动调用 `loadSIIEnvironmentFiles()`
2. **智能优先级**：保护运行时环境变量，允许 .env 文件层级覆盖
3. **即时生效**：配置修改后无需重启，下次启动 SII CLI 即可生效

## 💡 用户最佳实践

### 电脑小白用户（推荐）

**最简单的配置方式：**
1. 使用 SII CLI 的登录界面配置一次
2. 配置自动保存到全局 .env 文件
3. 在任何目录下都能直接使用

```bash
# 配置会自动保存到 ~/.sii/.env
# 无需手动编辑任何文件
# 无需重启终端
```

### 高级用户

**灵活的配置管理：**
1. **全局配置**：在 `~/.sii/.env` 设置通用配置
2. **项目配置**：在特定项目的 `./.sii/.env` 设置项目特定配置
3. **临时覆盖**：使用 `export` 命令临时修改配置

```bash
# 全局配置
echo 'SII_USERNAME=my_global_user' > ~/.sii/.env

# 项目特定配置
echo 'SII_OPENAI_MODEL=claude-3' > ./.sii/.env

# 临时覆盖（仅当前会话）
export SII_OPENAI_MODEL=gpt-4
```

### 团队协作

**项目级配置管理：**
```bash
# 在项目根目录创建 .sii/.env
mkdir -p .sii
cat > .sii/.env << EOF
# 项目特定的 SII 配置
SII_OPENAI_MODEL=gpt-4
SII_BASE_URL=https://custom-api.company.com
EOF

# 添加到 .gitignore（保护敏感信息）
echo '.sii/.env' >> .gitignore
```

## 🔍 配置调试和故障排除

### 诊断工具

我们提供了专门的诊断工具来帮助排查配置问题：

```bash
# 运行环境变量诊断
node debug-env.js
```

### 常见问题和解决方案

**问题 1：配置不生效**
```bash
# 检查 .env 文件格式
cat .sii/.env
# 确保变量没有被注释掉（不要以 # 开头）
# 正确格式：SII_USERNAME=value
# 错误格式：# SII_USERNAME=value
```

**问题 2：配置冲突**
```bash
# 检查所有配置源
echo "运行时变量：$SII_USERNAME"
cat ~/.sii/.env | grep SII_USERNAME
cat ./.sii/.env | grep SII_USERNAME
```

**问题 3：权限问题**
```bash
# 确保配置目录可写
mkdir -p ~/.sii
chmod 755 ~/.sii
```

## 🛡️ 安全性考虑

### 敏感信息保护

1. **文件权限**：.env 文件自动设置为用户只读
2. **版本控制**：建议将 `.sii/.env` 添加到 `.gitignore`
3. **日志保护**：密码和 API 密钥在日志中自动掩码

### 配置隔离

1. **用户隔离**：每个用户的全局配置独立存储
2. **项目隔离**：项目配置不影响其他项目
3. **环境隔离**：开发/生产环境可使用不同配置

## 📋 配置文件示例

### 全局配置示例 (~/.sii/.env)
```bash
# SII CLI 全局配置
# 这些配置在所有项目中生效

# SII 账户信息
SII_USERNAME=your_username@example.com
SII_PASSWORD=your_password
SII_BASE_URL=https://www.opensii.ai/backend

# 默认模型配置
SII_OPENAI_MODEL=anthropic/claude-sonnet-4

# 可选：OpenAI 配置（如果使用 OpenAI 模式）
# SII_OPENAI_API_KEY=your_openai_api_key
# SII_OPENAI_BASE_URL=https://api.openai.com/v1
```

### 项目配置示例 (./.sii/.env)
```bash
# 项目特定配置
# 覆盖全局配置中的相应项目

# 项目使用特定模型
SII_OPENAI_MODEL=gpt-4o

# 项目使用自定义 API 端点
SII_BASE_URL=https://custom-api.project.com
```

## 🔄 迁移指南

### 从 Shell 配置迁移到 .env 文件

**自动迁移（推荐）：**
```bash
# SII CLI 会自动检测并提示迁移
# 按照提示操作即可
```

**手动迁移：**
```bash
# 1. 检查现有配置
grep SII_ ~/.bashrc ~/.zshrc ~/.profile

# 2. 创建 .env 文件
mkdir -p ~/.sii
cat > ~/.sii/.env << EOF
SII_USERNAME=your_username
SII_PASSWORD=your_password
SII_BASE_URL=your_base_url
SII_OPENAI_MODEL=your_model
EOF

# 3. 验证配置
node debug-env.js

# 4. 清理旧配置（可选）
# 从 shell 配置文件中删除 SII_ 相关的 export 语句
```

## 🔧 IDE 端口配置管理

### IDE 端口配置优先级

SII CLI 现在也支持 IDE 端口的全局配置管理，优先级如下：

1. **项目级配置**（最高优先级）
   - 路径：`./.sii/ide-port`
   - 适用于项目特定的 IDE 端口设置

2. **全局配置**
   - 路径：`~/.sii/ide-port`
   - 跨项目共享的默认 IDE 端口

3. **环境变量**（最低优先级）
   - 变量名：`GEMINI_CLI_IDE_SERVER_PORT`
   - 临时覆盖配置

### IDE 端口管理示例

```bash
# 设置全局 IDE 端口（推荐）
echo "35000" > ~/.sii/ide-port

# 设置项目特定端口
echo "35001" > ./.sii/ide-port

# 临时使用不同端口
export GEMINI_CLI_IDE_SERVER_PORT=35002
```

### 推荐端口范围

- **推荐范围**：30000-39999
- **原因**：避免与系统端口和常用应用端口冲突
- **验证**：SII CLI 会自动检查端口是否在推荐范围内

## 📊 配置状态诊断

### 环境变量诊断工具

```bash
# 运行环境变量诊断
node debug-env.js

# 测试配置管理系统
node test-config-manager.js

# 测试配置迁移功能
node test-migration.js
```

### 配置状态报告

SII CLI 提供详细的配置状态报告：

```bash
# 通过 IdePortManager 生成报告
const statusReport = IdePortManager.generateStatusReport();
console.log(statusReport);
```

示例输出：
```
=== IDE Port Configuration Status ===

✅ Active configuration: Port 30001 (project)
   File: /data2/jflin/sii-cli/.sii/ide-port
   ✅ Using recommended safe port range (30000-39999)

Configuration hierarchy (highest priority first):
  1. Project: Port 30001
  2. Global:  Port 30001
  3. Environment: Not configured
```

## 🚀 配置迁移和升级

### 自动迁移

SII CLI 提供了便捷的配置迁移功能：

```javascript
// 迁移 IDE 端口配置到全局
const result = IdePortManager.migrateToGlobal();
if (result.success) {
  console.log(`配置已迁移到: ${result.globalPath}`);
}

// 迁移环境变量配置
const envResult = GlobalConfigManager.migrateToGlobal('.env');
```

### 配置升级建议

**对于新用户：**
1. 使用 SII CLI 登录界面配置一次
2. 配置自动保存到全局位置
3. 享受跨项目的一致体验

**对于现有用户：**
1. 运行诊断工具检查当前配置
2. 使用迁移工具将配置移到全局位置
3. 清理旧的配置文件（可选）

## 🛠️ 高级配置管理

### 编程接口

```javascript
import { GlobalConfigManager, IdePortManager } from '@gair/sii-cli-core';

// 环境变量管理
const envContent = GlobalConfigManager.getConfigContent('.env');
GlobalConfigManager.writeConfigFile('.env', newContent, { level: 'global' });

// IDE 端口管理
const portResult = IdePortManager.getIdePort();
IdePortManager.setIdePort(35000, 'global');

// 配置验证
const validation = IdePortManager.validatePort(35000);
```

### 配置文件结构

```
~/.sii/                    # 全局配置目录
├── .env                   # 全局环境变量
├── ide-port              # 全局 IDE 端口
├── config.json           # 其他配置
└── ...

./.sii/                    # 项目配置目录
├── .env                   # 项目环境变量
├── ide-port              # 项目 IDE 端口
└── ...
```

---

**总结：** SII CLI 的新环境变量管理系统提供了最佳的用户体验 - 既简单易用又功能强大。新用户可以享受开箱即用的体验，高级用户可以获得完全的配置控制权。同时，统一的配置管理架构确保了所有配置文件（环境变量、IDE 端口等）都遵循相同的优先级规则和管理方式。
