/**
 * 集中式 SII 调试日志系统
 * 
 * 这个类提供了一个统一的接口来处理 SII 系统的所有调试日志输出。
 * 它自动检查调试模式设置，只有在调试模式启用时才输出日志。
 * 
 * 使用方式：
 * ```typescript
 * const logger = new SIIDebugLogger(config);
 * logger.log('🔑 SII: Using token', token);
 * logger.warn('⚠️ SII: Warning message');
 * logger.error('🚨 SII: Error occurred');
 * ```
 */

import { Config } from '../config/config.js';

export class SIIDebugLogger {
  private config: Config;

  constructor(config: Config) {
    this.config = config;
  }

  /**
   * 输出普通调试日志
   * 只有在调试模式启用时才会输出
   */
  log(message: string, ...args: any[]): void {
    if (this.config.getDebugMode()) {
      console.log(message, ...args);
    }
  }

  /**
   * 输出警告日志
   * 只有在调试模式启用时才会输出
   */
  warn(message: string, ...args: any[]): void {
    if (this.config.getDebugMode()) {
      console.warn(message, ...args);
    }
  }

  /**
   * 输出错误日志
   * 只有在调试模式启用时才会输出
   */
  error(message: string, ...args: any[]): void {
    if (this.config.getDebugMode()) {
      console.error(message, ...args);
    }
  }

  /**
   * 输出信息日志
   * 只有在调试模式启用时才会输出
   */
  info(message: string, ...args: any[]): void {
    if (this.config.getDebugMode()) {
      console.info(message, ...args);
    }
  }

  /**
   * 输出调试日志（与 log 相同，但语义更明确）
   * 只有在调试模式启用时才会输出
   */
  debug(message: string, ...args: any[]): void {
    if (this.config.getDebugMode()) {
      console.debug(message, ...args);
    }
  }

  /**
   * 条件日志：只有当条件为真且调试模式启用时才输出
   */
  logIf(condition: boolean, message: string, ...args: any[]): void {
    if (condition && this.config.getDebugMode()) {
      console.log(message, ...args);
    }
  }

  /**
   * 格式化日志：使用模板字符串格式化消息
   */
  logf(template: string, ...values: any[]): void {
    if (this.config.getDebugMode()) {
      console.log(template, ...values);
    }
  }

  /**
   * 对象日志：格式化输出对象
   */
  logObject(label: string, obj: any): void {
    if (this.config.getDebugMode()) {
      console.log(`${label}:`, JSON.stringify(obj, null, 2));
    }
  }

  /**
   * 性能日志：记录执行时间
   */
  logPerformance(label: string, startTime: number): void {
    if (this.config.getDebugMode()) {
      const duration = Date.now() - startTime;
      console.log(`⏱️ ${label}: ${duration}ms`);
    }
  }

  /**
   * 分组日志：开始一个日志分组
   */
  group(label: string): void {
    if (this.config.getDebugMode()) {
      console.group(label);
    }
  }

  /**
   * 结束日志分组
   */
  groupEnd(): void {
    if (this.config.getDebugMode()) {
      console.groupEnd();
    }
  }

  /**
   * 表格日志：以表格形式输出数据
   */
  table(data: any): void {
    if (this.config.getDebugMode()) {
      console.table(data);
    }
  }

  /**
   * 检查调试模式是否启用
   */
  isDebugEnabled(): boolean {
    return this.config.getDebugMode();
  }

  /**
   * 创建带前缀的日志器
   * 返回一个新的日志器，所有消息都会自动添加指定前缀
   */
  withPrefix(prefix: string): PrefixedSIILogger {
    return new PrefixedSIILogger(this, prefix);
  }

  /**
   * 创建带上下文的日志器
   * 返回一个新的日志器，包含特定的上下文信息
   */
  withContext(context: Record<string, any>): ContextualSIILogger {
    return new ContextualSIILogger(this, context);
  }
}

/**
 * 带前缀的 SII 日志器
 * 自动为所有日志消息添加指定前缀
 */
export class PrefixedSIILogger {
  private logger: SIIDebugLogger;
  private prefix: string;

  constructor(logger: SIIDebugLogger, prefix: string) {
    this.logger = logger;
    this.prefix = prefix;
  }

  log(message: string, ...args: any[]): void {
    this.logger.log(`${this.prefix} ${message}`, ...args);
  }

  warn(message: string, ...args: any[]): void {
    this.logger.warn(`${this.prefix} ${message}`, ...args);
  }

  error(message: string, ...args: any[]): void {
    this.logger.error(`${this.prefix} ${message}`, ...args);
  }

  info(message: string, ...args: any[]): void {
    this.logger.info(`${this.prefix} ${message}`, ...args);
  }

  debug(message: string, ...args: any[]): void {
    this.logger.debug(`${this.prefix} ${message}`, ...args);
  }

  isDebugEnabled(): boolean {
    return this.logger.isDebugEnabled();
  }
}

/**
 * 带上下文的 SII 日志器
 * 自动为所有日志消息添加上下文信息
 */
export class ContextualSIILogger {
  private logger: SIIDebugLogger;
  private context: Record<string, any>;

  constructor(logger: SIIDebugLogger, context: Record<string, any>) {
    this.logger = logger;
    this.context = context;
  }

  log(message: string, ...args: any[]): void {
    this.logger.log(`${message} [Context: ${JSON.stringify(this.context)}]`, ...args);
  }

  warn(message: string, ...args: any[]): void {
    this.logger.warn(`${message} [Context: ${JSON.stringify(this.context)}]`, ...args);
  }

  error(message: string, ...args: any[]): void {
    this.logger.error(`${message} [Context: ${JSON.stringify(this.context)}]`, ...args);
  }

  info(message: string, ...args: any[]): void {
    this.logger.info(`${message} [Context: ${JSON.stringify(this.context)}]`, ...args);
  }

  debug(message: string, ...args: any[]): void {
    this.logger.debug(`${message} [Context: ${JSON.stringify(this.context)}]`, ...args);
  }

  isDebugEnabled(): boolean {
    return this.logger.isDebugEnabled();
  }
}

/**
 * 创建全局 SII 日志器实例的工厂函数
 */
export function createSIILogger(config: Config): SIIDebugLogger {
  return new SIIDebugLogger(config);
}

/**
 * 预定义的 SII 日志前缀常量
 */
export const SII_LOG_PREFIXES = {
  TOKEN: '🔑 SII:',
  SYSTEM: '🤖 SII:',
  MESSAGE: '[OK] SII:',
  WARNING: '⚠️ SII:',
  ERROR: '🚨 SII:',
  STREAM: '🔄 SII Stream:',
  API: '📡 SII API:',
  DEBUG: '🔍 SII:',
  PERFORMANCE: '⏱️ SII:',
  USER: '👤 SII:',
  ASSISTANT: '🤖 SII:',
  TOOL: '🔧 SII:',
} as const;
