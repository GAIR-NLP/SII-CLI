/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 配置状态检查器 - 统一的配置状态检查和引导机制
 * 负责检测配置状态、提供首次使用引导、验证配置完整性
 */

import * as fs from 'fs';
import { ConfigManager } from './configManager.js';
import { ConfigScope, UnifiedConfig } from './configSchema.js';
import { EnvironmentHandler } from './environmentHandler.js';

/**
 * 配置状态类型
 */
export enum ConfigStatus {
  /** 首次使用，无任何配置 */
  FIRST_TIME = 'first_time',
  /** 配置不完整，需要补充 */
  INCOMPLETE = 'incomplete',
  /** 配置完整但可能有问题 */
  NEEDS_ATTENTION = 'needs_attention',
  /** 配置正常 */
  HEALTHY = 'healthy',
  /** 配置有冲突 */
  CONFLICTED = 'conflicted',
}

/**
 * 配置问题类型
 */
export enum ConfigIssueType {
  MISSING_API_KEY = 'missing_api_key',
  ENV_CONFIG_CONFLICT = 'env_config_conflict',
  INVALID_CONFIG_VALUE = 'invalid_config_value',
  DEPRECATED_CONFIG = 'deprecated_config',
  PERMISSION_ISSUE = 'permission_issue',
}

/**
 * 配置问题详情
 */
export interface ConfigIssue {
  type: ConfigIssueType;
  severity: 'error' | 'warning' | 'info';
  message: string;
  suggestion?: string;
  autoFixable?: boolean;
}

/**
 * 配置状态检查结果
 */
export interface ConfigStatusResult {
  status: ConfigStatus;
  isFirstTime: boolean;
  hasGlobalConfig: boolean;
  hasProjectConfig: boolean;
  hasEnvironmentVars: boolean;
  issues: ConfigIssue[];
  recommendations: string[];
}

/**
 * 配置状态检查器
 */
export class ConfigStatusChecker {
  private configManager: ConfigManager;

  constructor(configManager: ConfigManager) {
    this.configManager = configManager;
  }

  /**
   * 执行完整的配置状态检查
   */
  async checkConfigStatus(): Promise<ConfigStatusResult> {
    const result: ConfigStatusResult = {
      status: ConfigStatus.FIRST_TIME,
      isFirstTime: false,
      hasGlobalConfig: false,
      hasProjectConfig: false,
      hasEnvironmentVars: false,
      issues: [],
      recommendations: [],
    };

    // 检查配置文件存在性
    await this.checkConfigFiles(result);

    // 检查环境变量
    this.checkEnvironmentVariables(result);

    // 检查是否为首次使用
    this.determineFirstTimeStatus(result);

    // 验证配置内容
    await this.validateConfigContent(result);

    // 检查配置冲突
    this.checkConfigConflicts(result);

    // 确定最终状态
    this.determineOverallStatus(result);

    // 生成建议
    this.generateRecommendations(result);

    return result;
  }

  /**
   * 检查配置文件存在性
   */
  private async checkConfigFiles(result: ConfigStatusResult): Promise<void> {
    const configPaths = this.configManager.getConfigPaths();

    // 检查全局配置
    result.hasGlobalConfig = fs.existsSync(configPaths[ConfigScope.GLOBAL]);

    // 检查项目配置
    result.hasProjectConfig = fs.existsSync(configPaths[ConfigScope.PROJECT]);
  }

  /**
   * 检查环境变量
   */
  private checkEnvironmentVariables(result: ConfigStatusResult): void {
    const envResult = EnvironmentHandler.processEnvironmentVariables();
    result.hasEnvironmentVars = envResult.detectedVars.length > 0;

    // 添加环境变量相关的问题
    if (envResult.conflictingVars.length > 0) {
      result.issues.push({
        type: ConfigIssueType.ENV_CONFIG_CONFLICT,
        severity: 'warning',
        message: `检测到环境变量与配置文件可能存在冲突: ${envResult.conflictingVars.join(', ')}`,
        suggestion: '建议使用配置文件管理设置，或清除冲突的环境变量',
      });
    }

    // if (envResult.deprecatedVars.length > 0) {
    //   result.issues.push({
    //     type: ConfigIssueType.DEPRECATED_CONFIG,
    //     severity: 'info',
    //     message: `检测到已弃用的环境变量: ${envResult.deprecatedVars.join(', ')}`,
    //     suggestion: '建议迁移到新的配置系统',
    //   });
    // }

    // 添加环境变量警告
    for (const warning of envResult.warnings) {
      result.issues.push({
        type: ConfigIssueType.DEPRECATED_CONFIG,
        severity: 'warning',
        message: warning,
        suggestion: '请查看环境变量迁移建议',
      });
    }
  }

  /**
   * 确定是否为首次使用
   */
  private determineFirstTimeStatus(result: ConfigStatusResult): void {
    // 如果没有任何配置文件且没有环境变量，则为首次使用
    result.isFirstTime =
      !result.hasGlobalConfig &&
      !result.hasProjectConfig &&
      !result.hasEnvironmentVars;
  }

