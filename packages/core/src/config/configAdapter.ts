/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { TelemetryTarget } from '../telemetry/index.js';
import { AuthType, MCPServerConfig, TelemetrySettings } from './config.js';
import { ConfigManager } from './configManager.js';
import { ConfigScope, UnifiedConfig } from './configSchema.js';

// 定义Settings接口的简化版本，用于向后兼容
export interface Settings {
  theme?: string;
  selectedAuthType?: AuthType;
  sandbox?: boolean | string;
  coreTools?: string[];
  excludeTools?: string[];
  telemetry?: TelemetrySettings;
  mcpServers?: Record<string, MCPServerConfig>;
}

/**
 * 配置适配器
 * 提供新旧配置系统之间的兼容性桥梁
 */
export class ConfigAdapter {
  private configManager: ConfigManager;

  constructor(workspaceDir?: string) {
    this.configManager = new ConfigManager(workspaceDir);
  }

  /**
   * 将新的UnifiedConfig转换为旧的Settings格式
   */
  toSettings(config?: UnifiedConfig): Settings {
    const unified = config || this.configManager.getAll();

    const settings: Settings = {};

    // 基本配置映射
    if (unified.theme) settings.theme = unified.theme;
    if (unified.selectedAuthType)
      settings.selectedAuthType = unified.selectedAuthType;
    if (unified.sandbox !== undefined) settings.sandbox = unified.sandbox;
    if (unified.coreTools) settings.coreTools = unified.coreTools;
    if (unified.excludeTools) settings.excludeTools = unified.excludeTools;
    if (unified.mcpServers) settings.mcpServers = unified.mcpServers;

    // 遥测配置映射
    if (unified.telemetry) {
      settings.telemetry = {
        enabled: unified.telemetry.enabled || false,
        target: unified.telemetry.target || ('local' as TelemetryTarget),
        otlpEndpoint: unified.telemetry.otlpEndpoint || '',
        logPrompts: unified.telemetry.logPrompts || false,
      };
    }

    return settings;
  }

  /**
   * 将旧的Settings格式转换为新的UnifiedConfig
   */
  fromSettings(settings: Settings): UnifiedConfig {
    const unified: UnifiedConfig = {};

    // 基本配置映射
    if (settings.theme) unified.theme = settings.theme;
    if (settings.selectedAuthType)
      unified.selectedAuthType = settings.selectedAuthType;
    if (settings.sandbox !== undefined) unified.sandbox = settings.sandbox;
    if (settings.coreTools) unified.coreTools = settings.coreTools;
    if (settings.excludeTools) unified.excludeTools = settings.excludeTools;
    if (settings.mcpServers) unified.mcpServers = settings.mcpServers;

    // 遥测配置映射
    if (settings.telemetry) {
      unified.telemetry = {
        enabled: settings.telemetry.enabled,
        target: settings.telemetry.target,
        otlpEndpoint: settings.telemetry.otlpEndpoint,
        logPrompts: settings.telemetry.logPrompts,
      };
    }

    return unified;
  }

  /**
   * 获取配置管理器实例
   */
  getConfigManager(): ConfigManager {
    return this.configManager;
  }

  /**
   * 兼容性方法：获取设置值
   */
  get<T = any>(key: string, scope?: ConfigScope): T | undefined {
    return this.configManager.get(key, scope);
  }

  /**
   * 兼容性方法：设置配置值
   */
  async set<T = any>(
    key: string,
    value: T,
    scope?: ConfigScope,
  ): Promise<void> {
    return this.configManager.set(key, value, scope);
  }

  /**
   * 兼容性方法：获取所有设置
   */
  getAll(): Settings {
    return this.toSettings();
  }

  /**
   * 兼容性方法：设置所有配置
   */
  async setAll(settings: Settings, scope?: ConfigScope): Promise<void> {
    const unified = this.fromSettings(settings);
    return this.configManager.setAll(unified, scope);
  }

