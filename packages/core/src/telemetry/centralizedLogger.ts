/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import { homedir } from 'os';
import * as path from 'path';
import { TelemetrySettings } from '../config/config.js';

/**
 * 集中式遥测日志管理器
 * 负责管理全局作用域的遥测日志存储，支持带时间戳的日志文件和会话续写
 */
export class CentralizedTelemetryLogger {
  private static instance: CentralizedTelemetryLogger | undefined;
  private logFilePath: string | undefined;
  private sessionStartTime: Date;
  private settings: TelemetrySettings;

  private constructor(settings: TelemetrySettings) {
    this.settings = settings;
    this.sessionStartTime = new Date();
    this.initializeLogFile();
  }

  /**
   * 获取单例实例
   */
  static getInstance(settings: TelemetrySettings): CentralizedTelemetryLogger {
    // 如果禁用会话续写，总是创建新实例
    if (!settings.sessionContinuation) {
      if (CentralizedTelemetryLogger.instance) {
        CentralizedTelemetryLogger.instance.endSession();
      }
      CentralizedTelemetryLogger.instance = new CentralizedTelemetryLogger(
        settings,
      );
    } else {
      // 启用会话续写时，复用现有实例或创建新实例
      if (!CentralizedTelemetryLogger.instance) {
        CentralizedTelemetryLogger.instance = new CentralizedTelemetryLogger(
          settings,
        );
      } else {
        // 更新设置
        CentralizedTelemetryLogger.instance.updateSettings(settings);
      }
    }
    return CentralizedTelemetryLogger.instance;
  }

  /**
   * 重置单例实例（用于测试）
   */
  static resetInstance(): void {
    CentralizedTelemetryLogger.instance = undefined;
  }

  /**
   * 更新设置
   */
  updateSettings(settings: TelemetrySettings): void {
    const oldSettings = this.settings;
    this.settings = settings;

    // 如果关键设置发生变化，重新初始化日志文件
    if (
      oldSettings.centralizedLogging !== settings.centralizedLogging ||
      oldSettings.logDirectory !== settings.logDirectory ||
      oldSettings.logFilePrefix !== settings.logFilePrefix ||
      oldSettings.timestampFormat !== settings.timestampFormat
    ) {
      this.initializeLogFile();
    }
  }