  /**
   * 验证配置内容
   */
  private async validateConfigContent(
    result: ConfigStatusResult,
  ): Promise<void> {
    try {
      // 验证全局配置
      if (result.hasGlobalConfig) {
        await this.validateScopeConfig(ConfigScope.GLOBAL, result);
      }

      // 验证项目配置
      if (result.hasProjectConfig) {
        await this.validateScopeConfig(ConfigScope.PROJECT, result);
      }
    } catch (error) {
      result.issues.push({
        type: ConfigIssueType.INVALID_CONFIG_VALUE,
        severity: 'error',
        message: `配置文件验证失败: ${error instanceof Error ? error.message : String(error)}`,
        suggestion: '请检查配置文件格式是否正确',
      });
    }
  }

  /**
   * 验证特定作用域的配置
   */
  private async validateScopeConfig(
    scope: ConfigScope,
    result: ConfigStatusResult,
  ): Promise<void> {
    const config = this.configManager.getAll(scope);

    // 检查 API 密钥
    if (!this.hasValidApiKey(config)) {
      result.issues.push({
        type: ConfigIssueType.MISSING_API_KEY,
        severity: 'warning',
        message: '未检测到有效的 API 密钥配置',
        suggestion: '请配置至少一个 AI 服务的 API 密钥',
        autoFixable: false,
      });
    }

    // 检查模型配置
    if (!config.api?.openaiModel || config.api.openaiModel.trim() === '') {
      result.issues.push({
        type: ConfigIssueType.MISSING_API_KEY,
        severity: 'warning',
        message: '未配置 OpenAI 模型',
        suggestion: '请使用 /config set api.openaiModel "gpt-4" 设置模型',
        autoFixable: false,
      });
    }

    // 检查配置完整性
    const validationResult = this.configManager.validate(config);
    if (!validationResult.valid) {
      for (const error of validationResult.errors) {
        result.issues.push({
          type: ConfigIssueType.INVALID_CONFIG_VALUE,
          severity: 'error',
          message: error.message,
          suggestion: `请检查配置项 ${error.key}`,
        });
      }
    }

    for (const warning of validationResult.warnings) {
      result.issues.push({
        type: ConfigIssueType.INVALID_CONFIG_VALUE,
        severity: 'warning',
        message: warning.message,
        suggestion: `建议检查配置项 ${warning.key}`,
      });
    }
  }

  /**
   * 检查是否有有效的 API 密钥
   */
  private hasValidApiKey(config: UnifiedConfig): boolean {
    const api = config.api;
    if (!api) return false;

    return !!(api.openaiApiKey && api.openaiApiKey.trim() !== '');
  }

  /**
   * 检查配置冲突
   */
  private checkConfigConflicts(result: ConfigStatusResult): void {
    // 检查环境变量与配置文件的冲突
    if (
      result.hasEnvironmentVars &&
      (result.hasGlobalConfig || result.hasProjectConfig)
    ) {
      // 这里可以添加更详细的冲突检查逻辑
    }
  }

  /**
   * 确定整体状态
   */
  private determineOverallStatus(result: ConfigStatusResult): void {
    if (result.isFirstTime) {
      result.status = ConfigStatus.FIRST_TIME;
    } else if (result.issues.some((issue) => issue.severity === 'error')) {
      result.status = ConfigStatus.NEEDS_ATTENTION;
    } else if (
      result.issues.some(
        (issue) => issue.type === ConfigIssueType.ENV_CONFIG_CONFLICT,
      )
    ) {
      result.status = ConfigStatus.CONFLICTED;
    } else if (
      result.issues.some(
        (issue) => issue.type === ConfigIssueType.MISSING_API_KEY,
      )
    ) {
      result.status = ConfigStatus.INCOMPLETE;
    } else if (result.issues.length > 0) {
      result.status = ConfigStatus.NEEDS_ATTENTION;
    } else {
      result.status = ConfigStatus.HEALTHY;
    }
  }

  /**
   * 生成建议
   */
  private generateRecommendations(result: ConfigStatusResult): void {
    switch (result.status) {
      case ConfigStatus.FIRST_TIME:
        result.recommendations.push(
          '欢迎使用 SII CLI！建议运行 `/config init -g` 来初始化全局配置',
          '您也可以运行 `/config init` 来为当前项目创建专用配置',
        );
        break;

      case ConfigStatus.INCOMPLETE:
        result.recommendations.push(
          '配置不完整，需要手动配置以下关键项目：',
          '1. 设置 OpenAI API 密钥：`/config set api.openaiApiKey "your-key"`',
          '2. 选择 OpenAI 模型：`/config set api.openaiModel "gpt-4"`',
          '3. (可选) 设置 API 端点：`/config set api.openaiBaseUrl "https://api.openai.com/v1"`',
          '4. 运行 `/config status` 检查配置状态',
        );
        break;

      case ConfigStatus.CONFLICTED:
        result.recommendations.push(
          '检测到配置冲突，建议统一使用配置文件管理设置',
          '运行 `/config list` 查看当前配置状态',
        );
        break;

      case ConfigStatus.NEEDS_ATTENTION:
        result.recommendations.push(
          '配置需要注意，请查看上述问题并进行修复',
          '运行 `/config validate` 来验证配置',
        );
        break;

      case ConfigStatus.HEALTHY:
        result.recommendations.push('配置状态良好！您可以开始使用 SII CLI 了');
        break;
    }
  }
}
