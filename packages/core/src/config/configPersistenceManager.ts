/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * 配置持久化结果
 */
export interface PersistenceResult {
  /** 是否成功 */
  success: boolean;
  /** 写入的文件路径 */
  filePath?: string;
  /** 写入的内容 */
  content?: string;
  /** 错误信息 */
  error?: string;
  /** 需要用户手动执行的命令 */
  manualCommand?: string;
}

/**
 * Shell 配置文件信息
 */
interface ShellConfigFile {
  /** 文件路径 */
  path: string;
  /** 文件名 */
  name: string;
  /** 是否存在 */
  exists: boolean;
  /** 优先级（数字越小优先级越高） */
  priority: number;
}

/**
 * 跨平台配置持久化管理器
 */
export class ConfigPersistenceManager {
  /**
   * 获取当前平台的 Shell 配置文件列表
   */
  private static getShellConfigFiles(): ShellConfigFile[] {
    const homeDir = os.homedir();
    const isWindows = process.platform === 'win32';

    if (isWindows) {
      // Windows PowerShell 配置文件
      const profilePaths = [
        path.join(
          homeDir,
          'Documents',
          'PowerShell',
          'Microsoft.PowerShell_profile.ps1',
        ),
        path.join(
          homeDir,
          'Documents',
          'WindowsPowerShell',
          'Microsoft.PowerShell_profile.ps1',
        ),
      ];

      return profilePaths.map((filePath, index) => ({
        path: filePath,
        name: path.basename(filePath),
        exists: fs.existsSync(filePath),
        priority: index,
      }));
    } else {
      // Unix-like 系统的 Shell 配置文件
      const configFiles = [
        { name: '.zshrc', priority: 0 },
        { name: '.bashrc', priority: 1 },
        { name: '.bash_profile', priority: 2 },
        { name: '.profile', priority: 3 },
      ];

      return configFiles.map((config) => ({
        path: path.join(homeDir, config.name),
        name: config.name,
        exists: fs.existsSync(path.join(homeDir, config.name)),
        priority: config.priority,
      }));
    }
  }

  /**
   * 选择最佳的配置文件
   */
  private static selectBestConfigFile(): ShellConfigFile | null {
    const configFiles = this.getShellConfigFiles();

    // 优先选择已存在的文件，按优先级排序
    const existingFiles = configFiles.filter((file) => file.exists);
    if (existingFiles.length > 0) {
      return existingFiles.sort((a, b) => a.priority - b.priority)[0];
    }

    // 如果没有现有文件，选择优先级最高的
    return configFiles.sort((a, b) => a.priority - b.priority)[0] || null;
  }

  /**
   * 生成环境变量导出语句
   */
  private static generateExportStatements(
    envVars: Record<string, string>,
  ): string {
    const isWindows = process.platform === 'win32';
    const statements: string[] = [];

    if (isWindows) {
      // PowerShell 格式
      statements.push('# SII CLI Environment Variables');
      for (const [key, value] of Object.entries(envVars)) {
        statements.push(`$env:${key}="${value}"`);
      }
    } else {
      // Bash/Zsh 格式
      statements.push('# SII CLI Environment Variables');
      for (const [key, value] of Object.entries(envVars)) {
        statements.push(`export ${key}="${value}"`);
      }
    }

    return statements.join('\n') + '\n';
  }

  /**
   * 检查配置文件中是否已存在 SII 环境变量
   */
  private static checkExistingSIIConfig(filePath: string): boolean {
    if (!fs.existsSync(filePath)) {
      return false;
    }

    try {
      const content = fs.readFileSync(filePath, 'utf8');
      return (
        content.includes('SII_OPENAI_API_KEY') ||
        content.includes('SII CLI Environment Variables')
      );
    } catch {
      return false;
    }
  }

  /**
   * 持久化 SII 环境变量到配置文件
   */
  static async persistSIIEnvironmentVariables(
    envVars: Record<string, string>,
  ): Promise<PersistenceResult> {
    try {
      const configFile = this.selectBestConfigFile();

      if (!configFile) {
        return {
          success: false,
          error: '无法找到合适的配置文件',
          manualCommand: this.generateManualCommand(envVars),
        };
      }

      // 检查是否已存在配置
      const hasExistingConfig = this.checkExistingSIIConfig(configFile.path);

      // 生成导出语句
      const exportStatements = this.generateExportStatements(envVars);

      // 确保目录存在
      const configDir = path.dirname(configFile.path);
      if (!fs.existsSync(configDir)) {
        fs.mkdirSync(configDir, { recursive: true });
      }

      if (hasExistingConfig) {
        // 如果已存在配置，更新现有配置
        await this.updateExistingConfig(configFile.path, envVars);
      } else {
        // 追加新配置
        const separator = '\n\n';
        fs.appendFileSync(configFile.path, separator + exportStatements);
      }

      return {
        success: true,
        filePath: configFile.path,
        content: exportStatements,
        manualCommand: this.generateReloadCommand(configFile.path),
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        manualCommand: this.generateManualCommand(envVars),
      };
    }
  }