  /**
   * 初始化日志文件
   */
  private initializeLogFile(): void {
    if (!this.settings.enabled || !this.settings.centralizedLogging) {
      this.logFilePath = undefined;
      return;
    }

    try {
      // 构建日志目录路径
      const logDir = this.getLogDirectory();

      // 确保日志目录存在
      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }

      // 生成带时间戳的日志文件名
      const timestamp = this.formatTimestamp(this.sessionStartTime);
      const prefix = this.settings.logFilePrefix || 'sii-telemetry';
      const fileName = `${prefix}-${timestamp}.log`;

      this.logFilePath = path.join(logDir, fileName);

      // 根据会话续写设置决定是否创建新文件
      if (this.settings.sessionContinuation) {
        const existingFile = this.findExistingSessionFile(logDir, prefix);
        if (existingFile) {
          this.logFilePath = existingFile;
        }
      }
      // 如果禁用会话续写或没有找到合适的现有文件，使用新生成的文件路径
      // 注意：默认情况下sessionContinuation为false，所以每个会话都会创建新文件

      // 写入会话开始标记
      this.writeSessionMarker('SESSION_START');

      // 执行存储管理
      this.manageStorage();
      this.cleanupOldLogs();
    } catch (error) {
      console.warn('Failed to initialize centralized telemetry log:', error);
      this.logFilePath = undefined;
    }
  }

  /**
   * 获取日志目录路径
   */
  private getLogDirectory(): string {
    const baseDir = homedir();
    const siiDir = path.join(baseDir, '.sii');
    const logDir = this.settings.logDirectory || 'telemetry/logs';

    // 如果是相对路径，相对于 ~/.sii/
    if (!path.isAbsolute(logDir)) {
      return path.join(siiDir, logDir);
    }

    return logDir;
  }

  /**
   * 格式化时间戳
   */
  private formatTimestamp(date: Date): string {
    const format = this.settings.timestampFormat || 'YYYY-MM-DD-HH-mm-ss';

    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    const second = String(date.getSeconds()).padStart(2, '0');
    const millisecond = String(date.getMilliseconds()).padStart(3, '0');

    // 添加随机后缀以确保文件名唯一性
    const randomSuffix = Math.random().toString(36).substring(2, 6);

    let timestamp = format
      .replace('YYYY', String(year))
      .replace('MM', month)
      .replace('DD', day)
      .replace('HH', hour)
      .replace('mm', minute)
      .replace('ss', second);

    // 只有当格式包含毫秒时才替换
    if (format.includes('SSS')) {
      timestamp = timestamp.replace('SSS', millisecond);
    }

    return `${timestamp}-${randomSuffix}`;
  }

  /**
   * 查找可以续写的现有会话文件
   */
  private findExistingSessionFile(
    logDir: string,
    prefix: string,
  ): string | undefined {
    try {
      const files = fs.readdirSync(logDir);
      const sessionFiles = files
        .filter((file) => file.startsWith(prefix) && file.endsWith('.log'))
        .map((file) => ({
          name: file,
          path: path.join(logDir, file),
          stats: fs.statSync(path.join(logDir, file)),
        }))
        .sort((a, b) => b.stats.mtime.getTime() - a.stats.mtime.getTime());

      // 检查最新的文件是否在合理的时间范围内（比如1小时内）
      if (sessionFiles.length > 0) {
        const latestFile = sessionFiles[0];
        const timeDiff = Date.now() - latestFile.stats.mtime.getTime();
        const oneHour = 60 * 60 * 1000;

        if (timeDiff < oneHour) {
          return latestFile.path;
        }
      }
    } catch (error) {
      // 忽略错误，创建新文件
    }

    return undefined;
  }

  /**
   * 写入会话标记
   */
  private writeSessionMarker(type: 'SESSION_START' | 'SESSION_END'): void {
    if (!this.logFilePath) return;

    const timestamp = new Date().toISOString();
    const marker = {
      timestamp,
      type,
      sessionId: this.getSessionId(),
      pid: process.pid,
      cwd: process.cwd(),
    };

    this.writeLogEntry(JSON.stringify(marker));
  }

  /**
   * 获取会话ID
   */
  private getSessionId(): string {
    return `${this.sessionStartTime.getTime()}-${process.pid}`;
  }

  /**
   * 写入日志条目
   */
  writeLogEntry(logData: string): void {
    if (
      !this.logFilePath ||
      !this.settings.enabled ||
      !this.settings.centralizedLogging
    ) {
      return;
    }

    try {
      // 确保每行都以换行符结尾
      const logLine = logData.endsWith('\n') ? logData : logData + '\n';
      fs.appendFileSync(this.logFilePath, logLine, 'utf-8');
    } catch (error) {
      console.warn('Failed to write to centralized telemetry log:', error);
    }
  }

  /**
   * 获取当前日志文件路径
   */
  getCurrentLogFile(): string | undefined {
    return this.logFilePath;
  }

  /**
   * 获取日志目录路径（公共方法）
   */
  getLogDirectoryPath(): string {
    return this.getLogDirectory();
  }

  /**
   * 清理旧日志文件
   */
  cleanupOldLogs(retentionDays: number = 30): void {
    try {
      const logDir = this.getLogDirectory();
      if (!fs.existsSync(logDir)) return;

      const files = fs.readdirSync(logDir);
      const cutoffTime = Date.now() - retentionDays * 24 * 60 * 60 * 1000;

      for (const file of files) {
        if (file.endsWith('.log')) {
          const filePath = path.join(logDir, file);
          const stats = fs.statSync(filePath);

          if (stats.mtime.getTime() < cutoffTime) {
            fs.unlinkSync(filePath);
            // 仅在调试模式下输出清理信息
            if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
              console.log(`Cleaned up old telemetry log: ${file}`);
            }
          }
        }
      }
    } catch (error) {
      // 仅在调试模式下输出警告
      if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
        console.warn('Failed to cleanup old telemetry logs:', error);
      }
    }
  }

  /**
   * 检查并管理存储空间
   */
  manageStorage(maxTotalSizeMB: number = 100): void {
    try {
      const logDir = this.getLogDirectory();
      if (!fs.existsSync(logDir)) return;

      const files = fs
        .readdirSync(logDir)
        .filter((file) => file.endsWith('.log'))
        .map((file) => {
          const filePath = path.join(logDir, file);
          const stats = fs.statSync(filePath);
          return {
            name: file,
            path: filePath,
            size: stats.size,
            mtime: stats.mtime.getTime(),
          };
        })
        .sort((a, b) => b.mtime - a.mtime); // 按修改时间降序排列

      // 计算总大小
      const totalSizeBytes = files.reduce((sum, file) => sum + file.size, 0);
      const totalSizeMB = totalSizeBytes / (1024 * 1024);

      if (totalSizeMB > maxTotalSizeMB) {
        // 删除最旧的文件直到总大小低于限制
        let currentSizeMB = totalSizeMB;
        const filesToDelete = [];

        for (
          let i = files.length - 1;
          i >= 0 && currentSizeMB > maxTotalSizeMB * 0.8;
          i--
        ) {
          const file = files[i];
          // 保护当前会话的日志文件
          if (file.path !== this.logFilePath) {
            filesToDelete.push(file);
            currentSizeMB -= file.size / (1024 * 1024);
          }
        }

        // 删除文件
        for (const file of filesToDelete) {
          try {
            fs.unlinkSync(file.path);
            if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
              console.log(
                `Deleted telemetry log for storage management: ${file.name}`,
              );
            }
          } catch (error) {
            // 忽略删除错误
          }
        }
      }
    } catch (error) {
      if (process.env.NODE_ENV === 'development' || process.env.DEBUG) {
        console.warn('Failed to manage telemetry storage:', error);
      }
    }
  }

  /**
   * 获取存储统计信息
   */
  getStorageStats(): {
    totalFiles: number;
    totalSizeMB: number;
    oldestFile?: string;
    newestFile?: string;
  } {
    try {
      const logDir = this.getLogDirectory();
      if (!fs.existsSync(logDir)) {
        return { totalFiles: 0, totalSizeMB: 0 };
      }

      const files = fs
        .readdirSync(logDir)
        .filter((file) => file.endsWith('.log'))
        .map((file) => {
          const filePath = path.join(logDir, file);
          const stats = fs.statSync(filePath);
          return {
            name: file,
            size: stats.size,
            mtime: stats.mtime.getTime(),
          };
        });

      if (files.length === 0) {
        return { totalFiles: 0, totalSizeMB: 0 };
      }

      const totalSizeBytes = files.reduce((sum, file) => sum + file.size, 0);
      const sortedByTime = files.sort((a, b) => a.mtime - b.mtime);

      return {
        totalFiles: files.length,
        totalSizeMB: totalSizeBytes / (1024 * 1024),
        oldestFile: sortedByTime[0]?.name,
        newestFile: sortedByTime[sortedByTime.length - 1]?.name,
      };
    } catch (error) {
      return { totalFiles: 0, totalSizeMB: 0 };
    }
  }

  /**
   * 结束会话
   */
  endSession(): void {
    this.writeSessionMarker('SESSION_END');
  }

  /**
   * 获取日志统计信息
   */
  getLogStats(): {
    currentLogFile?: string;
    logDirectory: string;
    sessionStartTime: Date;
    sessionId: string;
  } {
    return {
      currentLogFile: this.logFilePath,
      logDirectory: this.getLogDirectory(),
      sessionStartTime: this.sessionStartTime,
      sessionId: this.getSessionId(),
    };
  }
}
