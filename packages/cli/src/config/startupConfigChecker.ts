/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 启动时配置检查器 - 在应用启动时检查配置状态并提供引导
 */

import {
    ConfigStatus,
    ConfigStatusChecker,
    ConfigStatusResult,
    FirstTimeSetupGuide,
    getGlobalConfigAdapter,
    SetupResult,
} from '@gair/sii-cli-core';

/**
 * 启动配置检查选项
 */
export interface StartupConfigCheckOptions {
  /** 是否自动运行首次设置 */
  autoRunFirstTimeSetup?: boolean;
  /** 是否显示详细的状态信息 */
  showDetailedStatus?: boolean;
  /** 是否在控制台输出信息 */
  enableConsoleOutput?: boolean;
  /** 工作目录 */
  workspaceDir?: string;
}

/**
 * 启动配置检查结果
 */
export interface StartupConfigCheckResult {
  /** 配置状态 */
  status: ConfigStatusResult;
  /** 是否运行了首次设置 */
  ranFirstTimeSetup: boolean;
  /** 首次设置结果（如果运行了） */
  setupResult?: SetupResult;
  /** 生成的消息 */
  messages: string[];
  /** 是否需要用户注意 */
  needsUserAttention: boolean;
}

/**
 * 启动时配置检查器
 */
export class StartupConfigChecker {
  private workspaceDir: string;
  private options: StartupConfigCheckOptions;

  constructor(
    workspaceDir: string = process.cwd(),
    options: StartupConfigCheckOptions = {},
  ) {
    this.workspaceDir = workspaceDir;
    this.options = {
      autoRunFirstTimeSetup: true,
      showDetailedStatus: false,
      enableConsoleOutput: true,
      ...options,
    };
  }

  /**
   * 执行启动时配置检查
   */
  async checkAndSetup(): Promise<StartupConfigCheckResult> {
    const result: StartupConfigCheckResult = {
      status: {} as ConfigStatusResult,
      ranFirstTimeSetup: false,
      messages: [],
      needsUserAttention: false,
    };

    try {
      // 获取配置适配器
      const adapter = getGlobalConfigAdapter(this.workspaceDir);
      const configManager = adapter.getConfigManager();

      // 创建检查器和设置向导
      const statusChecker = new ConfigStatusChecker(configManager);
      const setupGuide = new FirstTimeSetupGuide(configManager);

      // 检查配置状态
      result.status = await statusChecker.checkConfigStatus();

      // 根据状态决定操作
      await this.handleConfigStatus(result, setupGuide);

      // 输出信息到控制台
      if (this.options.enableConsoleOutput) {
        this.outputToConsole(result);
      }
    } catch (error) {
      result.messages.push(
        `配置检查失败: ${error instanceof Error ? error.message : String(error)}`,
      );
      result.needsUserAttention = true;
    }

    return result;
  }

  /**
   * 处理配置状态
   */
  private async handleConfigStatus(
    result: StartupConfigCheckResult,
    setupGuide: FirstTimeSetupGuide,
  ): Promise<void> {
    const status = result.status;

    switch (status.status) {
      case ConfigStatus.FIRST_TIME:
        await this.handleFirstTime(result, setupGuide);
        break;

      case ConfigStatus.INCOMPLETE:
        this.handleIncomplete(result);
        break;

      case ConfigStatus.CONFLICTED:
        this.handleConflicted(result);
        break;

      case ConfigStatus.NEEDS_ATTENTION:
        this.handleNeedsAttention(result);
        break;

      case ConfigStatus.HEALTHY:
        this.handleHealthy(result);
        break;
    }
  }

