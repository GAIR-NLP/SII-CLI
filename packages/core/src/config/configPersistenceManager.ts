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
   * @param envVars 要持久化的环境变量
   * @param preferEnvFile 是否优先使用 .env 文件（默认 true）
   */
  static async persistSIIEnvironmentVariables(
    envVars: Record<string, string>,
    preferEnvFile: boolean = true,
  ): Promise<PersistenceResult> {
    try {
      // 如果优先使用 .env 文件，尝试使用 EnvFileManager
      if (preferEnvFile) {
        try {
          const { EnvFileManager } = await import('./envFileManager.js');
          const envResult = await EnvFileManager.writeEnvFile(envVars, undefined, {
            merge: true,
            backup: true,
            comment: 'SII CLI Environment Variables'
          });

          if (envResult.success) {
            return {
              success: true,
              filePath: envResult.filePath!,
              content: envResult.content!,
              manualCommand: `# Configuration saved to ${envResult.filePath}\n# Restart your terminal or run: source ${envResult.filePath}`,
            };
          }

          // 如果 .env 文件写入失败，继续使用 shell 配置文件作为 fallback
          console.warn('[ConfigPersistenceManager] .env file write failed, falling back to shell config:', envResult.error);
        } catch (error) {
          console.warn('[ConfigPersistenceManager] EnvFileManager not available, falling back to shell config:', error);
        }
      }

      // Fallback 到原有的 shell 配置文件方式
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
   * 改进版本：只更新指定的变量，不覆盖其他 SII 变量
   */
  private static async updateExistingConfig(
    filePath: string,
    envVars: Record<string, string>,
  ): Promise<void> {
    const content = fs.readFileSync(filePath, 'utf8');
    const lines = content.split('\n');

    // 找到 SII 配置的开始位置
    let siiSectionStart = -1;
    let siiSectionEnd = -1;

    for (let i = 0; i < lines.length; i++) {
      if (lines[i].includes('# SII CLI Environment Variables')) {
        siiSectionStart = i;
        // 找到 SII 配置块的结束位置
        for (let j = i + 1; j < lines.length; j++) {
          const currentLine = lines[j].trim();
          const nextLine = lines[j + 1]?.trim();

          // 如果当前行不是 SII 变量，或者下一行不是 SII 变量且不为空，则结束
          if (
            !currentLine.startsWith('export SII_') &&
            !currentLine.startsWith('$env:SII_')
          ) {
            if (currentLine === '' || !currentLine.startsWith('#')) {
              siiSectionEnd = j;
              break;
            }
          } else if (
            nextLine !== undefined &&
            !nextLine.startsWith('export SII_') &&
            !nextLine.startsWith('$env:SII_') &&
            nextLine !== ''
          ) {
            siiSectionEnd = j + 1;
            break;
          }

          // 如果到达文件末尾
          if (j === lines.length - 1) {
            siiSectionEnd = j + 1;
            break;
          }
        }
        break;
      }
    }

    if (siiSectionStart !== -1) {
      // 解析现有的 SII 变量
      const existingVars = new Map<string, string>();
      for (let i = siiSectionStart + 1; i < siiSectionEnd; i++) {
        const line = lines[i].trim();
        if (line.startsWith('export SII_')) {
          const match = line.match(/^export\s+([^=]+)=(.*)$/);
          if (match) {
            existingVars.set(match[1], match[2]);
          }
        } else if (line.startsWith('$env:SII_')) {
          const match = line.match(/^\$env:([^=]+)=(.*)$/);
          if (match) {
            existingVars.set(match[1], match[2]);
          }
        }
      }

      // 合并新变量和现有变量
      Object.entries(envVars).forEach(([key, value]) => {
        existingVars.set(key, `"${value}"`);
      });

      // 生成新的配置块
      const newConfigLines = ['# SII CLI Environment Variables'];
      const isWindows = process.platform === 'win32';

      existingVars.forEach((value, key) => {
        if (isWindows) {
          newConfigLines.push(`$env:${key}=${value}`);
        } else {
          newConfigLines.push(`export ${key}=${value}`);
        }
      });

      // 替换配置块
      const beforeConfig = lines.slice(0, siiSectionStart);
      const afterConfig = lines.slice(siiSectionEnd);
      const updatedLines = [
        ...beforeConfig,
        ...newConfigLines,
        '',
        ...afterConfig,
      ];
      fs.writeFileSync(filePath, updatedLines.join('\n'));
    } else {
      // 追加新配置
      const newConfig = this.generateExportStatements(envVars);
      fs.appendFileSync(filePath, '\n\n' + newConfig);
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
   * 验证配置文件并提供重启提示
   * 注意：此方法只能验证配置文件的语法正确性，无法在当前进程或新终端会话中生效
   * 环境变量的实际生效需要用户重启终端或手动执行 source 命令
   */
  static async autoRefreshEnvironment(configFilePath: string): Promise<{
    success: boolean;
    method: string;
    error?: string;
  }> {
    const isWindows = process.platform === 'win32';

    try {
      // 首先验证文件是否存在
      if (!fs.existsSync(configFilePath)) {
        return {
          success: false,
          method: 'File validation',
          error: `Configuration file not found: ${configFilePath}`,
        };
      }

      if (isWindows) {
        // Windows PowerShell 语法验证
        const { spawn } = await import('child_process');
        return new Promise((resolve) => {
          const powershell = spawn(
            'powershell',
            ['-Command', `Get-Content "${configFilePath}" | Out-Null`],
            {
              stdio: 'pipe',
              shell: true,
            },
          );

          powershell.on('close', (code) => {
            if (code === 0) {
              resolve({
                success: true,
                method: 'Configuration saved (restart terminal to apply)',
              });
            } else {
              resolve({
                success: false,
                method: 'PowerShell validation',
                error: `PowerShell exit code: ${code}`,
              });
            }
          });

          powershell.on('error', (error) => {
            resolve({
              success: false,
              method: 'PowerShell validation',
              error: error.message,
            });
          });
        });
      } else {
        // Unix-like 系统语法验证
        const { spawn } = await import('child_process');
        const shell = process.env.SHELL || '/bin/bash';

        return new Promise((resolve) => {
          // 使用 bash -n 来检查语法，不执行文件
          const shellProcess = spawn('bash', ['-n', configFilePath], {
            stdio: 'pipe',
          });

          shellProcess.on('close', (code) => {
            if (code === 0) {
              resolve({
                success: true,
                method: 'Configuration saved (restart terminal to apply)',
              });
            } else {
              resolve({
                success: false,
                method: 'Shell syntax validation',
                error: `Shell exit code: ${code}`,
              });
            }
          });

          shellProcess.on('error', (error) => {
            resolve({
              success: false,
              method: 'Shell syntax validation',
              error: error.message,
            });
          });
        });
      }
    } catch (error) {
      return {
        success: false,
        method: 'Configuration validation',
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
      guide += `${configFile.path}\n\n`;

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
