/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 环境变量处理器 - 统一管理环境变量与配置文件的交互
 */

import { UnifiedConfig } from './configSchema.js';

/**
 * 环境变量映射配置
 */
interface EnvironmentMapping {
  /** 环境变量名 */
  envVar: string;
  /** 配置路径 */
  configPath: string;
  /** 是否已弃用 */
  deprecated?: boolean;
  /** 弃用说明 */
  deprecationMessage?: string;
  /** 值转换函数 */
  transform?: (value: string) => any;
}

/**
 * 环境变量处理结果
 */
export interface EnvironmentProcessingResult {
  /** 从环境变量提取的配置 */
  config: Partial<UnifiedConfig>;
  /** 检测到的环境变量 */
  detectedVars: string[];
  /** 弃用的环境变量 */
  deprecatedVars: string[];
  /** 冲突的环境变量 */
  conflictingVars: string[];
  /** 警告信息 */
  warnings: string[];
}

/**
 * 环境变量处理器
 */
export class EnvironmentHandler {
  private static readonly ENV_MAPPINGS: EnvironmentMapping[] = [
    // OpenAI API 配置 - 仅用于导入，不在运行时自动读取
    {
      envVar: 'OPENAI_API_KEY',
      configPath: 'api.openaiApiKey',
    },
    {
      envVar: 'OPENAI_BASE_URL',
      configPath: 'api.openaiBaseUrl',
    },
    {
      envVar: 'OPENAI_MODEL',
      configPath: 'api.openaiModel',
    },
    {
      envVar: 'API_REQUEST_TIMEOUT',
      configPath: 'api.requestTimeout',
      transform: (value: string) => parseInt(value, 10),
    },

    // AgentTool 配置
    {
      envVar: 'SII_AGENT_TOOL_ENABLED',
      configPath: 'agentTool.enabled',
      transform: (value: string) => value.toLowerCase() === 'true',
    },
    {
      envVar: 'SII_AGENT_TOOL_MAX_CONCURRENT',
      configPath: 'agentTool.maxConcurrentAgents',
      transform: (value: string) => parseInt(value, 10),
    },
    {
      envVar: 'SII_AGENT_TOOL_DEFAULT_TYPE',
      configPath: 'agentTool.defaultAgentType',
    },
    {
      envVar: 'SII_AGENT_TOOL_TIMEOUT',
      configPath: 'agentTool.defaultTimeoutMs',
      transform: (value: string) => parseInt(value, 10),
    },
    {
      envVar: 'SII_AGENT_TOOL_MAX_TURNS',
      configPath: 'agentTool.defaultMaxTurns',
      transform: (value: string) => parseInt(value, 10),
    },
    {
      envVar: 'SII_AGENT_TOOL_CONTEXT_MODE',
      configPath: 'agentTool.defaultContextMode',
    },
    {
      envVar: 'SII_AGENT_TOOL_MEMORY_LIMIT',
      configPath: 'agentTool.resourceLimits.memoryLimitMB',
      transform: (value: string) => parseInt(value, 10),
    },
    {
      envVar: 'SII_AGENT_TOOL_TOKEN_LIMIT',
      configPath: 'agentTool.resourceLimits.tokenLimit',
      transform: (value: string) => parseInt(value, 10),
    },
    {
      envVar: 'SII_AGENT_TOOL_EXECUTION_TIME_LIMIT',
      configPath: 'agentTool.resourceLimits.maxExecutionTimeMs',
      transform: (value: string) => parseInt(value, 10),
    },
    {
      envVar: 'SII_AGENT_TOOL_ALLOWED_TOOLS',
      configPath: 'agentTool.security.allowedTools',
      transform: (value: string) => value.split(',').map(s => s.trim()),
    },
    {
      envVar: 'SII_AGENT_TOOL_BLOCKED_TOOLS',
      configPath: 'agentTool.security.blockedTools',
      transform: (value: string) => value.split(',').map(s => s.trim()),
    },
    {
      envVar: 'SII_AGENT_TOOL_ENFORCE_WHITELIST',
      configPath: 'agentTool.security.enforceToolWhitelist',
      transform: (value: string) => value.toLowerCase() === 'true',
    },
    {
      envVar: 'SII_AGENT_TOOL_PREVENT_RECURSION',
      configPath: 'agentTool.security.preventRecursion',
      transform: (value: string) => value.toLowerCase() === 'true',
    },
    {
      envVar: 'SII_AGENT_TOOL_GLOBAL_CONFIG_DIR',
      configPath: 'agentTool.configPaths.globalConfigDir',
    },
    {
      envVar: 'SII_AGENT_TOOL_PROJECT_CONFIG_DIR',
      configPath: 'agentTool.configPaths.projectConfigDir',
    },
    {
      envVar: 'SII_AGENT_TOOL_AUDIT_LOGGING',
      configPath: 'agentTool.monitoring.enableAuditLogging',
      transform: (value: string) => value.toLowerCase() === 'true',
    },
    {
      envVar: 'SII_AGENT_TOOL_LOG_LEVEL',
      configPath: 'agentTool.monitoring.logLevel',
    },
    {
      envVar: 'SII_AGENT_TOOL_PERFORMANCE_METRICS',
      configPath: 'agentTool.monitoring.enablePerformanceMetrics',
      transform: (value: string) => value.toLowerCase() === 'true',
    },

    // 弃用的环境变量 - 所有非 OpenAI 的配置都被弃用
    {
      envVar: 'ANTHROPIC_API_KEY',
      configPath: 'deprecated.anthropicApiKey',
      deprecated: true,
      deprecationMessage: '仅支持 OpenAI 格式的 API，请使用 OPENAI_API_KEY',
    },
    {
      envVar: 'GEMINI_API_KEY',
      configPath: 'deprecated.geminiApiKey',
      deprecated: true,
      deprecationMessage: '仅支持 OpenAI 格式的 API，请使用 OPENAI_API_KEY',
    },
    {
      envVar: 'QWEN_API_KEY',
      configPath: 'deprecated.qwenApiKey',
      deprecated: true,
      deprecationMessage: '仅支持 OpenAI 格式的 API，请使用 OPENAI_API_KEY',
    },
    {
      envVar: 'GEMINI_MODEL',
      configPath: 'deprecated.geminiModel',
      deprecated: true,
      deprecationMessage: '请在配置文件中设置 api.openaiModel',
    },
  ];

