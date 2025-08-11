/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 配置模板系统 - 统一的配置模板生成
 * 所有配置模板都基于 DEFAULT_CONFIG，确保一致性
 */

import { ConfigScope, DEFAULT_CONFIG, UnifiedConfig } from './configSchema.js';

/**
 * 配置模板接口
 */
export interface ConfigTemplate {
  scope: ConfigScope;
  template: Partial<UnifiedConfig>;
}

/**
 * 获取全局配置模板
 * 包含用户偏好设置：遥测、UI、记忆等
 */
export function getGlobalConfigTemplate(): Partial<UnifiedConfig> {
  return {
    // 基础设置
    general: {
      ...DEFAULT_CONFIG.general,
    },

    // API设置 - 直接使用 DEFAULT_CONFIG 的值
    api: {
      ...DEFAULT_CONFIG.api,
    },

    // 遥测设置 - 直接使用 DEFAULT_CONFIG 的值
    telemetry: {
      ...DEFAULT_CONFIG.telemetry,
    },

    // UI设置 - 直接使用 DEFAULT_CONFIG 的值
    ui: {
      ...DEFAULT_CONFIG.ui,
    },

    // 记忆设置 - 直接使用 DEFAULT_CONFIG 的值
    memory: {
      ...DEFAULT_CONFIG.memory,
    },

    // 对话设置
    conversation: {
      ...DEFAULT_CONFIG.conversation,
    },

    // 日志设置
    logging: {
      ...DEFAULT_CONFIG.logging,
    },
  };
}

/**
 * 获取项目配置模板
 * 包含项目特定设置：工具、项目记忆等
 */
export function getProjectConfigTemplate(): Partial<UnifiedConfig> {
  return {
    // 基础设置
    general: {
      ...DEFAULT_CONFIG.general,
    },

    // 工具设置 - 直接使用 DEFAULT_CONFIG 的值
    tools: {
      ...DEFAULT_CONFIG.tools,
    },

    // 项目记忆设置 - 允许项目级别的特殊配置
    memory: {
      ...DEFAULT_CONFIG.memory,
      maxMemorySize: null, // 项目级别允许无限制，这是合理的差异
    },
  };
}

/**
 * 获取会话配置模板
 * 包含会话临时设置
 */
export function getSessionConfigTemplate(): Partial<UnifiedConfig> {
  return {
    // 会话级别通常只包含临时设置
    // 大部分配置继承自项目和全局配置
  };
}

/**
 * 根据作用域获取配置模板
 */
export function getConfigTemplate(scope: ConfigScope): Partial<UnifiedConfig> {
  switch (scope) {
    case ConfigScope.GLOBAL:
      return getGlobalConfigTemplate();
    case ConfigScope.PROJECT:
      return getProjectConfigTemplate();
    case ConfigScope.SESSION:
      return getSessionConfigTemplate();
    default:
      throw new Error(`Unsupported config scope: ${scope}`);
  }
}

/**
 * 获取配置模板的描述信息
 */
export function getConfigTemplateDescription(scope: ConfigScope): string {
  switch (scope) {
    case ConfigScope.GLOBAL:
      return '全局用户偏好设置，包含遥测、UI、记忆等配置';
    case ConfigScope.PROJECT:
      return '项目特定设置，包含工具、项目记忆等配置';
    case ConfigScope.SESSION:
      return '会话临时设置，用于存储会话期间的临时配置';
    default:
      return '未知配置作用域';
  }
}

/**
 * 验证配置模板是否与 DEFAULT_CONFIG 一致
 * 用于开发时检查配置一致性
 */
export function validateConfigTemplateConsistency(): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  try {
    const globalTemplate = getGlobalConfigTemplate();
    const projectTemplate = getProjectConfigTemplate();

    // 检查全局模板的遥测配置是否与 DEFAULT_CONFIG 一致
    if (globalTemplate.telemetry) {
      const defaultTelemetry = DEFAULT_CONFIG.telemetry;
      if (defaultTelemetry) {
        for (const [key, value] of Object.entries(defaultTelemetry)) {
          if ((globalTemplate.telemetry as any)[key] !== value) {
            errors.push(
              `Global template telemetry.${key} (${(globalTemplate.telemetry as any)[key]}) differs from DEFAULT_CONFIG (${value})`,
            );
          }
        }
      }
    }

    // 检查项目模板的工具配置是否与 DEFAULT_CONFIG 一致
    if (projectTemplate.tools) {
      const defaultTools = DEFAULT_CONFIG.tools;
      if (defaultTools) {
        for (const [key, value] of Object.entries(defaultTools)) {
          if ((projectTemplate.tools as any)[key] !== value) {
            errors.push(
              `Project template tools.${key} (${(projectTemplate.tools as any)[key]}) differs from DEFAULT_CONFIG (${value})`,
            );
          }
        }
      }
    }
  } catch (error) {
    errors.push(`Template validation error: ${error}`);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
