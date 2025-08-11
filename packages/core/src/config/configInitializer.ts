/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 配置初始化器 - 统一的配置初始化逻辑
 * 提供简单、一致的配置初始化接口
 */

import * as fs from 'fs';
import * as path from 'path';
import { ConfigManager } from './configManager.js';
import { ConfigScope, UnifiedConfig } from './configSchema.js';
import {
  getConfigTemplate,
  getConfigTemplateDescription,
} from './configTemplates.js';

/**
 * 初始化选项
 */
export interface InitOptions {
  /** 是否覆盖现有配置文件 */
  overwrite?: boolean;
  /** 是否创建目录 */
  createDir?: boolean;
  /** 自定义配置值 */
  customConfig?: Partial<UnifiedConfig>;
  /** 是否显示交互式提示 */
  interactive?: boolean;
}

/**
 * 用户操作选择
 */
export enum UserAction {
  OVERWRITE = 'overwrite',
  CANCEL = 'cancel',
  MERGE = 'merge',
  VIEW_ONLY = 'view',
}

/**
 * 初始化结果
 */
export interface InitResult {
  /** 是否成功 */
  success: boolean;
  /** 配置文件路径 */
  configPath: string;
  /** 是否是新创建的文件 */
  created: boolean;
  /** 应用的配置 */
  config: Partial<UnifiedConfig>;
  /** 错误信息（如果失败） */
  error?: string;
}

/**
 * 配置初始化器类
 */
export class ConfigInitializer {
  constructor(private configManager: ConfigManager) {}