  /**
   * 迁移现有的settings.json文件到新的config.json格式
   */
  async migrateFromSettings(): Promise<void> {
    const scopes = [ConfigScope.GLOBAL, ConfigScope.PROJECT];

    for (const scope of scopes) {
      try {
        // 尝试加载旧的settings.json文件
        const settingsPath = this.getSettingsPath(scope);
        const configPath = this.configManager.getConfigPaths()[scope];

        if (this.fileExists(settingsPath) && !this.fileExists(configPath)) {
          const fs = await import('fs');
          const settingsContent = fs.readFileSync(settingsPath, 'utf-8');
          const settings = JSON.parse(settingsContent) as Settings;

          // 转换为新格式并保存
          const unified = this.fromSettings(settings);
          await this.configManager.setAll(unified, scope);

          console.log(
            `Migrated settings from ${settingsPath} to ${configPath}`,
          );
        }
      } catch (error) {
        console.warn(`Failed to migrate settings for scope ${scope}:`, error);
      }
    }
  }

  /**
   * 获取旧的settings.json文件路径
   */
  private getSettingsPath(scope: ConfigScope): string {
    import('path').then(path => {
      import('os').then(({ homedir }) => {
        switch (scope) {
          case ConfigScope.GLOBAL:
            return path.join(homedir(), '.sii', 'settings.json');
          case ConfigScope.PROJECT:
            return path.join(process.cwd(), '.sii', 'settings.json');
          default:
            throw new Error(`Unsupported scope for settings migration: ${scope}`);
        }
      });
    });
    // Temporary fallback - this method needs to be refactored to be async
    return '';
  }

  /**
   * 检查文件是否存在
   */
  private fileExists(filePath: string): boolean {
    // Temporary implementation - this method needs to be refactored to be async
    return false;
  }

  /**
   * 创建一个兼容的LoadedSettings实例
   * 这个方法提供与现有代码的向后兼容性
   */
  createLoadedSettings(): LoadedSettingsCompat {
    return new LoadedSettingsCompat(this);
  }
}

/**
 * LoadedSettings的兼容性实现
 * 提供与现有LoadedSettings类相同的接口
 */
export class LoadedSettingsCompat {
  private adapter: ConfigAdapter;

  constructor(adapter: ConfigAdapter) {
    this.adapter = adapter;
  }

  /**
   * 获取配置值
   */
  get<T = any>(key: string): T | undefined {
    return this.adapter.get(key);
  }

  /**
   * 设置配置值（默认保存到全局作用域）
   */
  async setValue(
    key: string,
    value: any,
    scope: 'global' | 'project' = 'global',
  ): Promise<void> {
    const configScope =
      scope === 'global' ? ConfigScope.GLOBAL : ConfigScope.PROJECT;
    return this.adapter.set(key, value, configScope);
  }

  /**
   * 获取所有设置
   */
  getAll(): Settings {
    return this.adapter.getAll();
  }

  /**
   * 获取遥测设置
   */
  getTelemetrySettings(): TelemetrySettings {
    const telemetry = this.adapter.get('telemetry');
    return (
      telemetry || {
        enabled: false,
        target: 'local',
        otlpEndpoint: '',
        logPrompts: false,
        centralizedLogging: false, // 默认禁用，用户可通过配置启用
        logDirectory: 'telemetry/logs',
        logFilePrefix: 'sii-telemetry',
        sessionContinuation: true, // 与 DEFAULT_CONFIG 保持一致
        timestampFormat: 'YYYY-MM-DD-HH-mm-ss', // 与 DEFAULT_CONFIG 保持一致
      }
    );
  }

  /**
   * 获取MCP服务器配置
   */
  getMCPServers(): Record<string, MCPServerConfig> {
    return this.adapter.get('mcpServers') || {};
  }

  /**
   * 获取主题
   */
  getTheme(): string | undefined {
    return this.adapter.get('theme');
  }

  /**
   * 获取沙盒设置
   */
  getSandbox(): boolean | string | undefined {
    return this.adapter.get('sandbox');
  }

  /**
   * 获取核心工具列表
   */
  getCoreTools(): string[] | undefined {
    return this.adapter.get('coreTools');
  }

  /**
   * 获取排除工具列表
   */
  getExcludeTools(): string[] | undefined {
    return this.adapter.get('excludeTools');
  }
}

/**
 * 创建全局配置适配器实例
 */
let globalConfigAdapter: ConfigAdapter | undefined;

/**
 * 获取全局配置适配器实例
 */
export function getGlobalConfigAdapter(workspaceDir?: string): ConfigAdapter {
  if (!globalConfigAdapter) {
    globalConfigAdapter = new ConfigAdapter(workspaceDir);
  }
  return globalConfigAdapter;
}

/**
 * 重置全局配置适配器实例
 */
export function resetGlobalConfigAdapter(): void {
  globalConfigAdapter = undefined;
}
