/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 首次使用设置向导 - 为新用户提供友好的配置引导
 */

import { ConfigInitializer } from './configInitializer.js';
import { ConfigManager } from './configManager.js';
import { ConfigScope, UnifiedConfig } from './configSchema.js';
import {
    ConfigStatus,
    ConfigStatusChecker,
    ConfigStatusResult,
} from './configStatusChecker.js';

/**
 * 设置步骤类型
 */
export enum SetupStep {
  WELCOME = 'welcome',
  API_KEY_SETUP = 'api_key_setup',
  MODEL_SELECTION = 'model_selection',
  MEMORY_SETUP = 'memory_setup',
  COMPLETION = 'completion',
}

/**
 * 设置选项
 */
export interface SetupOptions {
  /** 是否跳过交互式设置 */
  skipInteractive?: boolean;
  /** 预设的 API 密钥 */
  presetApiKeys?: {
    openai?: string;
    anthropic?: string;
    gemini?: string;
    qwen?: string;
  };
  /** 预设的模型 */
  presetModel?: string;
  /** 是否使用全局配置 */
  useGlobalConfig?: boolean;
}

/**
 * 设置结果
 */
export interface SetupResult {
  success: boolean;
  configPath: string;
  configScope: ConfigScope;
  skippedSteps: SetupStep[];
  error?: string;
}

/**
 * 首次使用设置向导
 */
export class FirstTimeSetupGuide {
  private configManager: ConfigManager;
  private statusChecker: ConfigStatusChecker;
  private initializer: ConfigInitializer;

  constructor(configManager: ConfigManager) {
    this.configManager = configManager;
    this.statusChecker = new ConfigStatusChecker(configManager);
    this.initializer = new ConfigInitializer(configManager);
  }

  /**
   * 检查是否需要首次设置
   */
  async needsFirstTimeSetup(): Promise<boolean> {
    const status = await this.statusChecker.checkConfigStatus();
    return status.status === ConfigStatus.FIRST_TIME;
  }

  /**
   * 获取配置状态和建议
   */
  async getConfigStatusAndRecommendations(): Promise<ConfigStatusResult> {
    return await this.statusChecker.checkConfigStatus();
  }