  /**
   * 处理环境变量
   */
  static processEnvironmentVariables(): EnvironmentProcessingResult {
    const result: EnvironmentProcessingResult = {
      config: {},
      detectedVars: [],
      deprecatedVars: [],
      conflictingVars: [],
      warnings: [],
    };

    for (const mapping of this.ENV_MAPPINGS) {
      const envValue = process.env[mapping.envVar];

      if (envValue !== undefined) {
        result.detectedVars.push(mapping.envVar);

        if (mapping.deprecated) {
          // result.deprecatedVars.push(mapping.envVar);
          // result.warnings.push(
          //   `环境变量 ${mapping.envVar} 已弃用。${mapping.deprecationMessage || ''}`,
          // );
          continue;
        }

        // 转换值
        const configValue = mapping.transform
          ? mapping.transform(envValue)
          : envValue;

        // 设置配置值
        this.setNestedValue(result.config, mapping.configPath, configValue);
      }
    }

    return result;
  }

  /**
   * 检查环境变量与配置文件的冲突
   */
  static checkEnvironmentConflicts(
    envResult: EnvironmentProcessingResult,
    fileConfig: UnifiedConfig,
  ): string[] {
    const conflicts: string[] = [];

    for (const mapping of this.ENV_MAPPINGS) {
      if (mapping.deprecated) continue;

      const envValue = process.env[mapping.envVar];
      const fileValue = this.getNestedValue(fileConfig, mapping.configPath);

      if (envValue && fileValue && envValue !== String(fileValue)) {
        conflicts.push(
          `${mapping.envVar}: 环境变量值 "${envValue}" 与配置文件值 "${fileValue}" 不一致`,
        );
      }
    }

    return conflicts;
  }

  /**
   * 生成环境变量迁移建议
   */
  static generateMigrationSuggestions(
    envResult: EnvironmentProcessingResult,
  ): string[] {
    const suggestions: string[] = [];

    if (envResult.detectedVars.length > 0) {
      suggestions.push('检测到环境变量配置，建议迁移到配置文件：');

      for (const mapping of this.ENV_MAPPINGS) {
        if (mapping.deprecated) continue;

        const envValue = process.env[mapping.envVar];
        if (envValue) {
          suggestions.push(`  /config set ${mapping.configPath} "${envValue}"`);
        }
      }
    }

    if (envResult.deprecatedVars.length > 0) {
      suggestions.push('');
      suggestions.push('弃用的环境变量建议移除：');
      for (const varName of envResult.deprecatedVars) {
        suggestions.push(`  unset ${varName}`);
      }
    }

    return suggestions;
  }

