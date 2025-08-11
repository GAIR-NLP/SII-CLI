/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import { homedir } from 'os';
import * as path from 'path';
import {
  ConfigCategory,
  ConfigChangeEvent,
  ConfigFileInfo,
  ConfigMetadata,
  ConfigScope,
  ConfigValidationResult,
  DEFAULT_CONFIG,
  IConfigManager,
  UnifiedConfig,
} from './configSchema.js';
import {
  EnvironmentHandler,
  EnvironmentProcessingResult,
} from './environmentHandler.js';
import {
  formatNumericValue,
  getNumericFieldConfig,
  getNumericFieldHelp,
  validateNumericField,
} from './valueProcessors.js';

/**
 * 统一配置管理器实现
 * 负责管理所有作用域的配置文件，提供统一的配置访问接口
 */
export class ConfigManager implements IConfigManager {
  private configs: Map<ConfigScope, UnifiedConfig> = new Map();
  private changeListeners: Array<(event: ConfigChangeEvent) => void> = [];
  private configPaths: Record<ConfigScope, string>;

  constructor(workspaceDir: string = process.cwd()) {
    this.configPaths = this.initializeConfigPaths(workspaceDir);
    this.loadAllConfigs();
  }

  /**
   * 初始化配置文件路径
   */
  private initializeConfigPaths(
    workspaceDir: string,
  ): Record<ConfigScope, string> {
    return {
      [ConfigScope.GLOBAL]: path.join(homedir(), '.sii', 'config.json'),
      [ConfigScope.PROJECT]: path.join(workspaceDir, '.sii', 'config.json'),
      [ConfigScope.SESSION]: path.join(workspaceDir, '.sii', 'session.json'),
    };
  }

  /**
   * 加载所有配置文件
   */
  private async loadAllConfigs(): Promise<void> {
    for (const scope of Object.values(ConfigScope)) {
      await this.load(scope);
    }
  }

  /**
   * 获取配置值，支持点号路径 (如 'telemetry.enabled')
   */
  get<T = any>(key: string, scope?: ConfigScope): T | undefined {
    if (scope) {
      const config = this.configs.get(scope);
      const value = this.getNestedValue(config, key);

      // 如果是对象类型，需要与默认值合并
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const defaultValue = this.getNestedValue(DEFAULT_CONFIG, key);
        if (defaultValue && typeof defaultValue === 'object') {
          return { ...defaultValue, ...value } as T;
        }
      }

      return value;
    }

    // 按优先级顺序查找并合并：SESSION > PROJECT > GLOBAL
    const searchOrder = [
      ConfigScope.SESSION,
      ConfigScope.PROJECT,
      ConfigScope.GLOBAL,
    ];

    let result: any = undefined;
    let foundValue = false;

    for (const searchScope of searchOrder) {
      const config = this.configs.get(searchScope);
      const value = this.getNestedValue(config, key);
      if (value !== undefined) {
        if (!foundValue) {
          result = value;
          foundValue = true;
        }
        // 如果是对象类型，进行合并
        if (
          typeof value === 'object' &&
          !Array.isArray(value) &&
          typeof result === 'object' &&
          !Array.isArray(result)
        ) {
          result = { ...result, ...value };
        }
      }
    }

    // 如果找到了值，与默认值合并（如果是对象）
    if (
      foundValue &&
      result &&
      typeof result === 'object' &&
      !Array.isArray(result)
    ) {
      const defaultValue = this.getNestedValue(DEFAULT_CONFIG, key);
      if (defaultValue && typeof defaultValue === 'object') {
        return { ...defaultValue, ...result } as T;
      }
    }