  /**
   * 执行首次设置
   */
  async runFirstTimeSetup(options: SetupOptions = {}): Promise<SetupResult> {
    const scope = options.useGlobalConfig
      ? ConfigScope.GLOBAL
      : ConfigScope.PROJECT;
    const skippedSteps: SetupStep[] = [];

    try {
      // 检查当前状态
      const status = await this.statusChecker.checkConfigStatus();

      if (
        status.status !== ConfigStatus.FIRST_TIME &&
        !options.skipInteractive
      ) {
        return {
          success: false,
          configPath: '',
          configScope: scope,
          skippedSteps,
          error: '不是首次使用，无需运行首次设置向导',
        };
      }

      // 构建配置
      const config = await this.buildInitialConfig(options, skippedSteps);

      // 初始化配置
      const initResult = await this.initializer.initializeConfig(scope, {
        customConfig: config,
        createDir: true,
        overwrite: false,
      });

      if (!initResult.success) {
        return {
          success: false,
          configPath: initResult.configPath,
          configScope: scope,
          skippedSteps,
          error: initResult.error,
        };
      }

      return {
        success: true,
        configPath: initResult.configPath,
        configScope: scope,
        skippedSteps,
      };
    } catch (error) {
      return {
        success: false,
        configPath: '',
        configScope: scope,
        skippedSteps,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 构建初始配置
   */
  private async buildInitialConfig(
    options: SetupOptions,
    skippedSteps: SetupStep[],
  ): Promise<Partial<UnifiedConfig>> {
    const config: Partial<UnifiedConfig> = {};

    // API 密钥设置 - 仅支持 OpenAI
    if (options.presetApiKeys?.openai) {
      config.api = {
        openaiApiKey: options.presetApiKeys.openai,
        openaiBaseUrl: '',
        openaiModel: '',
      };
    }
    // 不再从环境变量自动获取，要求用户手动配置

    // 模型选择 - 只有在明确指定时才设置到 API 配置中
    if (options.presetModel) {
      if (!config.api) config.api = {};
      config.api.openaiModel = options.presetModel;
    }
    // 不再自动选择默认模型，要求用户主动配置

    return config;
  }

  /**
   * 生成设置完成消息
   */
  generateSetupCompletionMessage(result: SetupResult): string {
    if (!result.success) {
      return `❌ 设置失败: ${result.error}`;
    }

    let message = `[OK] 首次设置完成！\n\n`;
    message += `配置文件已创建: \`${result.configPath}\`\n`;
    message += `🔧 配置作用域: ${result.configScope === ConfigScope.GLOBAL ? '全局' : '项目'}\n\n`;

    if (result.skippedSteps.length > 0) {
      message += `⏭️ 已跳过的步骤:\n`;
      for (const step of result.skippedSteps) {
        message += `- ${this.getStepDisplayName(step)}\n`;
      }
      message += '\n';
    }

    message += `⚠️ 重要：配置文件已创建，但您还需要手动配置以下关键项目：\n\n`;
    message += `🔑 **必需配置**:\n`;
    message += `1. 设置 OpenAI API 密钥：\n`;
    message += `   - \`/config set api.openaiApiKey "your-openai-key"\`\n\n`;
    message += `2. 选择 OpenAI 模型：\n`;
    message += `   - \`/config set api.openaiModel "gpt-4"\`\n`;
    message += `   - \`/config set api.openaiModel "gpt-3.5-turbo"\`\n`;
    message += `   - \`/config set api.openaiModel "gpt-4o"\`\n\n`;
    message += `3. (可选) 设置自定义 API 端点：\n`;
    message += `   - \`/config set api.openaiBaseUrl "https://api.openai.com/v1"\`\n\n`;
    message += `💡 **其他有用命令**:\n`;
    message += `- \`/config status\` - 检查配置状态\n`;
    message += `- \`/config list\` - 查看当前配置\n`;
    message += `- \`/help\` - 查看帮助信息`;

    return message;
  }

  /**
   * 生成配置状态报告
   */
  generateStatusReport(status: ConfigStatusResult): string {
    let report = `## 📊 配置状态报告\n\n`;

    // 状态概览
    report += `**当前状态**: ${this.getStatusDisplayName(status.status)}\n`;
    report += `**首次使用**: ${status.isFirstTime ? '是' : '否'}\n`;
    report += `**全局配置**: ${status.hasGlobalConfig ? '[OK] 存在' : '❌ 不存在'}\n`;
    report += `**项目配置**: ${status.hasProjectConfig ? '[OK] 存在' : '❌ 不存在'}\n`;
    report += `**环境变量**: ${status.hasEnvironmentVars ? '[OK] 检测到' : '❌ 未检测到'}\n\n`;

    // 问题列表
    if (status.issues.length > 0) {
      report += `### ⚠️ 发现的问题\n\n`;
      for (const issue of status.issues) {
        const icon =
          issue.severity === 'error'
            ? '❌'
            : issue.severity === 'warning'
              ? '⚠️'
              : 'ℹ️';
        report += `${icon} **${issue.message}**\n`;
        if (issue.suggestion) {
          report += `   💡 建议: ${issue.suggestion}\n`;
        }
        report += '\n';
      }
    }

    // 建议
    if (status.recommendations.length > 0) {
      report += `### 💡 建议操作\n\n`;
      for (const recommendation of status.recommendations) {
        report += `- ${recommendation}\n`;
      }
    }

    return report;
  }

  /**
   * 获取状态显示名称
   */
  private getStatusDisplayName(status: ConfigStatus): string {
    switch (status) {
      case ConfigStatus.FIRST_TIME:
        return '🆕 首次使用';
      case ConfigStatus.INCOMPLETE:
        return '⚠️ 配置不完整';
      case ConfigStatus.NEEDS_ATTENTION:
        return '🔧 需要注意';
      case ConfigStatus.HEALTHY:
        return '[OK] 健康';
      case ConfigStatus.CONFLICTED:
        return '⚡ 有冲突';
      default:
        return '❓ 未知';
    }
  }

  /**
   * 获取步骤显示名称
   */
  private getStepDisplayName(step: SetupStep): string {
    switch (step) {
      case SetupStep.WELCOME:
        return '欢迎页面';
      case SetupStep.API_KEY_SETUP:
        return 'API 密钥设置';
      case SetupStep.MODEL_SELECTION:
        return '模型选择';
      case SetupStep.MEMORY_SETUP:
        return '记忆设置';
      case SetupStep.COMPLETION:
        return '完成页面';
      default:
        return '未知步骤';
    }
  }
}
