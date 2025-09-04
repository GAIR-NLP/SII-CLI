/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * SII 环境变量管理器 - 严格使用 SII_ 前缀的环境变量系统
 * 只读取和管理 SII_ 前缀的环境变量，提供传统环境变量的迁移提示
 */

/**
 * SII 环境变量配置映射
 */
export interface SIIEnvironmentConfig {
  /** OpenAI API 密钥 */
  apiKey?: string;
  /** OpenAI API 端点 */
  baseUrl?: string;
  /** OpenAI 模型名称 */
  model?: string;
  /** Azure OpenAI API 版本 */
  azureApiVersion?: string;
  /** 是否使用 Azure OpenAI 模式 */
  azureMode?: boolean;
}

/**
 * 传统环境变量检测结果
 */
export interface LegacyEnvironmentDetection {
  /** 是否检测到传统环境变量 */
  hasLegacyVars: boolean;
  /** 检测到的传统环境变量 */
  detectedVars: Record<string, string>;
  /** 是否配置完整（有 API 密钥） */
  isComplete: boolean;
  /** 建议的迁移映射 */
  migrationMapping: Record<string, string>;
}

/**
 * 环境变量状态
 */
export interface EnvironmentStatus {
  /** SII 环境变量配置 */
  siiConfig: SIIEnvironmentConfig;
  /** 是否有有效的 API 密钥 */
  hasValidApiKey: boolean;
  /** 是否有模型配置 */
  hasModel: boolean;
  /** 配置完整性 */
  isComplete: boolean;
  /** 传统环境变量检测结果 */
  legacyDetection: LegacyEnvironmentDetection;
}

/**
 * 自动迁移结果
 */
export interface AutoMigrationResult {
  /** 迁移是否成功 */
  success: boolean;
  /** 迁移的变量数量 */
  migratedCount: number;
  /** 迁移的变量列表 */
  migratedVars: string[];
  /** 错误信息（如果失败） */
  error?: string;
  /** 持久化指导信息 */
  persistenceGuide: string;
}

/**
 * SII 环境变量管理器
 */
export class SIIEnvironmentManager {
  /** SII 环境变量前缀 */
  private static readonly SII_PREFIX = 'SII_';

  /** SII 环境变量映射 */
  private static readonly SII_ENV_MAPPING = {
    apiKey: 'SII_OPENAI_API_KEY',
    baseUrl: 'SII_OPENAI_BASE_URL',
    model: 'SII_OPENAI_MODEL',
    siiModel: 'SII_MODEL', // SII 专用模型环境变量
    azureApiVersion: 'SII_AZURE_API_VERSION',
    azureMode: 'SII_AZURE_MODE',
  } as const;

  /** 传统环境变量映射 */
  private static readonly LEGACY_ENV_MAPPING = {
    OPENAI_API_KEY: 'SII_OPENAI_API_KEY',
    OPENAI_BASE_URL: 'SII_OPENAI_BASE_URL',
    OPENAI_MODEL: 'SII_OPENAI_MODEL',
  } as const;

  /**
   * 获取 SII 环境变量配置
   */
  static getSIIEnvironmentConfig(): SIIEnvironmentConfig {
    const azureModeValue = process.env[this.SII_ENV_MAPPING.azureMode];
    const azureMode = azureModeValue ? azureModeValue.toLowerCase() === 'true' : undefined;

    // 优先使用 SII_MODEL，回退到 SII_OPENAI_MODEL
    const model = process.env[this.SII_ENV_MAPPING.siiModel] || process.env[this.SII_ENV_MAPPING.model];

    return {
      apiKey: process.env[this.SII_ENV_MAPPING.apiKey],
      baseUrl: process.env[this.SII_ENV_MAPPING.baseUrl],
      model,
      azureApiVersion: process.env[this.SII_ENV_MAPPING.azureApiVersion],
      azureMode,
    };
  }

  /**
   * 检测传统环境变量
   */
  static detectLegacyEnvironmentVariables(): LegacyEnvironmentDetection {
    const detectedVars: Record<string, string> = {};
    const migrationMapping: Record<string, string> = {};

    // 检测传统环境变量
    for (const [legacyVar, siiVar] of Object.entries(this.LEGACY_ENV_MAPPING)) {
      const value = process.env[legacyVar];
      if (value) {
        detectedVars[legacyVar] = value;
        migrationMapping[legacyVar] = siiVar;
      }
    }

    const hasLegacyVars = Object.keys(detectedVars).length > 0;
    const isComplete = !!detectedVars['OPENAI_API_KEY']; // 至少要有 API 密钥

    return {
      hasLegacyVars,
      detectedVars,
      isComplete,
      migrationMapping,
    };
  }

