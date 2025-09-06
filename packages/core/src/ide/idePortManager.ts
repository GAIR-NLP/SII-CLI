/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as net from 'net';
import { GlobalConfigManager } from '../config/globalConfigManager.js';

/**
 * IDE 端口管理器
 * 提供全局和项目级的 IDE 端口配置管理
 */

/**
 * IDE 端口配置结果
 */
export interface IdePortResult {
  /** 端口号 */
  port: number;
  /** 配置来源 */
  source: 'project' | 'global' | 'environment' | 'none';
  /** 配置文件路径（如果来自文件） */
  filePath?: string;
}

/**
 * IDE 服务状态
 */
export interface IdeServiceStatus {
  /** 端口配置 */
  config: IdePortResult;
  /** 端口是否可连接 */
  reachable: boolean;
  /** 状态描述 */
  status: 'running' | 'configured_but_not_running' | 'not_configured';
  /** 详细信息 */
  message: string;
}

/**
 * IDE 端口管理器
 */
export class IdePortManager {
  private static readonly PORT_FILE_NAME = 'ide-port';
  private static readonly ENV_VAR_NAME = 'GEMINI_CLI_IDE_SERVER_PORT';

  /**
   * 获取 IDE 端口配置
   * 优先级：项目配置 > 全局配置 > 环境变量
   * @param projectRoot 项目根目录（可选）
   * @returns IDE 端口配置结果
   */
  static getIdePort(projectRoot?: string): IdePortResult {
    // 1. 尝试从项目配置读取
    const configFiles = GlobalConfigManager.findConfigFiles(this.PORT_FILE_NAME, projectRoot);
    
    for (const config of configFiles) {
      if (config.exists && config.content) {
        const port = parseInt(config.content.trim(), 10);
        if (!isNaN(port) && port > 0) {
          return {
            port,
            source: config.level,
            filePath: config.path,
          };
        }
      }
    }

    // 2. 尝试从环境变量读取
    const envPort = process.env[this.ENV_VAR_NAME];
    if (envPort) {
      const port = parseInt(envPort, 10);
      if (!isNaN(port) && port > 0) {
        return {
          port,
          source: 'environment',
        };
      }
    }

    // 3. 没有找到有效配置
    return {
      port: 0,
      source: 'none',
    };
  }

  /**
   * 设置 IDE 端口配置
   * @param port 端口号
   * @param level 配置级别（默认为全局）
   * @param projectRoot 项目根目录（当 level 为 'project' 时需要）
   * @returns 写入的文件路径
   */
  static setIdePort(
    port: number,
    level: 'global' | 'project' = 'global',
    projectRoot?: string
  ): string {
    if (port <= 0 || port > 65535) {
      throw new Error(`Invalid port number: ${port}. Port must be between 1 and 65535.`);
    }

    return GlobalConfigManager.writeConfigFile(
      this.PORT_FILE_NAME,
      port.toString(),
      { level, projectRoot, autoCreateDir: true }
    );
  }

  /**
   * 删除 IDE 端口配置
   * @param level 配置级别
   * @param projectRoot 项目根目录（当 level 为 'project' 时需要）
   * @returns 是否成功删除
   */
  static deleteIdePort(level: 'global' | 'project', projectRoot?: string): boolean {
    return GlobalConfigManager.deleteConfigFile(this.PORT_FILE_NAME, level, projectRoot);
  }