  /**
   * 更新现有配置文件中的 SII 环境变量
   */
  private static async updateExistingConfig(
    filePath: string,
    envVars: Record<string, string>,
  ): Promise<void> {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');

    // 找到 SII 配置的开始和结束位置
    let startIndex = -1;
    let endIndex = -1;

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('# SII CLI Environment Variables')) {
        startIndex = i;
      } else if (
        startIndex !== -1 &&
        (lines[i].trim() === '' || lines[i].startsWith('#'))
      ) {
        if (
          !lines[i].includes('SII_') &&
          !lines[i].includes('$env:SII_') &&
          !lines[i].includes('export SII_')
        ) {
          endIndex = i;
          break;
        }
      }
    }

    // 生成新的配置
    const newConfig = this.generateExportStatements(envVars)
      .split('\n')
      .filter((line) => line.trim() !== '');

    if (startIndex !== -1) {
      // 替换现有配置
      const beforeConfig = lines.slice(0, startIndex);
      const afterConfig = endIndex !== -1 ? lines.slice(endIndex) : [];
      const updatedLines = [...beforeConfig, ...newConfig, ...afterConfig];
      fs.writeFileSync(filePath, updatedLines.join('\n'));
    } else {
      // 追加新配置
      fs.appendFileSync(filePath, '\n\n' + newConfig.join('\n') + '\n');
    }
  }

  /**
   * 生成手动配置命令
   */
  private static generateManualCommand(
    envVars: Record<string, string>,
  ): string {
    const isWindows = process.platform === 'win32';
    const statements: string[] = [];

    if (isWindows) {
      for (const [key, value] of Object.entries(envVars)) {
        statements.push(`$env:${key}="${value}"`);
      }
    } else {
      for (const [key, value] of Object.entries(envVars)) {
        statements.push(`export ${key}="${value}"`);
      }
    }

    return statements.join('\n');
  }

  /**
   * 生成重新加载配置的命令
   */
  private static generateReloadCommand(configFilePath: string): string {
    const isWindows = process.platform === 'win32';

    if (isWindows) {
      return `. ${configFilePath}`;
    } else {
      return `source ${configFilePath}`;
    }
  }

  /**
   * 自动刷新环境变量配置
   */
  static async autoRefreshEnvironment(configFilePath: string): Promise<{
    success: boolean;
    method: string;
    error?: string;
  }> {
    const isWindows = process.platform === 'win32';

    try {
      if (isWindows) {
        // Windows PowerShell 自动刷新
        const { spawn } = await import('child_process');
        return new Promise((resolve) => {
          const powershell = spawn(
            'powershell',
            ['-Command', `. "${configFilePath}"`],
            {
              stdio: 'pipe',
              shell: true,
            },
          );

          powershell.on('close', (code) => {
            if (code === 0) {
              resolve({
                success: true,
                method: 'PowerShell 自动重新加载',
              });
            } else {
              resolve({
                success: false,
                method: 'PowerShell 自动重新加载',
                error: `PowerShell 退出码: ${code}`,
              });
            }
          });

          powershell.on('error', (error) => {
            resolve({
              success: false,
              method: 'PowerShell 自动重新加载',
              error: error.message,
            });
          });
        });
      } else {
        // Unix-like 系统自动刷新
        const { spawn } = await import('child_process');
        const shell = process.env.SHELL || '/bin/bash';

        return new Promise((resolve) => {
          const shellProcess = spawn(
            shell,
            ['-c', `source "${configFilePath}"`],
            {
              stdio: 'pipe',
            },
          );

          shellProcess.on('close', (code) => {
            if (code === 0) {
              resolve({
                success: true,
                method: `${shell} 自动重新加载`,
              });
            } else {
              resolve({
                success: false,
                method: `${shell} 自动重新加载`,
                error: `Shell 退出码: ${code}`,
              });
            }
          });

          shellProcess.on('error', (error) => {
            resolve({
              success: false,
              method: `${shell} 自动重新加载`,
              error: error.message,
            });
          });
        });
      }
    } catch (error) {
      return {
        success: false,
        method: '自动刷新',
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * 获取配置持久化指导信息
   */
  static getPersistenceGuide(): string {
    const isWindows = process.platform === 'win32';
    const configFile = this.selectBestConfigFile();

    let guide = '🔧 配置持久化指导\n\n';

    if (configFile) {
      guide += `SII CLI 将尝试将环境变量写入到：\n`;
      guide += `📁 ${configFile.path}\n\n`;

      if (isWindows) {
        guide += '如果自动写入失败，请手动执行以下步骤：\n';
        guide += '1. 打开 PowerShell\n';
        guide += '2. 运行以下命令创建配置文件（如果不存在）：\n';
        guide += `   New-Item -Path "${configFile.path}" -ItemType File -Force\n`;
        guide += '3. 将环境变量添加到配置文件中\n';
        guide += '4. 重启 PowerShell 或运行重新加载命令\n';
      } else {
        guide += '如果自动写入失败，请手动执行以下步骤：\n';
        guide += '1. 打开终端\n';
        guide += '2. 编辑配置文件：\n';
        guide += `   nano ${configFile.path}\n`;
        guide += '3. 将环境变量添加到文件末尾\n';
        guide += '4. 保存文件并运行重新加载命令：\n';
        guide += `   source ${configFile.path}\n`;
      }
    } else {
      guide += '⚠️ 无法自动检测配置文件，请手动设置环境变量。\n';
    }

    return guide;
  }
}