  /**
   * 获取完整的环境变量状态
   */
  static getEnvironmentStatus(): EnvironmentStatus {
    const siiConfig = this.getSIIEnvironmentConfig();
    const legacyDetection = this.detectLegacyEnvironmentVariables();

    const hasValidApiKey = !!(
      siiConfig.apiKey && siiConfig.apiKey.trim() !== ''
    );
    const hasModel = !!(siiConfig.model && siiConfig.model.trim() !== '');
    const isComplete = hasValidApiKey && hasModel;

    return {
      siiConfig,
      hasValidApiKey,
      hasModel,
      isComplete,
      legacyDetection,
    };
  }

  /**
   * 检查是否需要显示迁移提示
   */
  static shouldShowMigrationPrompt(): boolean {
    const status = this.getEnvironmentStatus();

    // 如果已经有完整的 SII 配置，不需要迁移提示
    if (status.isComplete) {
      return false;
    }

    // 如果检测到完整的传统环境变量配置，显示迁移提示
    return status.legacyDetection.isComplete;
  }

  /**
   * 安全地掩码 API 密钥
   */
  private static maskApiKey(apiKey: string): string {
    if (!apiKey || apiKey.length < 8) {
      return '***';
    }

    // 对于 sk- 开头的密钥，显示前缀和末尾4个字符
    if (apiKey.startsWith('sk-')) {
      const suffix = apiKey.slice(-4);
      return `sk-...${suffix}`;
    }

    // 对于其他密钥，只显示末尾6个字符
    const suffix = apiKey.slice(-6);
    return `...${suffix}`;
  }

  /**
   * 生成迁移建议消息
   */
  static generateMigrationMessage(): string {
    const legacyDetection = this.detectLegacyEnvironmentVariables();

    if (!legacyDetection.hasLegacyVars) {
      return '';
    }

    let message = '🔄 检测到传统的 OpenAI 环境变量配置\n\n';
    message += '为了避免与其他工具冲突，SII CLI 使用 SII_ 前缀的环境变量。\n';
    message += '检测到以下传统环境变量：\n\n';

    for (const [legacyVar, value] of Object.entries(
      legacyDetection.detectedVars,
    )) {
      const maskedValue = legacyVar.includes('KEY')
        ? this.maskApiKey(value)
        : value;
      message += `  ${legacyVar}: ${maskedValue}\n`;
    }

    message += '\n建议的迁移命令：\n\n';
    for (const [legacyVar, siiVar] of Object.entries(
      legacyDetection.migrationMapping,
    )) {
      if (legacyDetection.detectedVars[legacyVar]) {
        // 对于 API 密钥，使用占位符而不是真实值
        const value = legacyVar.includes('KEY')
          ? 'your-api-key'
          : legacyDetection.detectedVars[legacyVar];
        message += `  export ${siiVar}="${value}"\n`;
      }
    }

    message += '\n💡 运行 `/config migrate` 获取详细的迁移指导';

    return message;
  }

  /**
   * 验证 SII 环境变量值
   */
  static validateSIIEnvironmentVariable(
    key: keyof SIIEnvironmentConfig,
    value: string,
  ): {
    valid: boolean;
    error?: string;
  } {
    if (!value || value.trim() === '') {
      return { valid: false, error: '值不能为空' };
    }

    switch (key) {
      case 'apiKey':
        if (value.length < 10) {
          return { valid: false, error: 'API 密钥长度过短' };
        }
        break;

      case 'baseUrl':
        try {
          new URL(value);
        } catch {
          return { valid: false, error: '无效的 URL 格式' };
        }
        break;

      case 'model':
        if (!/^[a-zA-Z0-9\-_.]+$/.test(value)) {
          return { valid: false, error: '模型名称包含无效字符' };
        }
        break;
    }

    return { valid: true };
  }