  /**
   * 获取所有可用的 IDE 端口配置
   * @param projectRoot 项目根目录（可选）
   * @returns 所有配置的详细信息
   */
  static getAllIdePortConfigs(projectRoot?: string): {
    project?: IdePortResult;
    global?: IdePortResult;
    environment?: IdePortResult;
    effective: IdePortResult;
  } {
    const result: any = {};

    // 检查项目配置
    const projectPath = GlobalConfigManager.getProjectConfigPath(this.PORT_FILE_NAME, projectRoot);
    const projectContent = GlobalConfigManager.getConfigContent(this.PORT_FILE_NAME, projectRoot);
    if (projectContent) {
      const port = parseInt(projectContent.trim(), 10);
      if (!isNaN(port) && port > 0) {
        result.project = {
          port,
          source: 'project' as const,
          filePath: projectPath,
        };
      }
    }

    // 检查全局配置
    const globalPath = GlobalConfigManager.getGlobalConfigPath(this.PORT_FILE_NAME);
    const globalContent = GlobalConfigManager.getConfigContent(this.PORT_FILE_NAME);
    if (globalContent && !result.project) { // 只有在没有项目配置时才显示全局配置
      const port = parseInt(globalContent.trim(), 10);
      if (!isNaN(port) && port > 0) {
        result.global = {
          port,
          source: 'global' as const,
          filePath: globalPath,
        };
      }
    }

    // 检查环境变量
    const envPort = process.env[this.ENV_VAR_NAME];
    if (envPort && !result.project && !result.global) { // 只有在没有文件配置时才显示环境变量
      const port = parseInt(envPort, 10);
      if (!isNaN(port) && port > 0) {
        result.environment = {
          port,
          source: 'environment' as const,
        };
      }
    }

    // 获取有效配置
    result.effective = this.getIdePort(projectRoot);

    return result;
  }

  /**
   * 迁移项目 IDE 端口配置到全局配置
   * @param projectRoot 项目根目录（可选）
   * @param deleteOriginal 是否删除原始项目配置文件
   * @returns 迁移结果
   */
  static migrateToGlobal(
    projectRoot?: string,
    deleteOriginal: boolean = false
  ): { success: boolean; globalPath?: string; error?: string } {
    return GlobalConfigManager.migrateToGlobal(this.PORT_FILE_NAME, projectRoot, deleteOriginal);
  }

  /**
   * 检查端口是否可连接
   * @param port 端口号
   * @param host 主机地址
   * @param timeout 超时时间（毫秒）
   * @returns Promise<boolean> 端口是否可连接
   */
  static async checkPortReachable(port: number, host: string = '127.0.0.1', timeout: number = 3000): Promise<boolean> {
    return new Promise((resolve) => {
      const socket = new net.Socket();
      let resolved = false;

      const onError = () => {
        if (!resolved) {
          resolved = true;
          socket.destroy();
          resolve(false);
        }
      };

      const onConnect = () => {
        if (!resolved) {
          resolved = true;
          socket.end();
          resolve(true);
        }
      };

      socket.setTimeout(timeout);
      socket.on('error', onError);
      socket.on('timeout', onError);
      socket.on('connect', onConnect);
      
      socket.connect(port, host);
    });
  }

  /**
   * 获取IDE服务完整状态
   * @param projectRoot 项目根目录（可选）
   * @returns IDE服务状态
   */
  static async getIdeServiceStatus(projectRoot?: string): Promise<IdeServiceStatus> {
    const config = this.getIdePort(projectRoot);
    
    if (config.source === 'none') {
      return {
        config,
        reachable: false,
        status: 'not_configured',
        message: 'No IDE port configuration found. Please ensure VSCode IDE companion is installed and running.'
      };
    }

    const reachable = await this.checkPortReachable(config.port);
    
    if (reachable) {
      return {
        config,
        reachable: true,
        status: 'running',
        message: `IDE service is running on port ${config.port} (${config.source} configuration)`
      };
    } else {
      return {
        config,
        reachable: false,
        status: 'configured_but_not_running',
        message: `IDE port ${config.port} is configured (${config.source}) but service is not responding. Please start VSCode IDE companion.`
      };
    }
  }

  /**
   * 验证端口号是否有效
   * @param port 端口号
   * @returns 验证结果
   */
  static validatePort(port: number): { valid: boolean; message?: string } {
    if (!Number.isInteger(port)) {
      return { valid: false, message: 'Port must be an integer' };
    }

    if (port <= 0) {
      return { valid: false, message: 'Port must be greater than 0' };
    }

    if (port > 65535) {
      return { valid: false, message: 'Port must be less than or equal to 65535' };
    }

    if (port < 1024) {
      return { valid: false, message: 'Port should be greater than 1024 to avoid system ports' };
    }

    // 推荐的安全端口范围
    if (port >= 30000 && port <= 39999) {
      return { valid: true, message: 'Using recommended safe port range (30000-39999)' };
    }

    return { valid: true };
  }

  /**
   * 获取推荐的端口范围
   * @returns 推荐端口范围信息
   */
  static getRecommendedPortRange(): { start: number; end: number; description: string } {
    return {
      start: 30000,
      end: 39999,
      description: 'Safe port range for IDE server communication',
    };
  }

