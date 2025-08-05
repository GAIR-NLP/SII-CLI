/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { ConfigCategory, ConfigInitializer, ConfigScope, getGlobalConfigAdapter, UserAction } from '@sii-cli/sii-cli-core';
import { MessageType } from '../types.js';
import {
  CommandKind,
  SlashCommand
} from './types.js';

export const configCommand: SlashCommand = {
  name: 'config',
  description: 'Manage configuration settings.',
  kind: CommandKind.BUILT_IN,
  subCommands: [
    {
      name: 'init',
      description: 'Initialize configuration. Use --global or -g for global config. Options: --overwrite (replace existing), --merge (merge with existing).',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          // 解析参数
          const isGlobal = args && (args.includes('--global') || args.includes('-g'));
          const scope = isGlobal ? ConfigScope.GLOBAL : ConfigScope.PROJECT;

          // 使用 ConfigInitializer 进行初始化
          const initializer = new ConfigInitializer(configManager);

          // 检查是否有特殊操作参数
          const shouldOverwrite = args && (args.includes('--overwrite') || args.includes('--force'));
          const shouldMerge = args && args.includes('--merge');

          // 调试信息
          console.log('🔍 Config init debug info:');
          console.log('- args:', JSON.stringify(args));
          console.log('- isGlobal:', isGlobal);
          console.log('- shouldOverwrite:', shouldOverwrite);
          console.log('- shouldMerge:', shouldMerge);
          console.log('- scope:', scope);
          console.log('- configExists:', initializer.configExists(scope));

          // 检查配置文件是否已存在
          if (initializer.configExists(scope)) {
            // 如果有明确的操作参数，直接执行对应操作
            if (shouldOverwrite || shouldMerge) {
              // 继续执行下面的逻辑
            } else {
              // 显示现有配置和交互式提示
              const promptText = initializer.generateExistingConfigPrompt(scope);

              context.ui.addItem(
                {
                  type: MessageType.INFO,
                  text: promptText,
                },
                Date.now(),
              );

              // 提示用户如何继续
              context.ui.addItem(
                {
                  type: MessageType.INFO,
                  text: `## 💡 如何继续？\n\n请使用以下命令之一：\n- \`/config init --overwrite\` 或 \`/config init -g --overwrite\` - 覆盖现有配置\n- \`/config init --merge\` 或 \`/config init -g --merge\` - 合并配置\n- 或者直接使用 \`/config list\` 查看当前设置`,
                },
                Date.now(),
              );
              return;
            }
          }

          let result;
          if (shouldOverwrite) {
            // 覆盖现有配置
            result = await initializer.initializeConfig(scope, { createDir: true, overwrite: true });
          } else if (shouldMerge) {
            // 合并配置
            result = await initializer.executeUserAction(scope, UserAction.MERGE, { createDir: true });
          } else {
            // 正常初始化（文件不存在的情况）
            result = await initializer.initializeConfig(scope, { createDir: true });
          }

          // 生成描述信息
          const output = initializer.generateInitDescription(scope, result);

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );

        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to initialize configuration: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'wizard',
      description: 'Interactive configuration wizard to guide you through setup.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          // 解析参数
          const isGlobal = args && (args.includes('--global') || args.includes('-g'));
          const scope = isGlobal ? ConfigScope.GLOBAL : ConfigScope.PROJECT;
          const scopeName = isGlobal ? '全局' : '项目';

          let output = `## 🧙‍♂️ ${scopeName}配置向导\n\n`;
          output += `欢迎使用交互式配置向导！我们将引导您完成${scopeName}配置的设置。\n\n`;

          // 获取当前配置
          const currentConfig = configManager.getAll();

          output += '### 当前配置状态:\n\n';
          output += `- **默认模型**: ${currentConfig.general?.defaultModel || '未设置'}\n`;
          output += `- **遥测**: ${currentConfig.telemetry?.enabled ? '启用' : '禁用'}\n`;
          output += `- **主题**: ${currentConfig.ui?.theme || '默认'}\n`;
          output += `- **记忆自动加载**: ${currentConfig.memory?.autoLoadMemory ? '启用' : '禁用'}\n`;
          output += `- **记忆大小限制**: ${configManager.getFormattedValue('memory.maxMemorySize')}\n\n`;

          output += '### 推荐配置步骤:\n\n';
          output += '1. **设置默认模型**:\n';
          output += '   `/config set general.defaultModel qwen3-coder-plus`\n\n';

          output += '2. **配置遥测设置** (可选):\n';
          output += '   `/config set telemetry.enabled true` - 启用遥测\n';
          output += '   `/config set telemetry.centralizedLogging true` - 启用集中式日志\n\n';

          output += '3. **设置UI偏好**:\n';
          output += '   `/config set ui.theme dark` - 深色主题\n';
          output += '   `/config set ui.compactMode true` - 紧凑模式\n\n';

          output += '4. **配置记忆设置**:\n';
          output += '   `/config set memory.autoLoadMemory true` - 自动加载记忆\n';
          output += '   `/config set memory.maxMemorySize null` - 无限制大小\n\n';

          if (!isGlobal) {
            output += '5. **配置工具设置**:\n';
            output += '   `/config set tools.toolTimeout 60` - 工具超时60秒\n';
            output += '   `/config set tools.confirmDangerousTools true` - 确认危险工具\n\n';
          }

          output += '### 快速配置选项:\n\n';
          output += '- `/config quick-start development` - 开发环境配置\n';
          output += '- `/config quick-start production` - 生产环境配置\n';
          output += '- `/config quick-start minimal` - 最小化配置\n\n';

          output += '### 验证和完成:\n\n';
          output += '- `/config validate` - 验证配置\n';
          output += '- `/config list` - 查看所有设置\n';

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );

        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `配置向导失败: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'quick-start',
      description: 'Quick configuration for common scenarios: development, production, minimal.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          if (!args || args.trim() === '') {
            context.ui.addItem(
              {
                type: MessageType.ERROR,
                text: '使用方法: /config quick-start <scenario>\n\n可用场景:\n- development: 开发环境配置\n- production: 生产环境配置\n- minimal: 最小化配置',
              },
              Date.now(),
            );
            return;
          }

          const scenario = args.trim().toLowerCase();
          let config: any = {};
          let description = '';

          switch (scenario) {
            case 'development':
              config = {
                general: {
                  defaultModel: 'qwen3-coder-plus',
                  autoSave: true,
                },
                telemetry: {
                  enabled: true,
                  centralizedLogging: true,
                  logPrompts: true,
                },
                ui: {
                  theme: 'dark',
                  showTips: true,
                  compactMode: false,
                },
                memory: {
                  autoLoadMemory: true,
                  maxMemorySize: null,
                },
                tools: {
                  toolTimeout: 60,
                  confirmDangerousTools: true,
                },
                logging: {
                  level: 'debug',
                },
              };
              description = '开发环境配置：启用详细日志、遥测、无限制记忆大小';
              break;

            case 'production':
              config = {
                general: {
                  defaultModel: 'qwen3-coder-plus',
                  autoSave: true,
                },
                telemetry: {
                  enabled: false,
                  centralizedLogging: false,
                },
                ui: {
                  theme: 'default',
                  showTips: false,
                  compactMode: true,
                },
                memory: {
                  autoLoadMemory: true,
                  maxMemorySize: 2048,
                },
                tools: {
                  toolTimeout: 30,
                  confirmDangerousTools: true,
                },
                logging: {
                  level: 'warn',
                },
              };
              description = '生产环境配置：禁用遥测、限制记忆大小、简化UI';
              break;

            case 'minimal':
              config = {
                general: {
                  defaultModel: 'qwen3-coder-plus',
                  autoSave: false,
                },
                telemetry: {
                  enabled: false,
                },
                ui: {
                  theme: 'default',
                  showTips: false,
                  compactMode: true,
                },
                memory: {
                  autoLoadMemory: false,
                  maxMemorySize: 512,
                },
                tools: {
                  toolTimeout: 15,
                  confirmDangerousTools: false,
                },
              };
              description = '最小化配置：禁用大部分功能，快速响应';
              break;

            default:
              context.ui.addItem(
                {
                  type: MessageType.ERROR,
                  text: `未知场景: ${scenario}\n\n可用场景:\n- development: 开发环境配置\n- production: 生产环境配置\n- minimal: 最小化配置`,
                },
                Date.now(),
              );
              return;
          }

          // 应用配置
          await configManager.setAll(config, ConfigScope.PROJECT);

          let output = `## 🚀 快速配置完成: ${scenario}\n\n`;
          output += `**描述**: ${description}\n\n`;
          output += '### 已应用的设置:\n\n';

          // 显示应用的设置
          for (const [section, settings] of Object.entries(config)) {
            output += `**${section}**:\n`;
            for (const [key, value] of Object.entries(settings as any)) {
              const formattedValue = configManager.getFormattedValue(`${section}.${key}`);
              output += `- ${key}: ${formattedValue}\n`;
            }
            output += '\n';
          }

          output += '### 下一步:\n\n';
          output += '- `/config list` - 查看完整配置\n';
          output += '- `/config validate` - 验证配置\n';
          output += '- `/config set <key> <value>` - 微调设置\n';

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );

        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `快速配置失败: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'template',
      description: 'Show complete configuration template with all available options.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          const defaults = configManager.getDefaults();
          const metadata = configManager.getMetadata() as any[];

          let output = '## 📋 Complete Configuration Template\n\n';
          output += 'This template shows all available configuration options with their default values and descriptions.\n\n';
          output += '```json\n';
          output += JSON.stringify(defaults, null, 2);
          output += '\n```\n\n';

          output += '## 📖 Configuration Reference\n\n';

          // 按类别组织配置项说明
          const categories = new Map<ConfigCategory, any[]>();
          for (const meta of metadata) {
            if (!categories.has(meta.category)) {
              categories.set(meta.category, []);
            }
            categories.get(meta.category)!.push(meta);
          }

          for (const [category, items] of categories) {
            output += `### ${category.charAt(0).toUpperCase() + category.slice(1)}\n\n`;
            for (const meta of items) {
              output += `**${meta.key}**\n`;
              output += `- Type: \`${meta.type}\`\n`;
              output += `- Default: \`${JSON.stringify(meta.defaultValue)}\`\n`;
              output += `- Description: ${meta.description}\n`;
              if (meta.validation) {
                output += `- Validation: Custom validation rules apply\n`;
              }
              output += '\n';
            }
          }

          output += '## 🚀 Quick Start\n\n';
          output += '1. Use `/config init` to create a project configuration\n';
          output += '2. Use `/config set <key> <value>` to modify settings\n';
          output += '3. Use `/config help <key>` for detailed help on specific settings\n';

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );

        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to show configuration template: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'list',
      description: 'Show current configuration settings.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();
        
        try {
          let scope: ConfigScope | undefined;
          let category: ConfigCategory | undefined;
          
          // 解析参数
          if (args) {
            const parts = args.trim().split(/\s+/);
            for (const part of parts) {
              if (Object.values(ConfigScope).includes(part as ConfigScope)) {
                scope = part as ConfigScope;
              } else if (Object.values(ConfigCategory).includes(part as ConfigCategory)) {
                category = part as ConfigCategory;
              }
            }
          }
          
          const config = scope ? configManager.getAll(scope) : configManager.getAll();
          const metadata = configManager.getMetadata() as any[];
          
          let output = '## Configuration Settings\n\n';
          
          if (scope) {
            output += `**Scope:** ${scope}\n\n`;
          } else {
            output += '**Scope:** All (merged)\n\n';
          }
          
          // 按类别组织配置项
          const categories = new Map<ConfigCategory, Array<{ key: string; value: any; meta: any }>>();
          
          for (const meta of metadata) {
            if (category && meta.category !== category) continue;
            
            const value = scope ? configManager.get(meta.key, scope) : configManager.get(meta.key);
            if (value !== undefined) {
              if (!categories.has(meta.category)) {
                categories.set(meta.category, []);
              }
              categories.get(meta.category)!.push({ key: meta.key, value, meta });
            }
          }
          
          for (const [cat, items] of categories) {
            output += `### ${cat.charAt(0).toUpperCase() + cat.slice(1)}\n\n`;
            for (const { key, value, meta } of items) {
              output += `- **${key}**: \`${JSON.stringify(value)}\`\n`;
              if (meta.description) {
                output += `  - ${meta.description}\n`;
              }
            }
            output += '\n';
          }
          
          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to list configuration: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'get',
      description: 'Get a specific configuration value.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        if (!args || args.trim() === '') {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: 'Usage: /config get <key> [scope]',
            },
            Date.now(),
          );
          return;
        }
        
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();
        
        try {
          const parts = args.trim().split(/\s+/);
          const key = parts[0];
          const scope = parts[1] as ConfigScope | undefined;
          
          const value = configManager.get(key, scope);
          const metadata = configManager.getMetadata(key) as any;
          
          let output = `## Configuration: ${key}\n\n`;
          
          if (value !== undefined) {
            output += `**Value:** \`${JSON.stringify(value, null, 2)}\`\n\n`;
            
            if (scope) {
              output += `**Scope:** ${scope}\n\n`;
            } else {
              output += '**Scope:** Resolved from all scopes\n\n';
            }
            
            if (metadata && metadata.description) {
              output += `**Description:** ${metadata.description}\n\n`;
            }
            
            if (metadata && metadata.defaultValue !== undefined) {
              output += `**Default:** \`${JSON.stringify(metadata.defaultValue)}\`\n\n`;
            }
          } else {
            output += '**Value:** Not set\n\n';
            
            if (metadata && metadata.defaultValue !== undefined) {
              output += `**Default:** \`${JSON.stringify(metadata.defaultValue)}\`\n\n`;
            }
          }
          
          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to get configuration: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'set',
      description: 'Set a configuration value.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        if (!args || args.trim() === '') {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: 'Usage: /config set <key> <value> [scope]',
            },
            Date.now(),
          );
          return;
        }
        
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();
        
        try {
          const parts = args.trim().split(/\s+/);
          if (parts.length < 2) {
            throw new Error('Both key and value are required');
          }
          
          const key = parts[0];
          const valueStr = parts.slice(1, -1).join(' ') || parts[1];
          const lastPart = parts[parts.length - 1];
          
          let value: any;
          let scope: ConfigScope = ConfigScope.GLOBAL;
          
          // 检查最后一个参数是否是作用域
          if (Object.values(ConfigScope).includes(lastPart as ConfigScope) && parts.length > 2) {
            scope = lastPart as ConfigScope;
            // 重新构建值字符串，排除作用域参数
            const valueParts = parts.slice(1, -1);
            value = valueParts.join(' ');
          } else {
            value = valueStr;
          }
          
          // 尝试解析JSON值
          try {
            value = JSON.parse(value);
          } catch {
            // 如果不是有效的JSON，保持为字符串
          }
          
          const oldValue = configManager.get(key, scope);
          await configManager.set(key, value, scope);
          
          let output = `## Configuration Updated\n\n`;
          output += `**Key:** ${key}\n`;
          output += `**Old Value:** \`${JSON.stringify(oldValue)}\`\n`;
          output += `**New Value:** \`${JSON.stringify(value)}\`\n`;
          output += `**Scope:** ${scope}\n`;
          
          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to set configuration: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'reset',
      description: 'Reset configuration to defaults.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();
        
        try {
          let scope: ConfigScope = ConfigScope.GLOBAL;
          
          if (args && args.trim()) {
            const scopeArg = args.trim();
            if (Object.values(ConfigScope).includes(scopeArg as ConfigScope)) {
              scope = scopeArg as ConfigScope;
            } else {
              throw new Error(`Invalid scope: ${scopeArg}`);
            }
          }
          
          await configManager.reset(scope);
          
          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: `Configuration reset to defaults for scope: ${scope}`,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to reset configuration: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'path',
      description: 'Show configuration file paths.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();
        
        try {
          const paths = configManager.getConfigPaths();
          const info = configManager.getConfigInfo();
          
          let output = '## Configuration File Paths\n\n';
          
          for (const [scope, path] of Object.entries(paths)) {
            const fileInfo = info.find(i => i.scope === scope);
            output += `### ${scope.charAt(0).toUpperCase() + scope.slice(1)}\n`;
            output += `**Path:** \`${path}\`\n`;
            
            if (fileInfo) {
              output += `**Exists:** ${fileInfo.exists ? '✅' : '❌'}\n`;
              if (fileInfo.exists) {
                output += `**Readable:** ${fileInfo.readable ? '✅' : '❌'}\n`;
                output += `**Writable:** ${fileInfo.writable ? '✅' : '❌'}\n`;
                if (fileInfo.size !== undefined) {
                  output += `**Size:** ${fileInfo.size} bytes\n`;
                }
                if (fileInfo.lastModified) {
                  output += `**Modified:** ${fileInfo.lastModified.toISOString()}\n`;
                }
              }
            }
            output += '\n';
          }
          
          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to show configuration paths: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'help',
      description: 'Show detailed help for a specific configuration key.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        if (!args || args.trim() === '') {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: 'Usage: /config help <key>\n\nExample: /config help telemetry.enabled',
            },
            Date.now(),
          );
          return;
        }

        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          const key = args.trim();
          const metadata = configManager.getMetadata(key) as any;
          const currentValue = configManager.get(key);

          let output = `## 📖 Configuration Help: ${key}\n\n`;

          if (metadata && metadata.key) {
            output += `**Description:** ${metadata.description}\n\n`;
            output += `**Type:** \`${metadata.type}\`\n\n`;
            output += `**Default Value:** \`${JSON.stringify(metadata.defaultValue)}\`\n\n`;
            output += `**Current Value:** \`${JSON.stringify(currentValue)}\`\n\n`;

            if (metadata.scope && metadata.scope.length > 0) {
              output += `**Allowed Scopes:** ${metadata.scope.join(', ')}\n\n`;
            }

            if (metadata.validation) {
              output += `**Validation:** Custom validation rules apply\n\n`;
            }

            if (metadata.since) {
              output += `**Available Since:** ${metadata.since}\n\n`;
            }

            if (metadata.deprecated) {
              output += `**⚠️ Deprecated:** This configuration option is deprecated\n\n`;
            }

            // 提供使用示例
            output += '## 💡 Usage Examples\n\n';
            output += `Set globally: \`/config set ${key} <value> global\`\n\n`;
            output += `Set for project: \`/config set ${key} <value> project\`\n\n`;
            output += `Set for session: \`/config set ${key} <value> session\`\n\n`;

          } else {
            output += '**Status:** Unknown configuration key\n\n';
            output += 'This key is not recognized in the current configuration schema.\n\n';
            output += '## 💡 Suggestions\n\n';
            output += '- Use `/config template` to see all available options\n';
            output += '- Use `/config list` to see current settings\n';
            output += '- Check for typos in the key name\n';
          }

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: output,
            },
            Date.now(),
          );

        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to show configuration help: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'validate',
      description: 'Validate current configuration and provide optimization suggestions.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          const validation = configManager.validate();
          const allConfig = configManager.getAll();

          let output = '## 🔍 Configuration Validation Report\n\n';

          if (validation.valid) {
            output += '✅ **Status:** Configuration is valid\n\n';
          } else {
            output += '❌ **Status:** Configuration has errors\n\n';
          }

          if (validation.errors.length > 0) {
            output += '### ❌ Errors\n\n';
            for (const error of validation.errors) {
              output += `- **${error.key}**: ${error.message}\n`;
              output += `  Current value: \`${JSON.stringify(error.value)}\`\n\n`;
            }
          }

          if (validation.warnings.length > 0) {
            output += '### ⚠️ Warnings\n\n';
            for (const warning of validation.warnings) {
              output += `- **${warning.key}**: ${warning.message}\n`;
              output += `  Current value: \`${JSON.stringify(warning.value)}\`\n\n`;
            }
          }

          // 配置优化建议
          output += '### 💡 Optimization Suggestions\n\n';

          // 检查遥测设置
          if (allConfig.telemetry?.enabled && !allConfig.telemetry.target) {
            output += '- Consider setting `telemetry.target` when telemetry is enabled\n';
          }

          // 检查记忆设置
          if (allConfig.memory?.maxMemorySize && allConfig.memory.maxMemorySize > 5120) {
            output += '- Large memory size (>5MB) may impact performance\n';
          }

          // 检查工具设置
          if (allConfig.tools?.toolTimeout && allConfig.tools.toolTimeout < 10) {
            output += '- Very short tool timeout (<10s) may cause failures\n';
          }

          if (validation.valid && validation.warnings.length === 0) {
            output += 'No optimization suggestions at this time. Your configuration looks good! 🎉\n';
          }

          output += '\n### 🛠️ Next Steps\n\n';
          output += '- Use `/config set <key> <value>` to fix any issues\n';
          output += '- Use `/config help <key>` for detailed help on specific settings\n';
          output += '- Use `/config template` to see all available options\n';

          context.ui.addItem(
            {
              type: validation.valid ? MessageType.INFO : MessageType.ERROR,
              text: output,
            },
            Date.now(),
          );

        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to validate configuration: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
  ],
};