  /**
   * 获取环境变量优先级说明
   */
  static getEnvironmentPriorityExplanation(): string {
    return `
## 🔄 配置优先级说明

SII CLI 使用以下优先级顺序来确定配置值：

1. **会话配置** (.sii/session.json) - 最高优先级
2. **项目配置** (.sii/config.json) - 项目级别
3. **全局配置** (~/.sii/config.json) - 用户级别
4. **环境变量** - 系统级别
5. **默认值** - 最低优先级

### 💡 建议

- **推荐使用配置文件**：更易管理和版本控制
- **环境变量适用于**：CI/CD 环境或临时覆盖
- **避免混合使用**：减少配置冲突和困惑

### ⚠️ 注意事项

- 环境变量会被配置文件覆盖
- 弃用的环境变量将在未来版本中移除
- 使用 \`/config status\` 检查配置冲突
`;
  }

  /**
   * 设置嵌套值
   */
  private static setNestedValue(obj: any, path: string, value: any): void {
    const keys = path.split('.');
    let current = obj;

    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (!(key in current) || typeof current[key] !== 'object') {
        current[key] = {};
      }
      current = current[key];
    }

    current[keys[keys.length - 1]] = value;
  }

  /**
   * 获取嵌套值
   */
  private static getNestedValue(obj: any, path: string): any {
    const keys = path.split('.');
    let current = obj;

    for (const key of keys) {
      if (current && typeof current === 'object' && key in current) {
        current = current[key];
      } else {
        return undefined;
      }
    }

    return current;
  }

  /**
   * 清理环境变量（用于测试或重置）
   */
  static cleanupEnvironmentVariables(): void {
    for (const mapping of this.ENV_MAPPINGS) {
      delete process.env[mapping.envVar];
    }
  }

  /**
   * 验证环境变量值
   */
  static validateEnvironmentVariable(
    varName: string,
    value: string,
  ): { valid: boolean; error?: string } {
    const mapping = this.ENV_MAPPINGS.find((m) => m.envVar === varName);

    if (!mapping) {
      return { valid: false, error: `未知的环境变量: ${varName}` };
    }

    // if (mapping.deprecated) {
    //   return { valid: false, error: `环境变量 ${varName} 已弃用` };
    // }

    // 特定验证逻辑
    if (varName.includes('API_KEY') && value.length < 10) {
      return { valid: false, error: 'API 密钥长度过短' };
    }

    if (varName === 'API_REQUEST_TIMEOUT') {
      const num = parseInt(value, 10);
      if (isNaN(num) || num <= 0) {
        return { valid: false, error: '超时值必须是正整数' };
      }
    }

    // AgentTool 验证逻辑
    if (varName === 'SII_AGENT_TOOL_MAX_CONCURRENT') {
      const num = parseInt(value, 10);
      if (isNaN(num) || num <= 0 || num > 10) {
        return { valid: false, error: '最大并发代理数量必须是1-10之间的整数' };
      }
    }

    if (varName === 'SII_AGENT_TOOL_DEFAULT_TYPE') {
      const validTypes = ['file-analyst', 'research-agent', 'code-writer', 'shell-executor'];
      if (!validTypes.includes(value)) {
        return { valid: false, error: `默认代理类型必须是: ${validTypes.join(', ')}` };
      }
    }

    if (varName === 'SII_AGENT_TOOL_TIMEOUT' || varName === 'SII_AGENT_TOOL_EXECUTION_TIME_LIMIT') {
      const num = parseInt(value, 10);
      if (isNaN(num) || num <= 0) {
        return { valid: false, error: '超时值必须是正整数(毫秒)' };
      }
    }

    if (varName === 'SII_AGENT_TOOL_MAX_TURNS') {
      const num = parseInt(value, 10);
      if (isNaN(num) || num <= 0 || num > 50) {
        return { valid: false, error: '最大轮数必须是1-50之间的整数' };
      }
    }

    if (varName === 'SII_AGENT_TOOL_CONTEXT_MODE') {
      const validModes = ['full', 'partial', 'minimal'];
      if (!validModes.includes(value)) {
        return { valid: false, error: `上下文模式必须是: ${validModes.join(', ')}` };
      }
    }

    if (varName === 'SII_AGENT_TOOL_MEMORY_LIMIT') {
      const num = parseInt(value, 10);
      if (isNaN(num) || num <= 0 || num > 4096) {
        return { valid: false, error: '内存限制必须是1-4096MB之间的整数' };
      }
    }

    if (varName === 'SII_AGENT_TOOL_TOKEN_LIMIT') {
      const num = parseInt(value, 10);
      if (isNaN(num) || num <= 0 || num > 128000) {
        return { valid: false, error: '令牌限制必须是1-128000之间的整数' };
      }
    }

    if (varName === 'SII_AGENT_TOOL_LOG_LEVEL') {
      const validLevels = ['none', 'summary', 'detailed'];
      if (!validLevels.includes(value)) {
        return { valid: false, error: `日志级别必须是: ${validLevels.join(', ')}` };
      }
    }

    return { valid: true };
  }
}