  /**
   * 处理首次使用情况
   */
  private async handleFirstTime(
    result: StartupConfigCheckResult,
    setupGuide: FirstTimeSetupGuide,
  ): Promise<void> {
    result.messages.push('🎉 欢迎使用 SII CLI！');

    if (this.options.autoRunFirstTimeSetup) {
      try {
        // 尝试自动设置
        const setupOptions = {
          skipInteractive: true,
          useGlobalConfig: true,
        };

        result.setupResult = await setupGuide.runFirstTimeSetup(setupOptions);
        result.ranFirstTimeSetup = true;

        if (result.setupResult.success) {
          result.messages.push('[OK] 自动配置完成！');
          result.messages.push(
            `配置文件已创建: ${result.setupResult.configPath}`,
          );

          // 检查是否需要用户手动配置 API 密钥
          if (!this.hasEnvironmentApiKeys()) {
            result.messages.push('⚠️ 请配置 API 密钥以开始使用');
            result.messages.push(
              '💡 运行 `/config set api.qwenApiKey "your-key"` 来设置 API 密钥',
            );
            result.needsUserAttention = true;
          }
        } else {
          result.messages.push(`❌ 自动配置失败: ${result.setupResult.error}`);
          result.messages.push('💡 请手动运行 `/config init -g` 来初始化配置');
          result.needsUserAttention = true;
        }
      } catch (error) {
        result.messages.push(
          `❌ 自动配置出错: ${error instanceof Error ? error.message : String(error)}`,
        );
        result.messages.push('💡 请手动运行 `/config init -g` 来初始化配置');
        result.needsUserAttention = true;
      }
    } else {
      result.messages.push('💡 请运行 `/config init -g` 来初始化全局配置');
      result.needsUserAttention = true;
    }
  }

  /**
   * 处理配置不完整情况
   */
  private handleIncomplete(result: StartupConfigCheckResult): void {
    result.messages.push('⚠️ 配置不完整');
    result.messages.push(
      '💡 建议运行 `/config init -g --merge` 来补充缺失的配置',
    );
    result.needsUserAttention = true;
  }

  /**
   * 处理配置冲突情况
   */
  private handleConflicted(result: StartupConfigCheckResult): void {
    result.messages.push('⚡ 检测到配置冲突');
    result.messages.push('💡 建议运行 `/config status` 查看详细信息');
    result.needsUserAttention = true;
  }

  /**
   * 处理需要注意的情况
   */
  private handleNeedsAttention(result: StartupConfigCheckResult): void {
    result.messages.push('🔧 配置需要注意');

    // 添加具体的问题信息
    const errors = result.status.issues.filter(
      (issue) => issue.severity === 'error',
    );
    const warnings = result.status.issues.filter(
      (issue) => issue.severity === 'warning',
    );

    if (errors.length > 0) {
      result.messages.push(`❌ 发现 ${errors.length} 个错误`);
      result.needsUserAttention = true;
    }

    if (warnings.length > 0) {
      result.messages.push(`⚠️ 发现 ${warnings.length} 个警告`);
    }

    result.messages.push('💡 运行 `/config status` 查看详细信息');
  }

  /**
   * 处理健康状态
   */
  private handleHealthy(result: StartupConfigCheckResult): void {
    if (this.options.showDetailedStatus) {
      result.messages.push('[OK] 配置状态良好');
    }
    // 健康状态下通常不需要输出信息
  }

  /**
   * 检查是否有环境变量 API 密钥
   */
  private hasEnvironmentApiKeys(): boolean {
    return !!(
      process.env.SII_OPENAI_API_KEY ||
      process.env.ANTHROPIC_API_KEY ||
      process.env.GEMINI_API_KEY ||
      process.env.QWEN_API_KEY
    );
  }

  /**
   * 输出信息到控制台
   */
  private outputToConsole(result: StartupConfigCheckResult): void {
    if (result.messages.length === 0) {
      return;
    }

    // 只在需要用户注意或显示详细状态时输出
    if (result.needsUserAttention || this.options.showDetailedStatus) {
      console.log('\n' + '='.repeat(50));
      console.log('📋 SII CLI 配置状态');
      console.log('='.repeat(50));

      for (const message of result.messages) {
        console.log(message);
      }

      console.log('='.repeat(50) + '\n');
    }
  }

  /**
   * 生成状态报告（用于 UI 显示）
   */
  generateStatusReport(result: StartupConfigCheckResult): string {
    const setupGuide = new FirstTimeSetupGuide(
      getGlobalConfigAdapter(this.workspaceDir).getConfigManager(),
    );

    let report = setupGuide.generateStatusReport(result.status);

    if (result.ranFirstTimeSetup && result.setupResult) {
      report +=
        '\n\n' + setupGuide.generateSetupCompletionMessage(result.setupResult);
    }

    return report;
  }

  /**
   * 检查是否需要显示配置引导
   */
  shouldShowConfigGuidance(result: StartupConfigCheckResult): boolean {
    return (
      result.needsUserAttention ||
      result.status.status === ConfigStatus.FIRST_TIME ||
      result.status.status === ConfigStatus.INCOMPLETE
    );
  }
}