  /**
   * 初始化配置
   */
  async initializeConfig(
    scope: ConfigScope,
    options: InitOptions = {},
  ): Promise<InitResult> {
    try {
      const configPaths = this.configManager.getConfigPaths();
      const configPath = configPaths[scope];

      // 检查配置文件是否已存在
      const exists = fs.existsSync(configPath);
      if (exists && !options.overwrite) {
        // 如果是交互式模式，返回特殊的结果让调用者处理
        if (options.interactive) {
          return {
            success: false,
            configPath,
            created: false,
            config: {},
            error: 'CONFIG_EXISTS_INTERACTIVE',
          };
        }

        return {
          success: false,
          configPath,
          created: false,
          config: {},
          error: `Configuration file already exists at ${configPath}. Use overwrite option to replace it.`,
        };
      }

      // 确保目录存在
      if (options.createDir !== false) {
        const dir = path.dirname(configPath);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
      }

      // 获取配置模板
      const template = getConfigTemplate(scope);

      // 应用自定义配置
      const finalConfig = options.customConfig
        ? this.mergeConfig(template, options.customConfig)
        : template;

      // 保存配置文件
      await this.configManager.setAll(finalConfig, scope);

      return {
        success: true,
        configPath,
        created: !exists,
        config: finalConfig,
      };
    } catch (error) {
      return {
        success: false,
        configPath: '',
        created: false,
        config: {},
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 生成配置初始化的描述信息
   */
  generateInitDescription(scope: ConfigScope, result: InitResult): string {
    const scopeName = this.getScopeName(scope);

    if (!result.success) {
      return `## ❌ ${scopeName}配置初始化失败\n\n错误: ${result.error}`;
    }

    let output = `## 🎉 ${scopeName}配置初始化完成\n\n`;
    output += `配置文件已${result.created ? '创建' : '更新'}于: \`${result.configPath}\`\n\n`;

    // 添加配置描述
    const description = getConfigTemplateDescription(scope);
    output += `### 配置说明\n\n${description}\n\n`;

    // 显示应用的配置项
    output += '### 已应用的配置:\n\n';
    for (const [section, settings] of Object.entries(result.config)) {
      if (settings && typeof settings === 'object') {
        output += `**${section}**:\n`;
        for (const [key, value] of Object.entries(settings)) {
          output += `- ${key}: ${this.formatConfigValue(value)}\n`;
        }
        output += '\n';
      }
    }

    // 添加后续操作建议
    output += '### 下一步操作:\n\n';
    output += '1. 使用 `/config list` 查看所有设置\n';
    output += '2. 使用 `/config set <key> <value>` 自定义设置\n';
    output += '3. 使用 `/config help <key>` 获取特定设置的帮助\n';
    output += '4. 使用 `/config validate` 检查配置\n';

    return output;
  }

  /**
   * 检查配置文件是否存在
   */
  configExists(scope: ConfigScope): boolean {
    const configPaths = this.configManager.getConfigPaths();
    const configPath = configPaths[scope];
    return fs.existsSync(configPath);
  }

  /**
   * 获取配置文件信息
   */
  getConfigInfo(scope: ConfigScope): {
    path: string;
    exists: boolean;
    size?: number;
    modified?: Date;
  } {
    const configPaths = this.configManager.getConfigPaths();
    const configPath = configPaths[scope];
    const exists = fs.existsSync(configPath);

    let size: number | undefined;
    let modified: Date | undefined;

    if (exists) {
      try {
        const stats = fs.statSync(configPath);
        size = stats.size;
        modified = stats.mtime;
      } catch (error) {
        // 忽略错误
      }
    }

    return {
      path: configPath,
      exists,
      size,
      modified,
    };
  }

  /**
   * 读取并显示现有配置内容
   */
  displayExistingConfig(scope: ConfigScope): string {
    const configPaths = this.configManager.getConfigPaths();
    const configPath = configPaths[scope];

    if (!fs.existsSync(configPath)) {
      return '配置文件不存在。';
    }

    try {
      const configContent = fs.readFileSync(configPath, 'utf-8');
      const config = JSON.parse(configContent);

      let output = `## 📋 当前${this.getScopeName(scope)}配置内容\n\n`;
      output += `**配置文件路径**: \`${configPath}\`\n\n`;

      // 格式化显示配置内容
      for (const [section, settings] of Object.entries(config)) {
        if (settings && typeof settings === 'object') {
          output += `### ${section}\n\n`;
          for (const [key, value] of Object.entries(settings)) {
            output += `- **${key}**: ${this.formatConfigValue(value)}\n`;
          }
          output += '\n';
        }
      }

      return output;
    } catch (error) {
      return `❌ 读取配置文件失败: ${error instanceof Error ? error.message : String(error)}`;
    }
  }

  /**
   * 生成配置文件存在时的交互式提示信息
   */
  generateExistingConfigPrompt(scope: ConfigScope): string {
    const scopeName = this.getScopeName(scope);
    const configInfo = this.getConfigInfo(scope);

    let output = `## ⚠️  ${scopeName}配置文件已存在\n\n`;
    output += `配置文件位置: \`${configInfo.path}\`\n`;

    if (configInfo.size !== undefined) {
      output += `文件大小: ${configInfo.size} 字节\n`;
    }
    if (configInfo.modified) {
      output += `最后修改: ${configInfo.modified.toLocaleString()}\n`;
    }
    output += '\n';

    // 显示当前配置内容
    output += this.displayExistingConfig(scope);

    output += '## 🤔 您希望如何处理？\n\n';
    output += '**选项说明**:\n';
    output += '- **覆盖 (overwrite)**: 用默认模板完全替换现有配置\n';
    output +=
      '- **合并 (merge)**: 将默认模板与现有配置合并，保留您的自定义设置\n';
    output += '- **取消 (cancel)**: 保持现有配置不变\n';
    output += '- **仅查看 (view)**: 只查看配置内容，不做任何修改\n\n';
    output += '请选择您的操作...\n';

    return output;
  }

  /**
   * 执行用户选择的操作
   */
  async executeUserAction(
    scope: ConfigScope,
    action: UserAction,
    options: InitOptions = {},
  ): Promise<InitResult> {
    switch (action) {
      case UserAction.OVERWRITE:
        return this.initializeConfig(scope, { ...options, overwrite: true });

      case UserAction.MERGE:
        return this.mergeWithExistingConfig(scope, options);

      case UserAction.CANCEL:
        return {
          success: true,
          configPath: this.configManager.getConfigPaths()[scope],
          created: false,
          config: {},
          error: 'User cancelled initialization',
        };

      case UserAction.VIEW_ONLY:
        return {
          success: true,
          configPath: this.configManager.getConfigPaths()[scope],
          created: false,
          config: {},
          error: 'View only - no changes made',
        };

      default:
        return {
          success: false,
          configPath: this.configManager.getConfigPaths()[scope],
          created: false,
          config: {},
          error: `Unknown action: ${action}`,
        };
    }
  }

  /**
   * 与现有配置合并
   */
  private async mergeWithExistingConfig(
    scope: ConfigScope,
    options: InitOptions,
  ): Promise<InitResult> {
    try {
      const configPaths = this.configManager.getConfigPaths();
      const configPath = configPaths[scope];

      // 读取现有配置
      const existingConfigContent = fs.readFileSync(configPath, 'utf-8');
      const existingConfig = JSON.parse(existingConfigContent);

      // 获取默认模板
      const template = getConfigTemplate(scope);

      // 合并配置：现有配置优先，模板填补缺失项
      const mergedConfig = this.mergeConfig(template, existingConfig);

      // 应用自定义配置
      const finalConfig = options.customConfig
        ? this.mergeConfig(mergedConfig, options.customConfig)
        : mergedConfig;

      // 保存合并后的配置
      await this.configManager.setAll(finalConfig, scope);

      return {
        success: true,
        configPath,
        created: false,
        config: finalConfig,
      };
    } catch (error) {
      return {
        success: false,
        configPath: this.configManager.getConfigPaths()[scope],
        created: false,
        config: {},
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 合并配置
   */
  private mergeConfig(
    base: Partial<UnifiedConfig>,
    custom: Partial<UnifiedConfig>,
  ): Partial<UnifiedConfig> {
    const result = { ...base };

    for (const [key, value] of Object.entries(custom)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        // 深度合并对象
        result[key as keyof UnifiedConfig] = {
          ...(result[key as keyof UnifiedConfig] as any),
          ...value,
        };
      } else {
        // 直接覆盖
        result[key as keyof UnifiedConfig] = value as any;
      }
    }

    return result;
  }

  /**
   * 获取作用域名称
   */
  private getScopeName(scope: ConfigScope): string {
    switch (scope) {
      case ConfigScope.GLOBAL:
        return '全局';
      case ConfigScope.PROJECT:
        return '项目';
      case ConfigScope.SESSION:
        return '会话';
      default:
        return '未知';
    }
  }

  /**
   * 格式化配置值用于显示
   */
  private formatConfigValue(value: any): string {
    if (value === null) {
      return 'null';
    }
    if (value === undefined) {
      return 'undefined';
    }
    if (typeof value === 'string') {
      return `"${value}"`;
    }
    if (typeof value === 'boolean') {
      return value ? 'true' : 'false';
    }
    if (typeof value === 'number') {
      return String(value);
    }
    if (Array.isArray(value)) {
      return `[${value.map((v) => this.formatConfigValue(v)).join(', ')}]`;
    }
    if (typeof value === 'object') {
      return JSON.stringify(value);
    }
    return String(value);
  }
}
