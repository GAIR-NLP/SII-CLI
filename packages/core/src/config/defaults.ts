/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * SII CLI 默认配置常量
 * 提供统一的默认值管理，确保开箱即用的体验
 */

/**
 * SII 服务默认配置
 */
export const SII_DEFAULTS = {
  /** SII 服务器默认 URL */
  BASE_URL: 'https://www.opensii.ai/backend',
  
  /** 默认 AI 模型 */
  MODEL: 'anthropic/claude-sonnet-4',
  
  /** OpenAI API 默认端点 */
  OPENAI_BASE_URL: 'https://api.openai.com/v1',
  
  /** 默认请求超时时间（秒） */
  REQUEST_TIMEOUT: 60,
  
  /** 默认重试次数 */
  MAX_RETRIES: 3,
  
  /** 默认重试延迟（毫秒） */
  RETRY_DELAY: 1000,
} as const;

/**
 * 环境变量默认映射
 * 定义 SII 环境变量的默认值
 */
export const SII_ENV_DEFAULTS = {
  /** SII 服务器 URL 环境变量默认值 */
  SII_BASE_URL: SII_DEFAULTS.BASE_URL,
  
  /** SII 模型环境变量默认值 */
  SII_MODEL: SII_DEFAULTS.MODEL,
  
  /** SII OpenAI 模型环境变量默认值 */
  SII_OPENAI_MODEL: SII_DEFAULTS.MODEL,
  
  /** SII OpenAI 基础 URL 环境变量默认值 */
  SII_OPENAI_BASE_URL: SII_DEFAULTS.OPENAI_BASE_URL,
} as const;

/**
 * 用户界面默认配置
 */
export const UI_DEFAULTS = {
  /** 是否显示高级配置选项 */
  SHOW_ADVANCED_OPTIONS: false,
  
  /** 是否在登录时显示 URL 配置 */
  SHOW_URL_CONFIG: false,
  
  /** 是否在登录时显示模型配置 */
  SHOW_MODEL_CONFIG: false,
  
  /** 默认主题 */
  THEME: 'dark',
  
  /** 是否显示提示信息 */
  SHOW_TIPS: true,
} as const;

/**
 * 配置文件默认设置
 */
export const CONFIG_DEFAULTS = {
  /** 默认配置文件名 */
  CONFIG_FILE_NAME: 'config.json',
  
  /** 默认 .env 文件名 */
  ENV_FILE_NAME: '.env',
  
  /** 默认配置目录名 */
  CONFIG_DIR_NAME: '.sii',
  
  /** 是否自动创建配置目录 */
  AUTO_CREATE_CONFIG_DIR: true,
  
  /** 是否自动备份配置文件 */
  AUTO_BACKUP_CONFIG: true,
} as const;

/**
 * 获取环境变量的默认值
 * @param envVarName 环境变量名
 * @returns 默认值或 undefined
 */
export function getEnvDefault(envVarName: string): string | undefined {
  return SII_ENV_DEFAULTS[envVarName as keyof typeof SII_ENV_DEFAULTS];
}

/**
 * 获取完整的默认环境变量配置
 * @returns 包含所有默认环境变量的对象
 */
export function getDefaultEnvConfig(): Record<string, string> {
  return {
    SII_BASE_URL: SII_DEFAULTS.BASE_URL,
    SII_MODEL: SII_DEFAULTS.MODEL,
    SII_OPENAI_MODEL: SII_DEFAULTS.MODEL,
    SII_OPENAI_BASE_URL: SII_DEFAULTS.OPENAI_BASE_URL,
  };
}

/**
 * 检查是否应该显示高级配置选项
 * @param userConfig 用户配置对象
 * @returns 是否显示高级选项
 */
export function shouldShowAdvancedOptions(userConfig?: { showAdvanced?: boolean }): boolean {
  return userConfig?.showAdvanced ?? UI_DEFAULTS.SHOW_ADVANCED_OPTIONS;
}

/**
 * 获取用于新用户的推荐配置
 * @returns 新用户推荐配置
 */
export function getNewUserRecommendedConfig(): {
  baseUrl: string;
  model: string;
  showAdvanced: boolean;
} {
  return {
    baseUrl: SII_DEFAULTS.BASE_URL,
    model: SII_DEFAULTS.MODEL,
    showAdvanced: UI_DEFAULTS.SHOW_ADVANCED_OPTIONS,
  };
}

/**
 * 验证配置值是否为默认值
 * @param key 配置键
 * @param value 配置值
 * @returns 是否为默认值
 */
export function isDefaultValue(key: string, value: string): boolean {
  switch (key) {
    case 'SII_BASE_URL':
      return value === SII_DEFAULTS.BASE_URL;
    case 'SII_MODEL':
      return value === SII_DEFAULTS.MODEL;
    case 'SII_OPENAI_MODEL':
      return value === SII_DEFAULTS.MODEL;
    case 'SII_OPENAI_BASE_URL':
      return value === SII_DEFAULTS.OPENAI_BASE_URL;
    default:
      return false;
  }
}