  /**
   * 获取环境变量设置指南
   */
  static getEnvironmentSetupGuide(): string {
    const isWindows = process.platform === 'win32';

    let guide = '🛠️ SII 环境变量设置指南\n\n';

    if (isWindows) {
      guide += '**Windows PowerShell:**\n';
      guide += '```powershell\n';
      guide += '$env:SII_OPENAI_API_KEY="your-api-key"\n';
      guide += '$env:SII_MODEL="gpt-4"                    # SII 专用模型配置\n';
      guide += '# 或使用：$env:SII_OPENAI_MODEL="gpt-4"  # OpenAI 兼容配置\n';
      guide += '$env:SII_OPENAI_BASE_URL="https://api.openai.com/v1"  # 可选\n';
      guide += '```\n\n';

      guide += '**Windows CMD:**\n';
      guide += '```cmd\n';
      guide += 'set SII_OPENAI_API_KEY=your-api-key\n';
      guide += 'set SII_MODEL=gpt-4\n';
      guide += 'REM 或使用：set SII_OPENAI_MODEL=gpt-4\n';
      guide += 'set SII_OPENAI_BASE_URL=https://api.openai.com/v1\n';
      guide += '```\n\n';
    } else {
      guide += '**macOS/Linux (Bash/Zsh):**\n';
      guide += '```bash\n';
      guide += 'export SII_OPENAI_API_KEY="your-api-key"\n';
      guide += 'export SII_MODEL="gpt-4"                    # SII 专用模型配置\n';
      guide += '# 或使用：export SII_OPENAI_MODEL="gpt-4"  # OpenAI 兼容配置\n';
      guide +=
        'export SII_OPENAI_BASE_URL="https://api.openai.com/v1"  # 可选\n';
      guide += '```\n\n';

      guide += '**持久化设置 (添加到 ~/.bashrc 或 ~/.zshrc):**\n';
      guide += '```bash\n';
      guide +=
        'echo \'export SII_OPENAI_API_KEY="your-api-key"\' >> ~/.bashrc\n';
      guide += 'echo \'export SII_MODEL="gpt-4"\' >> ~/.bashrc  # SII 专用\n';
      guide += '# 或使用：echo \'export SII_OPENAI_MODEL="gpt-4"\' >> ~/.bashrc\n';
      guide += 'source ~/.bashrc\n';
      guide += '```\n\n';
    }

    guide += '**常用模型选项：**\n';
    guide += '- `gpt-4` - 最新的 GPT-4 模型\n';
    guide += '- `gpt-4o` - GPT-4 Omni 模型\n';
    guide += '- `gpt-3.5-turbo` - 更快更便宜的选择\n\n';

    guide += '💡 设置完成后重启终端或运行 `source ~/.bashrc` 使配置生效';

    return guide;
  }

  /**
   * 检查是否可以进行自动迁移
   */
  static canAutoMigrate(): boolean {
    const status = this.getEnvironmentStatus();

    // 必须有完整的传统环境变量配置
    if (!status.legacyDetection.isComplete) {
      return false;
    }

    // SII 环境变量必须未设置（避免覆盖现有配置）
    if (status.hasValidApiKey || status.hasModel) {
      return false;
    }

    return true;
  }

  /**
   * 自动迁移传统环境变量到 SII 前缀变量
   */
  static performAutoMigration(): AutoMigrationResult {
    try {
      if (!this.canAutoMigrate()) {
        return {
          success: false,
          migratedCount: 0,
          migratedVars: [],
          error: '无法进行自动迁移：要么缺少传统环境变量，要么已有 SII 配置',
          persistenceGuide: '',
        };
      }

      const legacyDetection = this.detectLegacyEnvironmentVariables();
      const migratedVars: string[] = [];

      // 执行迁移
      for (const [legacyVar, siiVar] of Object.entries(
        legacyDetection.migrationMapping,
      )) {
        const value = legacyDetection.detectedVars[legacyVar];
        if (value) {
          process.env[siiVar] = value;
          migratedVars.push(siiVar);
        }
      }

      // 生成持久化指导
      const persistenceGuide = this.generatePersistenceGuide(
        legacyDetection.detectedVars,
      );

      return {
        success: true,
        migratedCount: migratedVars.length,
        migratedVars,
        persistenceGuide,
      };
    } catch (error) {
      return {
        success: false,
        migratedCount: 0,
        migratedVars: [],
        error: error instanceof Error ? error.message : String(error),
        persistenceGuide: '',
      };
    }
  }

