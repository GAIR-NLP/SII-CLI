/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import {
    ConfigCategory,
    ConfigInitializer,
    ConfigPersistenceManager,
    ConfigScope,
    ConfigStatusChecker,
    FirstTimeSetupGuide,
    formatAuthStatusDetailed,
    getAuthErrorGuidance,
    getAuthStatusFromGenerator,
    getGlobalConfigAdapter,
    SIIEnvironmentManager,
    UserAction,
} from '@gair/sii-cli-core';
import { MessageType } from '../types.js';
import { CommandKind, SlashCommand } from './types.js';

export const configCommand: SlashCommand = {
  name: 'config',
  description: 'Manage configuration settings.',
  kind: CommandKind.BUILT_IN,
  subCommands: [
    {
      name: 'init',
      description:
        'Initialize configuration. Use --global or -g for global config. Options: --overwrite (replace existing), --merge (merge with existing).',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          // 解析参数
          const isGlobal =
            args && (args.includes('--global') || args.includes('-g'));
          const scope = isGlobal ? ConfigScope.GLOBAL : ConfigScope.PROJECT;

          // 使用 ConfigInitializer 进行初始化
          const initializer = new ConfigInitializer(configManager);

          // 检查是否有特殊操作参数
          const shouldOverwrite =
            args && (args.includes('--overwrite') || args.includes('--force'));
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
              const promptText =
                initializer.generateExistingConfigPrompt(scope);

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
            result = await initializer.initializeConfig(scope, {
              createDir: true,
              overwrite: true,
            });
          } else if (shouldMerge) {
            // 合并配置
            result = await initializer.executeUserAction(
              scope,
              UserAction.MERGE,
              { createDir: true },
            );
          } else {
            // 正常初始化（文件不存在的情况）
            result = await initializer.initializeConfig(scope, {
              createDir: true,
            });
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
      description:
        'Interactive configuration wizard to guide you through setup.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          // 解析参数
          const isGlobal =
            args && (args.includes('--global') || args.includes('-g'));
          const scope = isGlobal ? ConfigScope.GLOBAL : ConfigScope.PROJECT;
          const scopeName = isGlobal ? '全局' : '项目';

          let output = `## 🧙‍♂️ ${scopeName}配置向导\n\n`;
          output += `欢迎使用交互式配置向导！我们将引导您完成${scopeName}配置的设置。\n\n`;

          // 获取当前配置
          const currentConfig = configManager.getAll();

          output += '### 当前配置状态:\n\n';
          output += `- **OpenAI 模型**: ${currentConfig.api?.openaiModel || '未设置'}\n`;
          output += `- **OpenAI API 密钥**: ${currentConfig.api?.openaiApiKey ? '已设置' : '未设置'}\n`;
          output += `- **遥测**: ${currentConfig.telemetry?.enabled ? '启用' : '禁用'}\n`;
          output += `- **主题**: ${currentConfig.ui?.theme || '默认'}\n`;
          output += `- **记忆自动加载**: ${currentConfig.memory?.autoLoadMemory ? '启用' : '禁用'}\n`;
          output += `- **记忆大小限制**: ${configManager.getFormattedValue('memory.maxMemorySize')}\n\n`;

          output += '### 推荐配置步骤:\n\n';
          output += '1. **设置 OpenAI API 密钥**:\n';
          output += '   `/config set api.openaiApiKey "your-api-key"`\n\n';
          output += '2. **设置 OpenAI 模型**:\n';
          output += '   `/config set api.openaiModel "gpt-4"`\n\n';

          output += '2. **配置遥测设置** (可选):\n';
          output += '   `/config set telemetry.enabled true` - 启用遥测\n';
          output +=
            '   `/config set telemetry.centralizedLogging true` - 启用集中式日志\n\n';

          output += '3. **设置UI偏好**:\n';
          output += '   `/config set ui.theme dark` - 深色主题\n';
          output += '   `/config set ui.compactMode true` - 紧凑模式\n\n';

          output += '4. **配置记忆设置**:\n';
          output +=
            '   `/config set memory.autoLoadMemory true` - 自动加载记忆\n';
          output +=
            '   `/config set memory.maxMemorySize null` - 无限制大小\n\n';

          if (!isGlobal) {
            output += '5. **配置工具设置**:\n';
            output += '   `/config set tools.toolTimeout 60` - 工具超时60秒\n';
            output +=
              '   `/config set tools.confirmDangerousTools true` - 确认危险工具\n\n';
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
      description:
        'Quick configuration for common scenarios: development, production, minimal.',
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
                  autoSave: true,
                },
                api: {
                  openaiModel: 'gpt-4',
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
                  autoSave: true,
                },
                api: {
                  openaiModel: 'gpt-4',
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
                  autoSave: false,
                },
                api: {
                  openaiModel: 'gpt-3.5-turbo',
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
              const formattedValue = configManager.getFormattedValue(
                `${section}.${key}`,
              );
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
      description:
        'Show complete configuration template with all available options.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          const defaults = configManager.getDefaults();
          const metadata = configManager.getMetadata() as any[];

          let output = '## 📋 Complete Configuration Template\n\n';
          output +=
            'This template shows all available configuration options with their default values and descriptions.\n\n';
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
          output +=
            '3. Use `/config help <key>` for detailed help on specific settings\n';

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
              } else if (
                Object.values(ConfigCategory).includes(part as ConfigCategory)
              ) {
                category = part as ConfigCategory;
              }
            }
          }

          const config = scope
            ? configManager.getAll(scope)
            : configManager.getAll();
          const metadata = configManager.getMetadata() as any[];

          let output = '## Configuration Settings\n\n';

          if (scope) {
            output += `**Scope:** ${scope}\n\n`;
          } else {
            output += '**Scope:** All (merged)\n\n';
          }

          // 按类别组织配置项
          const categories = new Map<
            ConfigCategory,
            Array<{ key: string; value: any; meta: any }>
          >();

          for (const meta of metadata) {
            if (category && meta.category !== category) continue;

            const value = scope
              ? configManager.get(meta.key, scope)
              : configManager.get(meta.key);
            if (value !== undefined) {
              if (!categories.has(meta.category)) {
                categories.set(meta.category, []);
              }
              categories
                .get(meta.category)!
                .push({ key: meta.key, value, meta });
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
          if (
            Object.values(ConfigScope).includes(lastPart as ConfigScope) &&
            parts.length > 2
          ) {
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
            const fileInfo = info.find((i) => i.scope === scope);
            output += `### ${scope.charAt(0).toUpperCase() + scope.slice(1)}\n`;
            output += `**Path:** \`${path}\`\n`;

            if (fileInfo) {
              output += `**Exists:** ${fileInfo.exists ? '[OK]' : '❌'}\n`;
              if (fileInfo.exists) {
                output += `**Readable:** ${fileInfo.readable ? '[OK]' : '❌'}\n`;
                output += `**Writable:** ${fileInfo.writable ? '[OK]' : '❌'}\n`;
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
            output +=
              'This key is not recognized in the current configuration schema.\n\n';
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
      description:
        'Validate current configuration and provide optimization suggestions.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          const validation = configManager.validate();
          const allConfig = configManager.getAll();

          let output = '## 🔍 Configuration Validation Report\n\n';

          if (validation.valid) {
            output += '[OK] **Status:** Configuration is valid\n\n';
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
            output +=
              '- Consider setting `telemetry.target` when telemetry is enabled\n';
          }

          // 检查记忆设置
          if (
            allConfig.memory?.maxMemorySize &&
            allConfig.memory.maxMemorySize > 5120
          ) {
            output += '- Large memory size (>5MB) may impact performance\n';
          }

          // 检查工具设置
          if (
            allConfig.tools?.toolTimeout &&
            allConfig.tools.toolTimeout < 10
          ) {
            output += '- Very short tool timeout (<10s) may cause failures\n';
          }

          if (validation.valid && validation.warnings.length === 0) {
            output +=
              'No optimization suggestions at this time. Your configuration looks good! 🎉\n';
          }

          output += '\n### 🛠️ Next Steps\n\n';
          output += '- Use `/config set <key> <value>` to fix any issues\n';
          output +=
            '- Use `/config help <key>` for detailed help on specific settings\n';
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
    {
      name: 'status',
      description: 'Check configuration status and get recommendations.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        const adapter = getGlobalConfigAdapter();
        const configManager = adapter.getConfigManager();

        try {
          // 创建状态检查器和设置向导
          const statusChecker = new ConfigStatusChecker(configManager);
          const setupGuide = new FirstTimeSetupGuide(configManager);

          // 检查配置状态
          const status = await statusChecker.checkConfigStatus();

          // 生成状态报告
          const report = setupGuide.generateStatusReport(status);

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: report,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to check configuration status: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },

    {
      name: 'env-status',
      description: 'Check SII environment variables status.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const report = SIIEnvironmentManager.generateStatusReport();

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: report,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to check environment status: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'env-guide',
      description: 'Show environment variables setup guide.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const guide = SIIEnvironmentManager.getEnvironmentSetupGuide();

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: guide,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to show environment guide: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'migrate',
      description:
        'Show migration guide from legacy environment variables to SII_ prefixed ones. Use --auto for automatic migration.',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        try {
          const isAutoMigration =
            args && (args.includes('--auto') || args.includes('--copy'));

          if (isAutoMigration) {
            // 执行自动迁移
            if (!SIIEnvironmentManager.canAutoMigrate()) {
              const envStatus = SIIEnvironmentManager.getEnvironmentStatus();
              let errorMessage = '❌ 无法执行自动迁移\n\n';

              if (!envStatus.legacyDetection.hasLegacyVars) {
                errorMessage +=
                  '原因：未检测到传统环境变量 (OPENAI_API_KEY, OPENAI_MODEL)';
              } else if (!envStatus.legacyDetection.isComplete) {
                errorMessage +=
                  '原因：传统环境变量配置不完整，缺少 OPENAI_API_KEY';
              } else if (envStatus.hasValidApiKey || envStatus.hasModel) {
                errorMessage +=
                  '原因：已存在 SII 环境变量配置，避免覆盖现有设置';
              }

              errorMessage += '\n\n💡 运行 `/config migrate` 查看手动迁移指导';

              context.ui.addItem(
                {
                  type: MessageType.ERROR,
                  text: errorMessage,
                },
                Date.now(),
              );
              return;
            }

            // 执行迁移
            const migrationResult =
              SIIEnvironmentManager.performAutoMigration();

            if (migrationResult.success) {
              // 尝试持久化配置
              const envVars: Record<string, string> = {};
              migrationResult.migratedVars.forEach((varName) => {
                const value = process.env[varName];
                if (value) {
                  envVars[varName] = value;
                }
              });

              const persistResult =
                await ConfigPersistenceManager.persistSIIEnvironmentVariables(
                  envVars,
                );

              let successMessage = '[OK] 自动迁移成功完成！\n\n';
              successMessage += `已迁移 ${migrationResult.migratedCount} 个环境变量：\n`;
              for (const varName of migrationResult.migratedVars) {
                successMessage += `- ${varName}\n`;
              }
              successMessage += '\n';

              if (persistResult.success) {
                successMessage += `[OK] 配置已持久化到：${persistResult.filePath}\n\n`;

                // 尝试自动刷新环境变量
                try {
                  const refreshResult =
                    await ConfigPersistenceManager.autoRefreshEnvironment(
                      persistResult.filePath!,
                    );
                  if (refreshResult.success) {
                    successMessage += `[OK] 环境变量已自动刷新（${refreshResult.method}）\n\n`;
                    successMessage += `🎉 迁移完成！配置已生效，您可以立即使用 SII CLI。\n\n`;
                  } else {
                    successMessage += `⚠️ 自动刷新失败：${refreshResult.error}\n\n`;
                    successMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
                    successMessage += `或重启终端以使配置生效。\n\n`;
                  }
                } catch (error) {
                  successMessage += `⚠️ 自动刷新过程中出错：${error}\n\n`;
                  successMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
                }
              } else {
                successMessage += `⚠️ 自动持久化失败，请手动设置：\n\n`;
                successMessage += `${persistResult.manualCommand}\n\n`;
              }

              successMessage += '🔍 运行 `/config env-status` 验证配置状态';

              context.ui.addItem(
                {
                  type: MessageType.INFO,
                  text: successMessage,
                },
                Date.now(),
              );
            } else {
              context.ui.addItem(
                {
                  type: MessageType.ERROR,
                  text: `❌ 自动迁移失败: ${migrationResult.error}`,
                },
                Date.now(),
              );
            }
            return;
          }

          // 显示迁移指导
          const envStatus = SIIEnvironmentManager.getEnvironmentStatus();

          if (!envStatus.legacyDetection.hasLegacyVars) {
            context.ui.addItem(
              {
                type: MessageType.INFO,
                text: '[OK] 没有检测到需要迁移的传统环境变量\n\n当前系统已经使用 SII_ 前缀的环境变量，无需迁移。',
              },
              Date.now(),
            );
            return;
          }

          let migrationMessage =
            SIIEnvironmentManager.generateMigrationMessage();

          // 添加详细的迁移步骤
          migrationMessage += '\n\n## 📋 详细迁移步骤\n\n';
          migrationMessage += '**手动迁移：**\n';
          migrationMessage += '1. 复制现有环境变量值到 SII_ 前缀变量\n';
          migrationMessage +=
            '2. 验证新环境变量生效：运行 `/config env-status`\n';
          migrationMessage += '3. 测试 SII CLI 功能：确保一切正常工作\n';
          migrationMessage +=
            '4. 清理旧环境变量：删除传统的环境变量（可选）\n\n';

          // 检查是否可以自动迁移
          if (SIIEnvironmentManager.canAutoMigrate()) {
            migrationMessage += '**自动迁移：**\n';
            migrationMessage +=
              '运行 `/config migrate --auto` 自动复制传统环境变量到 SII_ 前缀变量\n\n';
          }

          migrationMessage +=
            '💡 **提示**：您可以同时保留两套环境变量，SII CLI 只会使用 SII_ 前缀的变量。';

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: migrationMessage,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to show migration guide: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'persist',
      description:
        'Persist current SII environment variables to shell configuration file.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const envStatus = SIIEnvironmentManager.getEnvironmentStatus();

          if (!envStatus.isComplete) {
            context.ui.addItem(
              {
                type: MessageType.ERROR,
                text: '❌ SII 环境变量配置不完整\n\n请先设置完整的 SII 环境变量：\n- SII_OPENAI_API_KEY\n- SII_OPENAI_MODEL\n\n运行 `/config env-guide` 获取设置指南',
              },
              Date.now(),
            );
            return;
          }

          // 收集当前的 SII 环境变量
          const envVars: Record<string, string> = {};
          const siiConfig = SIIEnvironmentManager.getSIIEnvironmentConfig();

          if (siiConfig.apiKey) {
            envVars.SII_OPENAI_API_KEY = siiConfig.apiKey;
          }
          if (siiConfig.model) {
            envVars.SII_OPENAI_MODEL = siiConfig.model;
          }
          if (siiConfig.baseUrl) {
            envVars.SII_OPENAI_BASE_URL = siiConfig.baseUrl;
          }

          // 尝试持久化
          const persistResult =
            await ConfigPersistenceManager.persistSIIEnvironmentVariables(
              envVars,
            );

          let resultMessage = '';

          if (persistResult.success) {
            resultMessage = '[OK] 配置持久化成功！\n\n';
            resultMessage += `配置已写入：${persistResult.filePath}\n\n`;

            // 尝试自动刷新环境变量
            try {
              const refreshResult =
                await ConfigPersistenceManager.autoRefreshEnvironment(
                  persistResult.filePath!,
                );
              if (refreshResult.success) {
                resultMessage += `[OK] 环境变量已自动刷新（${refreshResult.method}）\n\n`;
                resultMessage += `🎉 配置已生效！您可以立即使用 SII CLI。\n\n`;
                resultMessage +=
                  '现在您的 SII 环境变量将在新的终端会话中自动生效。';
              } else {
                resultMessage += `⚠️ 自动刷新失败：${refreshResult.error}\n\n`;
                resultMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
                resultMessage += `或重启终端以使配置生效。\n\n`;
                resultMessage +=
                  '现在您的 SII 环境变量将在新的终端会话中自动生效。';
              }
            } catch (error) {
              resultMessage += `⚠️ 自动刷新过程中出错：${error}\n\n`;
              resultMessage += `请手动重新加载配置：${persistResult.manualCommand}\n\n`;
              resultMessage +=
                '现在您的 SII 环境变量将在新的终端会话中自动生效。';
            }
          } else {
            resultMessage = '⚠️ 自动持久化失败\n\n';
            resultMessage += `错误：${persistResult.error}\n\n`;
            resultMessage += '请手动将以下内容添加到您的 shell 配置文件：\n\n';
            resultMessage += `${persistResult.manualCommand}\n\n`;
            resultMessage += ConfigPersistenceManager.getPersistenceGuide();
          }

          context.ui.addItem(
            {
              type: persistResult.success
                ? MessageType.INFO
                : MessageType.ERROR,
              text: resultMessage,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `持久化配置时出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'auth-status',
      description: 'Check authentication status and connection health.',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          // Get the current content generator from config
          const config = context.services.config;
          if (!config) {
            context.ui.addItem(
              {
                type: MessageType.ERROR,
                text: '❌ Configuration not available to check authentication status.',
              },
              Date.now(),
            );
            return;
          }

          const geminiClient = config.getGeminiClient();
          if (!geminiClient) {
            context.ui.addItem(
              {
                type: MessageType.ERROR,
                text: '❌ No Gemini client available to check authentication status.',
              },
              Date.now(),
            );
            return;
          }

          const contentGenerator = geminiClient.getContentGenerator();
          if (!contentGenerator) {
            context.ui.addItem(
              {
                type: MessageType.ERROR,
                text: '❌ No content generator available to check authentication status.',
              },
              Date.now(),
            );
            return;
          }

          // Check authentication status
          const authStatus = await getAuthStatusFromGenerator(contentGenerator);

          if (!authStatus) {
            context.ui.addItem(
              {
                type: MessageType.INFO,
                text: '❓ Authentication status check not supported for current authentication method.',
              },
              Date.now(),
            );
            return;
          }

          // Format the detailed status report
          const { summary, details, color } =
            formatAuthStatusDetailed(authStatus);

          let output = `## 🔐 Authentication Status Report\n\n`;
          output += `${summary}\n\n`;

          output += `### Details\n\n`;
          for (const detail of details) {
            output += `- ${detail}\n`;
          }
          output += '\n';

          // Add error guidance if authentication failed
          if (!authStatus.isAuthenticated) {
            const guidance = getAuthErrorGuidance(authStatus);
            if (guidance) {
              output += `### 💡 Troubleshooting\n\n`;
              output += `${guidance}\n\n`;
            }
          }

          // Add configuration information
          output += `### 📋 Quick Actions\n\n`;
          if (authStatus.isAuthenticated) {
            output += `- Use \`/about\` to see system information\n`;
            output += `- Use \`/config env-status\` to check environment variables\n`;
          } else {
            output += `- Use \`/config env-status\` to check environment variables\n`;
            output += `- Use \`/config env-guide\` for setup instructions\n`;
            if (authStatus.method === 'SII') {
              output += `- Check that SII_USERNAME and SII_PASSWORD are set correctly\n`;
            } else if (authStatus.method === 'OpenAI') {
              output += `- Check that SII_OPENAI_API_KEY is set correctly\n`;
            }
          }

          context.ui.addItem(
            {
              type: authStatus.isAuthenticated
                ? MessageType.INFO
                : MessageType.ERROR,
              text: output,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `Failed to check authentication status: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'migrate-to-env',
      description: '将环境变量从 shell 配置文件迁移到 .env 文件',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const { EnvFileManager } = await import('@gair/sii-cli-core');

          // 执行迁移
          const migrationResult = await EnvFileManager.migrateFromShellConfig();

          if (migrationResult.success) {
            let resultMessage = '✅ 环境变量迁移成功！\n\n';
            resultMessage += `迁移了 ${migrationResult.migratedCount} 个环境变量：\n`;
            migrationResult.migratedVars.forEach(varName => {
              resultMessage += `  - ${varName}\n`;
            });
            resultMessage += `\n目标文件：${migrationResult.targetFile}\n`;

            if (migrationResult.backup?.created) {
              resultMessage += `备份文件：${migrationResult.backup.path}\n`;
            }

            resultMessage += '\n💡 建议：\n';
            resultMessage += '1. 重启终端或运行 `source ~/.bashrc` 使配置生效\n';
            resultMessage += '2. 验证环境变量：运行 `/config env-status`\n';
            resultMessage += '3. 如有问题，可从备份文件恢复\n';

            context.ui.addItem(
              {
                type: MessageType.INFO,
                text: resultMessage,
              },
              Date.now(),
            );
          } else {
            let errorMessage = '❌ 环境变量迁移失败\n\n';
            errorMessage += `错误：${migrationResult.error}\n\n`;
            errorMessage += '💡 可能的原因：\n';
            errorMessage += '1. 没有找到需要迁移的 shell 配置\n';
            errorMessage += '2. 没有有效的 SII 环境变量\n';
            errorMessage += '3. .env 文件写入权限问题\n\n';
            errorMessage += '请检查您的配置或手动设置环境变量。';

            context.ui.addItem(
              {
                type: MessageType.ERROR,
                text: errorMessage,
              },
              Date.now(),
            );
          }
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `迁移过程中出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'env-file-status',
      description: '检查 .env 文件状态和环境变量配置',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const { EnvFileManager, SIIEnvironmentManager } = await import('@gair/sii-cli-core');

          // 查找 .env 文件
          const envFilePath = EnvFileManager.findBestEnvFilePath();
          const envFileExists = require('fs').existsSync(envFilePath);

          let statusMessage = '📋 .env 文件状态报告\n\n';

          // .env 文件状态
          statusMessage += '📁 .env 文件信息：\n';
          statusMessage += `  路径：${envFilePath}\n`;
          statusMessage += `  存在：${envFileExists ? '✅ 是' : '❌ 否'}\n`;

          if (envFileExists) {
            // 验证文件语法
            const validation = EnvFileManager.validateEnvFile(envFilePath);
            statusMessage += `  语法：${validation.valid ? '✅ 有效' : '❌ 无效'}\n`;
            if (!validation.valid) {
              statusMessage += `  错误：${validation.errors.join(', ')}\n`;
            }

            // 读取 .env 文件中的 SII 变量
            const envFileVars = EnvFileManager.readEnvFile(envFilePath);
            const siiVarsInFile = Object.keys(envFileVars).filter(key => key.startsWith('SII_'));
            statusMessage += `  SII 变量数量：${siiVarsInFile.length}\n`;
          }

          statusMessage += '\n';

          // 当前环境变量状态
          const envStatus = SIIEnvironmentManager.getEnvironmentStatus();
          statusMessage += '🔧 当前环境变量状态：\n';
          statusMessage += `  配置完整性：${envStatus.isComplete ? '✅ 完整' : '❌ 不完整'}\n`;
          statusMessage += `  API 密钥：${envStatus.hasValidApiKey ? '✅ 已设置' : '❌ 未设置'}\n`;
          statusMessage += `  模型配置：${envStatus.hasModel ? '✅ 已设置' : '❌ 未设置'}\n`;

          // 获取所有 SII 环境变量
          const allSiiVars = EnvFileManager.getSIIEnvironmentVariables(envFilePath);
          statusMessage += `  SII 变量总数：${Object.keys(allSiiVars).length}\n`;

          if (Object.keys(allSiiVars).length > 0) {
            statusMessage += '\n📝 当前 SII 环境变量：\n';
            Object.entries(allSiiVars).forEach(([key, value]) => {
              // 对敏感信息进行掩码处理
              let displayValue = value;
              if (key.includes('KEY') || key.includes('PASSWORD')) {
                displayValue = value.length > 8 ?
                  `${value.substring(0, 4)}...${value.substring(value.length - 4)}` :
                  '***';
              }
              statusMessage += `  ${key}: ${displayValue}\n`;
            });
          }

          // 迁移建议
          if (!envFileExists && envStatus.isComplete) {
            statusMessage += '\n💡 建议：\n';
            statusMessage += '检测到您有完整的环境变量配置，但没有 .env 文件。\n';
            statusMessage += '运行 `/config migrate-to-env` 将配置迁移到 .env 文件。\n';
          }

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: statusMessage,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `检查 .env 文件状态时出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'reload-env',
      description: '立即重新加载 .env 文件并同步到当前进程环境变量',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const { EnvFileManager } = await import('@gair/sii-cli-core');

          // 重新加载 .env 文件
          const reloadResult = EnvFileManager.reloadEnvFile();

          if (reloadResult.success) {
            // 同步所有 SII 变量到 process.env
            const syncResult = EnvFileManager.syncAllSIIVariablesToProcessEnv();

            let resultMessage = '✅ 环境变量重新加载成功！\n\n';
            resultMessage += `📁 .env 文件加载了 ${reloadResult.loadedVars.length} 个变量\n`;
            resultMessage += `🔄 同步了 ${syncResult.syncedVars.length} 个 SII 变量到进程环境\n\n`;

            if (reloadResult.loadedVars.length > 0) {
              resultMessage += '📝 加载的变量：\n';
              reloadResult.loadedVars.forEach(varName => {
                const displayValue = varName.includes('KEY') || varName.includes('PASSWORD') ?
                  '***' : process.env[varName] || '';
                resultMessage += `  - ${varName}: ${displayValue}\n`;
              });
            }

            resultMessage += '\n💡 配置已立即生效，无需重启应用！\n';

            context.ui.addItem(
              {
                type: MessageType.INFO,
                text: resultMessage,
              },
              Date.now(),
            );
          } else {
            let errorMessage = '❌ 环境变量重新加载失败\n\n';
            errorMessage += `错误：${reloadResult.error}\n\n`;
            errorMessage += '💡 可能的原因：\n';
            errorMessage += '1. .env 文件不存在或无法读取\n';
            errorMessage += '2. .env 文件语法错误\n';
            errorMessage += '3. 文件权限问题\n\n';
            errorMessage += '请检查您的 .env 文件或运行 `/config env-file-status` 查看详细状态。';

            context.ui.addItem(
              {
                type: MessageType.ERROR,
                text: errorMessage,
              },
              Date.now(),
            );
          }
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `重新加载环境变量时出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'sync-env',
      description: '强制同步所有 SII 环境变量到当前进程（用于调试配置问题）',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const { EnvFileManager } = await import('@gair/sii-cli-core');

          // 获取环境状态
          const envStatus = EnvFileManager.getEnvironmentStatus();

          // 强制同步所有变量
          const syncResult = EnvFileManager.syncAllSIIVariablesToProcessEnv();

          let resultMessage = '🔄 SII 环境变量同步报告\n\n';

          // 显示 .env 文件状态
          resultMessage += `📁 .env 文件状态：\n`;
          resultMessage += `  路径：${envStatus.envFile.path}\n`;
          resultMessage += `  存在：${envStatus.envFile.exists ? '✅' : '❌'}\n`;
          resultMessage += `  变量数量：${Object.keys(envStatus.envFile.variables).length}\n\n`;

          // 显示同步结果
          if (syncResult.success) {
            resultMessage += `✅ 同步成功！\n`;
            resultMessage += `🔄 同步了 ${syncResult.syncedVars.length} 个变量\n\n`;

            if (syncResult.syncedVars.length > 0) {
              resultMessage += '📝 同步的变量：\n';
              syncResult.syncedVars.forEach(varName => {
                resultMessage += `  - ${varName}\n`;
              });
              resultMessage += '\n';
            }
          } else {
            resultMessage += `❌ 同步失败：${syncResult.error}\n\n`;
          }

          // 显示差异分析
          if (envStatus.differences.different.length > 0) {
            resultMessage += '⚠️  发现配置差异：\n';
            envStatus.differences.different.forEach(diff => {
              resultMessage += `  - ${diff.key}: 文件值与进程值不同\n`;
            });
            resultMessage += '\n';
          }

          resultMessage += '💡 如果仍有问题，请检查 .env 文件内容或重启应用。\n';

          context.ui.addItem(
            {
              type: syncResult.success ? MessageType.INFO : MessageType.ERROR,
              text: resultMessage,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `同步环境变量时出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'migrate-to-global',
      description: '将现有配置迁移到全局配置目录 (~/.sii/.env)',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const { EnvFileManager } = await import('@gair/sii-cli-core');

          // 检测现有配置
          const detection = EnvFileManager.detectExistingConfigurations();

          let statusMessage = '🔍 配置检测结果：\n\n';
          statusMessage += `📁 全局配置 (~/.sii/.env): ${detection.hasGlobalConfig ? '✅ 存在' : '❌ 不存在'}\n`;
          statusMessage += `📁 项目配置 (./.sii/.env): ${detection.hasProjectConfig ? '✅ 存在' : '❌ 不存在'}\n`;
          statusMessage += `📁 旧配置 (./.env): ${detection.hasLegacyConfig ? '✅ 存在' : '❌ 不存在'}\n\n`;

          if (detection.recommendations.length > 0) {
            statusMessage += '💡 建议：\n';
            detection.recommendations.forEach(rec => {
              statusMessage += `  - ${rec}\n`;
            });
            statusMessage += '\n';
          }

          if (detection.migrationNeeded) {
            statusMessage += '🔄 执行迁移...\n';
            const migrationResult = await EnvFileManager.migrateToGlobalConfig();

            if (migrationResult.success) {
              statusMessage += '✅ 迁移成功！\n\n';
              statusMessage += `📂 源文件: ${migrationResult.migratedFrom}\n`;
              statusMessage += `📂 目标文件: ${migrationResult.migratedTo}\n`;
              statusMessage += `📝 迁移变量: ${migrationResult.migratedVars?.join(', ')}\n\n`;
              statusMessage += '💡 现在您可以在任何目录下使用 SII CLI！\n';
            } else {
              statusMessage += `❌ 迁移失败: ${migrationResult.error}\n`;
            }
          } else {
            statusMessage += '✅ 无需迁移，配置已是最新状态。\n';
          }

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: statusMessage,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `配置迁移过程中出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'config-status',
      description: '显示详细的配置状态和层级信息',
      kind: CommandKind.BUILT_IN,
      action: async (context) => {
        try {
          const { EnvFileManager } = await import('@gair/sii-cli-core');

          // 检测配置
          const detection = EnvFileManager.detectExistingConfigurations();

          let statusMessage = '📋 SII CLI 配置状态报告\n';
          statusMessage += '═'.repeat(50) + '\n\n';

          // 配置文件状态
          statusMessage += '📁 配置文件状态：\n';
          statusMessage += `  全局配置 (~/.sii/.env): ${detection.hasGlobalConfig ? '✅ 存在' : '❌ 不存在'}\n`;
          statusMessage += `  项目配置 (./.sii/.env): ${detection.hasProjectConfig ? '✅ 存在' : '❌ 不存在'}\n`;
          statusMessage += `  旧配置 (./.env): ${detection.hasLegacyConfig ? '✅ 存在' : '❌ 不存在'}\n\n`;

          // 当前生效的配置
          const mergedVars = EnvFileManager.getMergedSIIVariables();
          statusMessage += '🔧 当前生效的配置：\n';
          if (Object.keys(mergedVars).length > 0) {
            Object.entries(mergedVars).forEach(([key, value]) => {
              const displayValue = key.includes('PASSWORD') || key.includes('KEY') ? '***' : value;
              statusMessage += `  ${key}: ${displayValue}\n`;
            });
          } else {
            statusMessage += '  ❌ 未找到任何 SII 配置\n';
          }
          statusMessage += '\n';

          // 配置层级说明
          statusMessage += '📚 配置层级（优先级从高到低）：\n';
          statusMessage += '  1. 进程环境变量 (export SII_*=...)\n';
          statusMessage += '  2. 项目配置 (./.sii/.env)\n';
          statusMessage += '  3. 全局配置 (~/.sii/.env)\n';
          statusMessage += '  4. 默认值\n\n';

          // 建议
          if (detection.recommendations.length > 0) {
            statusMessage += '💡 建议：\n';
            detection.recommendations.forEach(rec => {
              statusMessage += `  - ${rec}\n`;
            });
            statusMessage += '\n';
          }

          // 快速操作指南
          statusMessage += '🚀 快速操作：\n';
          statusMessage += '  - 迁移到全局配置: /config migrate-to-global\n';
          statusMessage += '  - 重新加载配置: /config reload-env\n';
          statusMessage += '  - 同步环境变量: /config sync-env\n';

          context.ui.addItem(
            {
              type: MessageType.INFO,
              text: statusMessage,
            },
            Date.now(),
          );
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `获取配置状态时出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
    {
      name: 'ide-port',
      description: 'Manage IDE port configuration. Usage: /config ide-port [status|set <port>|migrate]',
      kind: CommandKind.BUILT_IN,
      action: async (context, args) => {
        try {
          const { IdePortManager } = await import('@gair/sii-cli-core');

          if (!args || args.length === 0 || args[0] === 'status') {
            // 显示 IDE 端口状态
            const statusReport = await IdePortManager.generateStatusReport();
            context.ui.addItem(
              {
                type: MessageType.INFO,
                text: statusReport,
              },
              Date.now(),
            );
          } else if (args[0] === 'set' && args[1]) {
            // 设置 IDE 端口
            const port = parseInt(args[1], 10);
            const validation = IdePortManager.validatePort(port);

            if (!validation.valid) {
              context.ui.addItem(
                {
                  type: MessageType.ERROR,
                  text: `❌ 端口验证失败: ${validation.message}`,
                },
                Date.now(),
              );
              return;
            }

            const isGlobal = args.includes('--global') || args.includes('-g');
            const level = isGlobal ? 'global' : 'project';

            const filePath = IdePortManager.setIdePort(port, level);

            let message = `✅ IDE 端口已设置为 ${port} (${level})\n`;
            message += `📂 配置文件: ${filePath}\n`;

            if (validation.message) {
              message += `💡 ${validation.message}\n`;
            }

            context.ui.addItem(
              {
                type: MessageType.INFO,
                text: message,
              },
              Date.now(),
            );
          } else if (args[0] === 'migrate') {
            // 迁移 IDE 端口配置到全局
            const migrationResult = IdePortManager.migrateToGlobal();

            if (migrationResult.success) {
              let message = '✅ IDE 端口配置迁移成功！\n';
              message += `📂 全局配置文件: ${migrationResult.globalPath}\n`;

              context.ui.addItem(
                {
                  type: MessageType.INFO,
                  text: message,
                },
                Date.now(),
              );
            } else {
              context.ui.addItem(
                {
                  type: MessageType.ERROR,
                  text: `❌ 迁移失败: ${migrationResult.error}`,
                },
                Date.now(),
              );
            }
          } else {
            // 显示使用帮助
            const helpMessage = `
🔧 IDE 端口配置管理

用法:
  /config ide-port                    - 显示当前状态
  /config ide-port status             - 显示详细状态
  /config ide-port set <port>         - 设置项目级端口
  /config ide-port set <port> --global - 设置全局端口
  /config ide-port migrate            - 迁移到全局配置

示例:
  /config ide-port set 35000          - 设置项目端口为 35000
  /config ide-port set 35000 -g       - 设置全局端口为 35000

推荐端口范围: 30000-39999
            `;

            context.ui.addItem(
              {
                type: MessageType.INFO,
                text: helpMessage,
              },
              Date.now(),
            );
          }
        } catch (error) {
          context.ui.addItem(
            {
              type: MessageType.ERROR,
              text: `IDE 端口管理出错: ${error}`,
            },
            Date.now(),
          );
        }
      },
    },
  ],
};