  /**
   * 检查端口是否在推荐范围内
   * @param port 端口号
   * @returns 是否在推荐范围内
   */
  static isInRecommendedRange(port: number): boolean {
    const range = this.getRecommendedPortRange();
    return port >= range.start && port <= range.end;
  }

  /**
   * 诊断IDE连接问题
   * @param projectRoot 项目根目录（可选）
   * @returns 诊断结果和建议
   */
  static async diagnoseConnection(projectRoot?: string): Promise<{
    issues: string[];
    suggestions: string[];
    serviceStatus: IdeServiceStatus;
  }> {
    const serviceStatus = await this.getIdeServiceStatus(projectRoot);
    const issues: string[] = [];
    const suggestions: string[] = [];

    if (serviceStatus.status === 'not_configured') {
      issues.push('No IDE port configuration found');
      suggestions.push('Install and activate the VSCode IDE companion extension');
      suggestions.push('Ensure VSCode is running with the extension enabled');
    } else if (serviceStatus.status === 'configured_but_not_running') {
      issues.push(`IDE service configured on port ${serviceStatus.config.port} but not responding`);
      suggestions.push('Start or restart VSCode with the IDE companion extension');
      suggestions.push('Check if another process is using the configured port');
      suggestions.push('Verify the extension is properly installed and activated');
      
      // 端口验证
      const validation = this.validatePort(serviceStatus.config.port);
      if (!validation.valid && validation.message) {
        issues.push(`Port configuration issue: ${validation.message}`);
        if (serviceStatus.config.port < 1024) {
          suggestions.push('Use a port number above 1024 to avoid system port conflicts');
        }
        if (!this.isInRecommendedRange(serviceStatus.config.port)) {
          const range = this.getRecommendedPortRange();
          suggestions.push(`Consider using a port in the recommended range: ${range.start}-${range.end}`);
        }
      }
    }

    return {
      issues,
      suggestions,
      serviceStatus
    };
  }

  /**
   * 生成配置状态报告
   * @param projectRoot 项目根目录（可选）
   * @returns 配置状态报告
   */
  static async generateStatusReport(projectRoot?: string): Promise<string> {
    const serviceStatus = await this.getIdeServiceStatus(projectRoot);
    const configs = this.getAllIdePortConfigs(projectRoot);
    const lines: string[] = [];

    lines.push('=== IDE Service Status ===');
    lines.push('');

    // 服务状态
    if (serviceStatus.status === 'running') {
      lines.push('✅ IDE service is running');
      lines.push(`   ${serviceStatus.message}`);
    } else if (serviceStatus.status === 'configured_but_not_running') {
      lines.push('⚠️  IDE service configured but not running');
      lines.push(`   ${serviceStatus.message}`);
    } else {
      lines.push('❌ IDE service not configured');
      lines.push(`   ${serviceStatus.message}`);
    }

    lines.push('');
    lines.push('=== Configuration Details ===');

    if (configs.effective.source !== 'none') {
      const validation = this.validatePort(configs.effective.port);
      if (validation.message) {
        const icon = validation.valid ? '✅' : '⚠️';
        lines.push(`   ${icon} ${validation.message}`);
      }
    }

    lines.push('');
    lines.push('Configuration hierarchy (highest priority first):');
    lines.push(`  1. Project: ${configs.project ? `Port ${configs.project.port}` : 'Not configured'}`);
    lines.push(`  2. Global:  ${configs.global ? `Port ${configs.global.port}` : 'Not configured'}`);
    lines.push(`  3. Environment: ${configs.environment ? `Port ${configs.environment.port}` : 'Not configured'}`);

    if (serviceStatus.status !== 'running') {
      lines.push('');
      lines.push('💡 Troubleshooting:');
      if (serviceStatus.status === 'not_configured') {
        lines.push('  - Install and activate the VSCode IDE companion extension');
        lines.push('  - Ensure VSCode is running with the extension enabled');
      } else {
        lines.push('  - Start or restart VSCode with the IDE companion extension');
        lines.push('  - Check if another process is using the configured port');
        lines.push('  - Verify the extension is properly installed and activated');
      }
    }

    return lines.join('\n');
  }
}