    // 如果没有找到值，返回默认值
    return foundValue ? result : this.getNestedValue(DEFAULT_CONFIG, key);
  }

  /**
   * 设置配置值
   */
  async set<T = any>(
    key: string,
    value: T,
    scope: ConfigScope = ConfigScope.GLOBAL,
  ): Promise<void> {
    const config = this.configs.get(scope) || {};
    const oldValue = this.getNestedValue(config, key);

    // 处理数值字段
    const numericValidation = validateNumericField(key, value);
    if (!numericValidation.valid) {
      throw new Error(`Invalid value for ${key}: ${numericValidation.error}`);
    }

    // 使用处理后的值（如果是数值字段）
    const processedValue =
      numericValidation.processedValue !== undefined
        ? numericValidation.processedValue
        : value;

    this.setNestedValue(config, key, processedValue);
    this.configs.set(scope, config);

    // 保存到文件
    await this.save(scope);

    // 触发变更事件
    this.emitChange({
      scope,
      key,
      oldValue,
      newValue: processedValue,
      timestamp: new Date(),
    });
  }

  /**
   * 检查配置项是否存在
   */
  has(key: string, scope?: ConfigScope): boolean {
    return this.get(key, scope) !== undefined;
  }

  /**
   * 获取格式化的配置值显示
   */
  getFormattedValue(key: string, scope?: ConfigScope): string {
    const value = this.get(key, scope);
    const fieldConfig = getNumericFieldConfig(key);

    if (fieldConfig) {
      return formatNumericValue(value, fieldConfig);
    }

    // 非数值字段的通用格式化
    if (value === null || value === undefined) {
      return '未设置';
    }

    if (typeof value === 'boolean') {
      return value ? '启用' : '禁用';
    }

    if (typeof value === 'object') {
      return JSON.stringify(value, null, 2);
    }

    return String(value);
  }

  /**
   * 删除配置项
   */
  async delete(
    key: string,
    scope: ConfigScope = ConfigScope.GLOBAL,
  ): Promise<void> {
    const config = this.configs.get(scope) || {};
    const oldValue = this.getNestedValue(config, key);

    this.deleteNestedValue(config, key);
    this.configs.set(scope, config);

    await this.save(scope);

    this.emitChange({
      scope,
      key,
      oldValue,
      newValue: undefined,
      timestamp: new Date(),
    });
  }

  /**
   * 获取指定作用域的所有配置
   */
  getAll(scope?: ConfigScope): UnifiedConfig {
    if (scope) {
      return { ...this.configs.get(scope) };
    }

    // 合并所有作用域的配置
    const merged: UnifiedConfig = { ...DEFAULT_CONFIG };

    for (const mergeScope of [
      ConfigScope.GLOBAL,
      ConfigScope.PROJECT,
      ConfigScope.SESSION,
    ]) {
      const config = this.configs.get(mergeScope);
      if (config) {
        this.deepMerge(merged, config);
      }
    }

    return merged;
  }

  /**
   * 设置指定作用域的所有配置
   */
  async setAll(
    config: Partial<UnifiedConfig>,
    scope: ConfigScope = ConfigScope.GLOBAL,
  ): Promise<void> {
    const oldConfig = this.configs.get(scope) || {};
    this.configs.set(scope, { ...config });

    await this.save(scope);

    // 为每个变更的键触发事件
    for (const [key, value] of Object.entries(config)) {
      const oldValue = (oldConfig as any)[key];
      if (oldValue !== value) {
        this.emitChange({
          scope,
          key,
          oldValue,
          newValue: value,
          timestamp: new Date(),
        });
      }
    }
  }

  /**
   * 重置配置到默认值
   */
  async reset(scope: ConfigScope = ConfigScope.GLOBAL): Promise<void> {
    const oldConfig = this.configs.get(scope) || {};
    this.configs.set(scope, {});

    await this.save(scope);

    // 触发重置事件
    for (const key of Object.keys(oldConfig)) {
      this.emitChange({
        scope,
        key,
        oldValue: (oldConfig as any)[key],
        newValue: undefined,
        timestamp: new Date(),
      });
    }
  }

  /**
   * 加载指定作用域的配置文件
   */
  async load(scope: ConfigScope): Promise<void> {
    const configPath = this.configPaths[scope];

    try {
      if (fs.existsSync(configPath)) {
        const content = fs.readFileSync(configPath, 'utf-8');
        const config = JSON.parse(content) as UnifiedConfig;
        this.configs.set(scope, config);
      } else {
        this.configs.set(scope, {});
      }
    } catch (error) {
      console.warn(`Failed to load config from ${configPath}:`, error);
      this.configs.set(scope, {});
    }
  }

  /**
   * 保存指定作用域的配置文件
   */
  async save(scope: ConfigScope): Promise<void> {
    const configPath = this.configPaths[scope];
    const config = this.configs.get(scope) || {};

    try {
      // 确保目录存在
      const dir = path.dirname(configPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      // 保存配置文件
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2), 'utf-8');
    } catch (error) {
      console.error(`Failed to save config to ${configPath}:`, error);
      throw error;
    }
  }

  /**
   * 重新加载所有配置
   */
  async reload(): Promise<void> {
    await this.loadAllConfigs();
  }

  /**
   * 验证配置
   */
  validate(config?: Partial<UnifiedConfig>): ConfigValidationResult {
    const targetConfig = config || this.getAll();
    const result: ConfigValidationResult = {
      valid: true,
      errors: [],
      warnings: [],
    };

    // 验证遥测配置
    if (targetConfig.telemetry) {
      const telemetry = targetConfig.telemetry;
      if (telemetry.enabled && !telemetry.target) {
        result.errors.push({
          key: 'telemetry.target',
          message: 'Telemetry target is required when telemetry is enabled',
          value: telemetry.target,
        });
      }

      if (telemetry.target === 'gcp' && !telemetry.otlpEndpoint) {
        result.warnings.push({
          key: 'telemetry.otlpEndpoint',
          message: 'OTLP endpoint should be specified for GCP telemetry target',
          value: telemetry.otlpEndpoint,
        });
      }
    }

    // 验证记忆配置
    if (
      targetConfig.memory?.maxMemorySize &&
      targetConfig.memory.maxMemorySize < 0
    ) {
      result.errors.push({
        key: 'memory.maxMemorySize',
        message: 'Memory size must be non-negative',
        value: targetConfig.memory.maxMemorySize,
      });
    }

    // 验证日志配置
    if (
      targetConfig.logging?.level &&
      !['debug', 'info', 'warn', 'error'].includes(targetConfig.logging.level)
    ) {
      result.errors.push({
        key: 'logging.level',
        message: 'Invalid log level. Must be one of: debug, info, warn, error',
        value: targetConfig.logging.level,
      });
    }

    result.valid = result.errors.length === 0;
    return result;
  }

  /**
   * 获取配置元数据
   */
  getMetadata(key?: string): ConfigMetadata | ConfigMetadata[] {
    const metadata: ConfigMetadata[] = [
      {
        key: 'telemetry.enabled',
        category: ConfigCategory.TELEMETRY,
        type: 'boolean',
        defaultValue: false,
        description: 'Enable or disable telemetry collection',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'telemetry.target',
        category: ConfigCategory.TELEMETRY,
        type: 'string',
        defaultValue: 'local',
        description: 'Telemetry target: local or gcp',
        validation: (value) =>
          ['local', 'gcp'].includes(value) || 'Must be "local" or "gcp"',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'telemetry.logPrompts',
        category: ConfigCategory.TELEMETRY,
        type: 'boolean',
        defaultValue: false,
        description: 'Whether to log user prompts in telemetry data',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'telemetry.centralizedLogging',
        category: ConfigCategory.TELEMETRY,
        type: 'boolean',
        defaultValue: true,
        description:
          'Enable centralized telemetry logging to ~/.sii/telemetry/logs/',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'telemetry.logDirectory',
        category: ConfigCategory.TELEMETRY,
        type: 'string',
        defaultValue: 'telemetry/logs',
        description: 'Directory for telemetry log files (relative to ~/.sii/)',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'telemetry.logFilePrefix',
        category: ConfigCategory.TELEMETRY,
        type: 'string',
        defaultValue: 'sii-telemetry',
        description: 'Prefix for telemetry log file names',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'telemetry.sessionContinuation',
        category: ConfigCategory.TELEMETRY,
        type: 'boolean',
        defaultValue: true,
        description: 'Allow continuing previous telemetry sessions',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'telemetry.timestampFormat',
        category: ConfigCategory.TELEMETRY,
        type: 'string',
        defaultValue: 'YYYY-MM-DD-HH-mm-ss-SSS',
        description: 'Timestamp format for telemetry log file names',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'memory.autoLoadMemory',
        category: ConfigCategory.MEMORY,
        type: 'boolean',
        defaultValue: true,
        description: 'Automatically load memory files on startup',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'ui.theme',
        category: ConfigCategory.UI,
        type: 'string',
        defaultValue: 'default',
        description: 'UI theme name',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
      {
        key: 'logging.level',
        category: ConfigCategory.LOGGING,
        type: 'string',
        defaultValue: 'info',
        description: 'Logging level',
        validation: (value) =>
          ['debug', 'info', 'warn', 'error'].includes(value) ||
          'Invalid log level',
        scope: [ConfigScope.GLOBAL, ConfigScope.PROJECT],
      },
    ];

    if (key) {
      let found = metadata.find((m) => m.key === key);

      if (!found) {
        // 检查是否是数值字段
        const numericHelp = getNumericFieldHelp(key);
        if (numericHelp) {
          const fieldConfig = getNumericFieldConfig(key);
          found = {
            key,
            type: 'number',
            category: ConfigCategory.GENERAL,
            description: numericHelp,
            defaultValue: fieldConfig?.defaultValue,
            scope: [
              ConfigScope.GLOBAL,
              ConfigScope.PROJECT,
              ConfigScope.SESSION,
            ],
          };
        } else {
          found = {
            key,
            category: ConfigCategory.GENERAL,
            type: 'string',
            description: 'Unknown configuration key',
          };
        }
      }

      return found;
    }

    return metadata;
  }

  /**
   * 获取默认配置
   */
  getDefaults(): UnifiedConfig {
    return { ...DEFAULT_CONFIG };
  }

  /**
   * 获取配置文件路径
   */
  getConfigPaths(): Record<ConfigScope, string> {
    return { ...this.configPaths };
  }

  /**
   * 获取配置文件信息
   */
  getConfigInfo(): ConfigFileInfo[] {
    return Object.entries(this.configPaths).map(([scope, configPath]) => {
      const exists = fs.existsSync(configPath);
      let stats: fs.Stats | undefined;
      let readable = false;
      let writable = false;

      if (exists) {
        try {
          stats = fs.statSync(configPath);
          fs.accessSync(configPath, fs.constants.R_OK);
          readable = true;
        } catch (error) {
          readable = false;
        }

        try {
          fs.accessSync(configPath, fs.constants.W_OK);
          writable = true;
        } catch (error) {
          writable = false;
        }
      } else {
        // 文件不存在时，检查目录是否可写
        try {
          const dir = path.dirname(configPath);
          fs.accessSync(dir, fs.constants.W_OK);
          writable = true;
        } catch (error) {
          writable = false;
        }
      }

      return {
        path: configPath,
        exists,
        readable,
        writable,
        size: stats?.size,
        lastModified: stats?.mtime,
        scope: scope as ConfigScope,
      };
    });
  }

  /**
   * 添加变更监听器
   */
  onChange(callback: (event: ConfigChangeEvent) => void): void {
    this.changeListeners.push(callback);
  }

  /**
   * 移除变更监听器
   */
  offChange(callback: (event: ConfigChangeEvent) => void): void {
    const index = this.changeListeners.indexOf(callback);
    if (index > -1) {
      this.changeListeners.splice(index, 1);
    }
  }

  // === 私有辅助方法 ===

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => current?.[key], obj);
  }

  private setNestedValue(obj: any, path: string, value: any): void {
    const keys = path.split('.');
    const lastKey = keys.pop()!;
    const target = keys.reduce((current, key) => {
      if (!(key in current)) {
        current[key] = {};
      }
      return current[key];
    }, obj);
    target[lastKey] = value;
  }

  private deleteNestedValue(obj: any, path: string): void {
    const keys = path.split('.');
    const lastKey = keys.pop()!;
    const target = keys.reduce((current, key) => current?.[key], obj);
    if (target) {
      delete target[lastKey];
    }
  }

  private deepMerge(target: any, source: any): void {
    for (const key in source) {
      if (
        source[key] &&
        typeof source[key] === 'object' &&
        !Array.isArray(source[key])
      ) {
        if (!target[key]) target[key] = {};
        this.deepMerge(target[key], source[key]);
      } else {
        target[key] = source[key];
      }
    }
  }

  private emitChange(event: ConfigChangeEvent): void {
    for (const listener of this.changeListeners) {
      try {
        listener(event);
      } catch (error) {
        console.error('Error in config change listener:', error);
      }
    }
  }

  /**
   * 处理环境变量
   */
  processEnvironmentVariables(): EnvironmentProcessingResult {
    return EnvironmentHandler.processEnvironmentVariables();
  }

  /**
   * 检查环境变量冲突
   */
  checkEnvironmentConflicts(): string[] {
    const envResult = this.processEnvironmentVariables();
    const fileConfig = this.getAll();
    return EnvironmentHandler.checkEnvironmentConflicts(envResult, fileConfig);
  }

  /**
   * 生成环境变量迁移建议
   */
  generateEnvironmentMigrationSuggestions(): string[] {
    const envResult = this.processEnvironmentVariables();
    return EnvironmentHandler.generateMigrationSuggestions(envResult);
  }

  /**
   * 获取环境变量优先级说明
   */
  getEnvironmentPriorityExplanation(): string {
    return EnvironmentHandler.getEnvironmentPriorityExplanation();
  }
}