  /**
   * 生成持久化配置指导
   */
  private static generatePersistenceGuide(
    detectedVars: Record<string, string>,
  ): string {
    const isWindows = process.platform === 'win32';

    let guide = '🔧 持久化配置指导\n\n';
    guide +=
      '当前迁移仅在本次会话中生效。要使配置永久生效，请执行以下命令：\n\n';

    if (isWindows) {
      guide += '**Windows PowerShell (推荐):**\n';
      guide += '```powershell\n';
      for (const [legacyVar, value] of Object.entries(detectedVars)) {
        const siiVar =
          this.LEGACY_ENV_MAPPING[
            legacyVar as keyof typeof this.LEGACY_ENV_MAPPING
          ];
        if (siiVar) {
          const safeValue = legacyVar.includes('KEY') ? 'your-api-key' : value;
          guide += `$env:${siiVar}="${safeValue}"\n`;
        }
      }
      guide += '```\n\n';

      guide += '**添加到 PowerShell 配置文件 (永久生效):**\n';
      guide += '```powershell\n';
      guide += 'notepad $PROFILE\n';
      guide += '# 在打开的文件中添加上述环境变量设置\n';
      guide += '```\n\n';
    } else {
      guide += '**macOS/Linux (Bash/Zsh):**\n';
      guide += '```bash\n';
      for (const [legacyVar, value] of Object.entries(detectedVars)) {
        const siiVar =
          this.LEGACY_ENV_MAPPING[
            legacyVar as keyof typeof this.LEGACY_ENV_MAPPING
          ];
        if (siiVar) {
          const safeValue = legacyVar.includes('KEY') ? 'your-api-key' : value;
          guide += `export ${siiVar}="${safeValue}"\n`;
        }
      }
      guide += '```\n\n';

      guide += '**添加到 shell 配置文件 (永久生效):**\n';
      guide += '```bash\n';
      for (const [legacyVar, value] of Object.entries(detectedVars)) {
        const siiVar =
          this.LEGACY_ENV_MAPPING[
            legacyVar as keyof typeof this.LEGACY_ENV_MAPPING
          ];
        if (siiVar) {
          const safeValue = legacyVar.includes('KEY') ? 'your-api-key' : value;
          guide += `echo 'export ${siiVar}="${safeValue}"' >> ~/.bashrc\n`;
        }
      }
      guide += 'source ~/.bashrc\n';
      guide += '```\n\n';
    }

    guide += '💡 **提示**: 请将 "your-api-key" 替换为您的实际 API 密钥';

    return guide;
  }

  /**
   * 生成环境变量状态报告
   */
  static generateStatusReport(): string {
    const status = this.getEnvironmentStatus();

    let report = '📊 SII 环境变量配置状态\n\n';

    // SII 配置状态
    report += '**当前 SII 配置：**\n';
    report += `- API 密钥: ${status.hasValidApiKey ? '[OK] 已设置' : '❌ 未设置'}\n`;
    report += `- 模型: ${status.hasModel ? `[OK] ${status.siiConfig.model}` : '❌ 未设置'}\n`;
    report += `- API 端点: ${status.siiConfig.baseUrl ? `[OK] ${status.siiConfig.baseUrl}` : '⚪ 使用默认'}\n\n`;

    // 配置完整性
    report += `**配置状态：** ${status.isComplete ? '[OK] 完整' : '⚠️ 不完整'}\n\n`;

    // 传统环境变量检测
    if (status.legacyDetection.hasLegacyVars) {
      report += '**检测到传统环境变量：**\n';
      for (const [legacyVar, value] of Object.entries(
        status.legacyDetection.detectedVars,
      )) {
        const maskedValue = legacyVar.includes('KEY')
          ? this.maskApiKey(value)
          : value;
        report += `- ${legacyVar}: ${maskedValue}\n`;
      }
      report += '\n💡 运行 `/config migrate` 获取迁移指导\n\n';
    }

    // 下一步建议
    if (!status.isComplete) {
      report += '**下一步操作：**\n';
      if (!status.hasValidApiKey) {
        report += '1. 设置 API 密钥：`export SII_OPENAI_API_KEY="your-key"`\n';
      }
      if (!status.hasModel) {
        report += '2. 设置模型：`export SII_MODEL="gpt-4"` (推荐)\n';
        report += '   或：`export SII_OPENAI_MODEL="gpt-4"` (兼容)\n';
      }
      report += '3. 运行 `/config env-guide` 查看详细设置指南\n';
    }

    return report;
  }
}
