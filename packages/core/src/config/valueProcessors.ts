/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * 配置值处理器
 * 处理特殊数值字段，支持无限制表示和用户友好的显示
 */

export type UnlimitedValue = null | 'none' | 'unlimited' | -1;
export type ProcessedValue<T> = T | UnlimitedValue;

/**
 * 特殊数值字段配置
 */
export interface NumericFieldConfig {
  key: string;
  type: 'size' | 'timeout' | 'count' | 'duration';
  unit?: string;
  min?: number;
  max?: number;
  defaultValue: number | UnlimitedValue;
  supportsUnlimited: boolean;
}

/**
 * 支持无限制的数值字段定义
 */
export const NUMERIC_FIELDS: NumericFieldConfig[] = [
  {
    key: 'memory.maxMemorySize',
    type: 'size',
    unit: 'KB',
    min: 1,
    max: 1024 * 1024, // 1GB
    defaultValue: 1024,
    supportsUnlimited: true,
  },
  {
    key: 'tools.toolTimeout',
    type: 'timeout',
    unit: 'seconds',
    min: 1,
    max: 3600, // 1 hour
    defaultValue: 30,
    supportsUnlimited: true,
  },
  {
    key: 'general.maxHistoryItems',
    type: 'count',
    unit: 'items',
    min: 1,
    max: 10000,
    defaultValue: 100,
    supportsUnlimited: true,
  },
  {
    key: 'conversation.retentionDays',
    type: 'duration',
    unit: 'days',
    min: 1,
    max: 3650, // 10 years
    defaultValue: 30,
    supportsUnlimited: true,
  },
  {
    key: 'logging.maxLogSize',
    type: 'size',
    unit: 'MB',
    min: 1,
    max: 1000,
    defaultValue: 10,
    supportsUnlimited: false,
  },
  {
    key: 'logging.rotateCount',
    type: 'count',
    unit: 'files',
    min: 1,
    max: 100,
    defaultValue: 5,
    supportsUnlimited: false,
  },
  {
    key: 'tools.toolOutputLimit',
    type: 'size',
    unit: 'characters',
    min: 100,
    max: 1000000,
    defaultValue: 10000,
    supportsUnlimited: true,
  },
];

/**
 * 检查值是否表示无限制
 */
export function isUnlimitedValue(value: any): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') {
    const normalized = value.toLowerCase().trim();
    return (
      normalized === 'none' || normalized === 'unlimited' || normalized === ''
    );
  }
  if (typeof value === 'number') {
    return value === -1 || value === 0;
  }
  return false;
}

/**
 * 将用户输入转换为标准化的数值或无限制标记
 */
export function processNumericValue(
  value: any,
  fieldConfig: NumericFieldConfig,
): number | null {
  // 处理无限制值
  if (isUnlimitedValue(value)) {
    return fieldConfig.supportsUnlimited
      ? null
      : (fieldConfig.defaultValue as number);
  }

  // 处理数值
  let numValue: number;
  if (typeof value === 'string') {
    // 尝试解析字符串数值
    const parsed = parseFloat(value);
    if (isNaN(parsed)) {
      throw new Error(`Invalid numeric value: ${value}`);
    }
    numValue = parsed;
  } else if (typeof value === 'number') {
    numValue = value;
  } else {
    throw new Error(`Invalid value type for numeric field: ${typeof value}`);
  }

  // 验证范围
  if (fieldConfig.min !== undefined && numValue < fieldConfig.min) {
    throw new Error(`Value ${numValue} is below minimum ${fieldConfig.min}`);
  }
  if (fieldConfig.max !== undefined && numValue > fieldConfig.max) {
    throw new Error(`Value ${numValue} is above maximum ${fieldConfig.max}`);
  }

  return numValue;
}

/**
 * 格式化数值为用户友好的显示
 */
export function formatNumericValue(
  value: number | null,
  fieldConfig: NumericFieldConfig,
): string {
  if (value === null) {
    return '无限制';
  }

  const unit = fieldConfig.unit || '';

  // 根据类型进行特殊格式化
  switch (fieldConfig.type) {
    case 'size':
      if (fieldConfig.unit === 'KB' && value >= 1024) {
        return `${(value / 1024).toFixed(1)} MB`;
      } else if (fieldConfig.unit === 'MB' && value >= 1024) {
        return `${(value / 1024).toFixed(1)} GB`;
      }
      break;
    case 'timeout':
    case 'duration':
      if (fieldConfig.unit === 'seconds' && value >= 60) {
        const minutes = Math.floor(value / 60);
        const seconds = value % 60;
        if (seconds === 0) {
          return `${minutes} 分钟`;
        } else {
          return `${minutes} 分钟 ${seconds} 秒`;
        }
      } else if (fieldConfig.unit === 'days' && value >= 365) {
        return `${(value / 365).toFixed(1)} 年`;
      }
      break;
    case 'count':
      if (value >= 1000) {
        return `${(value / 1000).toFixed(1)}K ${unit}`;
      }
      break;
  }

  return `${value} ${unit}`.trim();
}

/**
 * 获取字段配置
 */
export function getNumericFieldConfig(
  key: string,
): NumericFieldConfig | undefined {
  return NUMERIC_FIELDS.find((field) => field.key === key);
}

/**
 * 验证数值字段
 */
export function validateNumericField(
  key: string,
  value: any,
): { valid: boolean; processedValue?: number | null; error?: string } {
  const fieldConfig = getNumericFieldConfig(key);
  if (!fieldConfig) {
    return { valid: true }; // 不是数值字段，跳过验证
  }

  try {
    const processedValue = processNumericValue(value, fieldConfig);
    return { valid: true, processedValue };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * 获取字段的帮助信息
 */
export function getNumericFieldHelp(key: string): string | undefined {
  const fieldConfig = getNumericFieldConfig(key);
  if (!fieldConfig) return undefined;

  let help = `数值字段 (${fieldConfig.type})`;

  if (fieldConfig.unit) {
    help += `，单位: ${fieldConfig.unit}`;
  }

  if (fieldConfig.min !== undefined || fieldConfig.max !== undefined) {
    help += `\n范围: `;
    if (fieldConfig.min !== undefined) {
      help += `${fieldConfig.min}`;
    }
    help += ` - `;
    if (fieldConfig.max !== undefined) {
      help += `${fieldConfig.max}`;
    } else {
      help += `∞`;
    }
  }

  if (fieldConfig.supportsUnlimited) {
    help += `\n支持无限制值: null, "none", "unlimited", -1`;
  }

  help += `\n默认值: ${formatNumericValue(
    fieldConfig.defaultValue as number | null,
    fieldConfig,
  )}`;

  return help;
}

/**
 * 获取所有数值字段的摘要
 */
export function getNumericFieldsSummary(): Record<string, string> {
  const summary: Record<string, string> = {};
  for (const field of NUMERIC_FIELDS) {
    summary[field.key] = formatNumericValue(
      field.defaultValue as number | null,
      field,
    );
  }
  return summary;
}
