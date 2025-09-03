/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as dotenv from 'dotenv';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * .env 文件管理结果
 */
export interface EnvFileResult {
  /** 是否成功 */
  success: boolean;
  /** 文件路径 */
  filePath?: string;
  /** 写入的内容 */
  content?: string;
  /** 错误信息 */
  error?: string;
  /** 备份文件路径（如果创建了备份） */
  backupPath?: string;
}

/**
 * 环境变量迁移结果
 */
export interface EnvMigrationResult {
  /** 是否成功 */
  success: boolean;
  /** 迁移的变量数量 */
  migratedCount: number;
  /** 迁移的变量列表 */
  migratedVars: string[];
  /** 源文件路径 */
  sourceFile?: string;
  /** 目标文件路径 */
  targetFile?: string;
  /** 错误信息 */
  error?: string;
  /** 备份信息 */
  backup?: {
    created: boolean;
    path?: string;
  };
}

/**
 * .env 文件位置选项
 */
export enum EnvFileLocation {
  /** 项目根目录 */
  PROJECT_ROOT = 'project_root',
  /** 用户主目录 */
  USER_HOME = 'user_home',
  /** GEMINI_DIR 目录 */
  GEMINI_DIR = 'gemini_dir',
  /** 自动选择最佳位置 */
  AUTO = 'auto'
}

/**
 * .env 文件管理器
 * 提供统一的 .env 文件操作接口，支持 SII 环境变量的管理
 */
export class EnvFileManager {
  /** GEMINI_DIR 常量 */
  private static readonly GEMINI_DIR = '.sii';
  
  /** SII 环境变量前缀 */
  private static readonly SII_PREFIX = 'SII_';

  /**
   * 查找最佳的 .env 文件位置
   */
  static findBestEnvFilePath(startDir?: string): string {
    const workingDir = startDir || process.cwd();

    // 新的层级策略：项目配置 > 全局配置 > 默认值
    // 1. 项目级配置：./.sii/.env (当前工作目录)
    // 2. 全局配置：~/.sii/.env (用户主目录)

    const candidates = [
      path.join(workingDir, this.GEMINI_DIR, '.env'),  // 项目级
      this.getGlobalEnvFilePath()                       // 全局级
    ];

    // 返回第一个存在的文件，如果都不存在则返回全局配置路径
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }

    return this.getGlobalEnvFilePath(); // 默认返回全局配置路径
  }

  /**
   * 获取全局 .env 文件路径（跨平台）
   */
  static getGlobalEnvFilePath(): string {
    return path.join(os.homedir(), this.GEMINI_DIR, '.env');
  }

  /**
   * 获取项目级 .env 文件路径
   */
  static getProjectEnvFilePath(projectDir?: string): string {
    const workingDir = projectDir || process.cwd();
    return path.join(workingDir, this.GEMINI_DIR, '.env');
  }

  /**
   * 读取 .env 文件内容
   */
  static readEnvFile(filePath: string): Record<string, string> {
    try {
      if (!fs.existsSync(filePath)) {
        return {};
      }

      const content = fs.readFileSync(filePath, 'utf8');
      return dotenv.parse(content);
    } catch (error) {
      console.warn(`[EnvFileManager] Failed to read .env file ${filePath}:`, error);
      return {};
    }
  }

  /**
   * 写入环境变量到 .env 文件
   * @param envVars 要写入的环境变量
   * @param filePath 目标文件路径（可选，默认使用全局配置路径）
   * @param options 写入选项
   * @param options.merge 是否与现有变量合并（默认 true）
   * @param options.backup 是否创建备份（默认 true）
   * @param options.comment 文件注释
   * @param options.reloadProcess 是否立即重新加载到 process.env（默认 true）
   * @param options.useGlobal 是否使用全局配置路径（默认 true）
   */
  static async writeEnvFile(
    envVars: Record<string, string>,
    filePath?: string,
    options: {
      merge?: boolean;
      backup?: boolean;
      comment?: string;
      reloadProcess?: boolean;
      useGlobal?: boolean;
    } = {}
  ): Promise<EnvFileResult> {
    try {
      const { merge = true, backup = true, comment, reloadProcess = true, useGlobal = true } = options;

      // 确定目标路径：优先使用指定路径，否则根据 useGlobal 选择全局或项目路径
      let targetPath: string;
      if (filePath) {
        targetPath = filePath;
      } else if (useGlobal) {
        targetPath = this.getGlobalEnvFilePath();
      } else {
        targetPath = this.getProjectEnvFilePath();
      }

      // 确保目录存在
      const dir = path.dirname(targetPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      let existingVars: Record<string, string> = {};
      let backupPath: string | undefined;

      // 如果文件存在且需要合并
      if (fs.existsSync(targetPath)) {
        existingVars = this.readEnvFile(targetPath);

        // 创建备份
        if (backup) {
          backupPath = `${targetPath}.backup.${Date.now()}`;
          fs.copyFileSync(targetPath, backupPath);
        }
      }

      // 合并环境变量
      const finalVars = merge ? { ...existingVars, ...envVars } : envVars;

      // 生成文件内容
      const content = this.generateEnvFileContent(finalVars, comment);

      // 写入文件
      fs.writeFileSync(targetPath, content, 'utf8');

      // 立即重新加载到当前进程环境变量（实现即时生效）
      if (reloadProcess) {
        Object.entries(envVars).forEach(([key, value]) => {
          process.env[key] = value;
        });
      }

      return {
        success: true,
        filePath: targetPath,
        content,
        backupPath
      };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * 生成 .env 文件内容
   */
  private static generateEnvFileContent(
    envVars: Record<string, string>,
    comment?: string
  ): string {
    const lines: string[] = [];

    if (comment) {
      lines.push(`# ${comment}`);
      lines.push(`# Generated on ${new Date().toISOString()}`);
      lines.push('');
    }

    // 按键名排序，SII_ 前缀的变量放在前面
    const sortedKeys = Object.keys(envVars).sort((a, b) => {
      const aIsSII = a.startsWith(this.SII_PREFIX);
      const bIsSII = b.startsWith(this.SII_PREFIX);
      
      if (aIsSII && !bIsSII) return -1;
      if (!aIsSII && bIsSII) return 1;
      return a.localeCompare(b);
    });

    let currentSection = '';
    for (const key of sortedKeys) {
      const value = envVars[key];
      const section = key.startsWith(this.SII_PREFIX) ? 'SII' : 'OTHER';
      
      if (section !== currentSection) {
        if (currentSection !== '') lines.push('');
        lines.push(`# ${section} Configuration`);
        currentSection = section;
      }
      
      lines.push(`${key}="${value}"`);
    }

    return lines.join('\n') + '\n';
  }

  /**
   * 从 shell 配置文件迁移 SII 环境变量到 .env 文件
   */
  static async migrateFromShellConfig(
    targetEnvFile?: string
  ): Promise<EnvMigrationResult> {
    try {
      // 这里需要与 ConfigPersistenceManager 协作
      // 检测现有的 shell 配置文件中的 SII 环境变量
      const { ConfigPersistenceManager } = await import('./configPersistenceManager.js');
      
      // 检查是否存在 shell 配置中的 SII 变量
      // 暂时跳过这个检查，直接返回失败让调用者处理
      const hasShellConfig = false;
      
      if (!hasShellConfig) {
        return {
          success: false,
          migratedCount: 0,
          migratedVars: [],
          error: '未找到需要迁移的 shell 配置'
        };
      }

      // 获取当前的 SII 环境变量（从进程环境中）
      const siiVars: Record<string, string> = {};
      for (const [key, value] of Object.entries(process.env)) {
        if (key.startsWith(this.SII_PREFIX) && value) {
          siiVars[key] = value;
        }
      }

      if (Object.keys(siiVars).length === 0) {
        return {
          success: false,
          migratedCount: 0,
          migratedVars: [],
          error: '未找到有效的 SII 环境变量'
        };
      }

      // 写入到 .env 文件
      const result = await this.writeEnvFile(
        siiVars,
        targetEnvFile,
        {
          merge: true,
          backup: true,
          comment: 'SII CLI Environment Variables (migrated from shell config)'
        }
      );

      if (!result.success) {
        return {
          success: false,
          migratedCount: 0,
          migratedVars: [],
          error: result.error
        };
      }

      return {
        success: true,
        migratedCount: Object.keys(siiVars).length,
        migratedVars: Object.keys(siiVars),
        targetFile: result.filePath,
        backup: {
          created: !!result.backupPath,
          path: result.backupPath
        }
      };
    } catch (error) {
      return {
        success: false,
        migratedCount: 0,
        migratedVars: [],
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * 获取所有 SII 环境变量（层级合并：项目 > 全局 > 进程环境）
   */
  static getSIIEnvironmentVariables(envFilePath?: string): Record<string, string> {
    // 如果指定了特定路径，使用该路径
    if (envFilePath) {
      const fileVars = this.readEnvFile(envFilePath);
      return this.mergeSIIVariables(fileVars, process.env);
    }

    // 否则使用层级合并策略
    return this.getMergedSIIVariables();
  }

  /**
   * 层级合并所有 SII 环境变量
   * 优先级：项目配置 > 全局配置 > 进程环境变量 > 默认值
   */
  static getMergedSIIVariables(): Record<string, string> {
    const result: Record<string, string> = {};

    // 1. 首先加载全局配置
    const globalEnvPath = this.getGlobalEnvFilePath();
    const globalVars = this.readEnvFile(globalEnvPath);
    Object.assign(result, this.filterSIIVariables(globalVars));

    // 2. 然后加载项目配置（覆盖全局配置）
    const projectEnvPath = this.getProjectEnvFilePath();
    const projectVars = this.readEnvFile(projectEnvPath);
    Object.assign(result, this.filterSIIVariables(projectVars));

    // 3. 最后加载进程环境变量（最高优先级）
    const processVars = this.filterSIIVariables(process.env);
    Object.assign(result, processVars);

    return result;
  }

  /**
   * 过滤出 SII 前缀的环境变量
   */
  private static filterSIIVariables(vars: Record<string, string | undefined>): Record<string, string> {
    const result: Record<string, string> = {};
    for (const [key, value] of Object.entries(vars)) {
      if (key.startsWith(this.SII_PREFIX) && value) {
        result[key] = value;
      }
    }
    return result;
  }

  /**
   * 合并文件变量和进程环境变量
   */
  private static mergeSIIVariables(
    fileVars: Record<string, string>,
    processEnv: Record<string, string | undefined>
  ): Record<string, string> {
    const result: Record<string, string> = {};

    // 先添加文件中的 SII 变量
    Object.assign(result, this.filterSIIVariables(fileVars));

    // 进程环境变量覆盖文件变量
    Object.assign(result, this.filterSIIVariables(processEnv));

    return result;
  }

  /**
   * 验证 .env 文件的语法
   */
  static validateEnvFile(filePath: string): { valid: boolean; errors: string[] } {
    try {
      if (!fs.existsSync(filePath)) {
        return { valid: false, errors: ['文件不存在'] };
      }

      const content = fs.readFileSync(filePath, 'utf8');
      dotenv.parse(content); // 这会抛出异常如果语法错误

      return { valid: true, errors: [] };
    } catch (error) {
      return {
        valid: false,
        errors: [error instanceof Error ? error.message : String(error)]
      };
    }
  }

  /**
   * 检测现有配置并提供迁移建议
   */
  static detectExistingConfigurations(): {
    hasGlobalConfig: boolean;
    hasProjectConfig: boolean;
    hasLegacyConfig: boolean;
    migrationNeeded: boolean;
    recommendations: string[];
  } {
    const globalPath = this.getGlobalEnvFilePath();
    const projectPath = this.getProjectEnvFilePath();
    const legacyPath = path.join(process.cwd(), '.env'); // 旧的根目录 .env

    const hasGlobalConfig = fs.existsSync(globalPath);
    const hasProjectConfig = fs.existsSync(projectPath);
    const hasLegacyConfig = fs.existsSync(legacyPath);

    const recommendations: string[] = [];
    let migrationNeeded = false;

    if (hasLegacyConfig && !hasGlobalConfig) {
      migrationNeeded = true;
      recommendations.push('检测到根目录的 .env 文件，建议迁移到全局配置 ~/.sii/.env');
    }

    if (!hasGlobalConfig && !hasProjectConfig) {
      recommendations.push('未检测到任何配置文件，首次登录时将创建全局配置');
    }

    if (hasProjectConfig && hasGlobalConfig) {
      recommendations.push('检测到项目和全局配置，项目配置将覆盖全局配置');
    }

    return {
      hasGlobalConfig,
      hasProjectConfig,
      hasLegacyConfig,
      migrationNeeded,
      recommendations
    };
  }

  /**
   * 迁移现有配置到全局配置
   */
  static async migrateToGlobalConfig(): Promise<{
    success: boolean;
    migratedFrom?: string;
    migratedTo?: string;
    migratedVars?: string[];
    error?: string;
  }> {
    try {
      const detection = this.detectExistingConfigurations();

      if (!detection.migrationNeeded) {
        return {
          success: false,
          error: '无需迁移，全局配置已存在或无旧配置'
        };
      }

      // 查找需要迁移的源文件
      const legacyPath = path.join(process.cwd(), '.env');
      const projectPath = this.getProjectEnvFilePath();

      let sourcePath: string | undefined;
      if (fs.existsSync(legacyPath)) {
        sourcePath = legacyPath;
      } else if (fs.existsSync(projectPath)) {
        sourcePath = projectPath;
      }

      if (!sourcePath) {
        return {
          success: false,
          error: '未找到需要迁移的配置文件'
        };
      }

      // 读取源配置
      const sourceVars = this.readEnvFile(sourcePath);
      const siiVars = this.filterSIIVariables(sourceVars);

      if (Object.keys(siiVars).length === 0) {
        return {
          success: false,
          error: '源文件中未找到 SII 环境变量'
        };
      }

      // 写入全局配置
      const globalPath = this.getGlobalEnvFilePath();
      const result = await this.writeEnvFile(siiVars, globalPath, {
        merge: true,
        backup: true,
        comment: `SII CLI Global Configuration (migrated from ${sourcePath})`,
        useGlobal: true
      });

      if (result.success) {
        return {
          success: true,
          migratedFrom: sourcePath,
          migratedTo: globalPath,
          migratedVars: Object.keys(siiVars)
        };
      } else {
        return {
          success: false,
          error: result.error
        };
      }
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * 立即重新加载 .env 文件到当前进程环境变量
   * 这使得配置修改可以立即生效，无需重启应用
   */
  static reloadEnvFile(envFilePath?: string): { success: boolean; loadedVars: string[]; error?: string } {
    try {
      const targetPath = envFilePath || this.findBestEnvFilePath();

      if (!fs.existsSync(targetPath)) {
        return {
          success: false,
          loadedVars: [],
          error: `环境变量文件不存在: ${targetPath}`
        };
      }

      // 读取 .env 文件
      const envVars = this.readEnvFile(targetPath);
      const loadedVars: string[] = [];

      // 将所有变量加载到 process.env
      Object.entries(envVars).forEach(([key, value]) => {
        process.env[key] = value;
        loadedVars.push(key);
      });

      return {
        success: true,
        loadedVars,
      };
    } catch (error) {
      return {
        success: false,
        loadedVars: [],
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * 全局同步所有 SII 环境变量到 process.env
   * 这是解决配置读取不一致问题的核心函数
   */
  static syncAllSIIVariablesToProcessEnv(envFilePath?: string): {
    success: boolean;
    syncedVars: string[];
    error?: string;
  } {
    try {
      const siiVars = this.getSIIEnvironmentVariables(envFilePath);
      const syncedVars: string[] = [];

      // 将所有 SII 变量同步到 process.env
      Object.entries(siiVars).forEach(([key, value]) => {
        const oldValue = process.env[key];
        process.env[key] = value;

        // 记录实际发生变化的变量
        if (oldValue !== value) {
          syncedVars.push(key);
        }
      });

      return {
        success: true,
        syncedVars,
      };
    } catch (error) {
      return {
        success: false,
        syncedVars: [],
        error: error instanceof Error ? error.message : String(error)
      };
    }
  }

  /**
   * 获取环境变量的实时状态报告
   * 比较 .env 文件和当前进程环境变量的差异
   */
  static getEnvironmentStatus(envFilePath?: string): {
    envFile: {
      exists: boolean;
      path: string;
      variables: Record<string, string>;
    };
    processEnv: {
      variables: Record<string, string>;
    };
    differences: {
      onlyInFile: string[];
      onlyInProcess: string[];
      different: Array<{ key: string; fileValue: string; processValue: string }>;
    };
  } {
    const targetPath = envFilePath || this.findBestEnvFilePath();
    const fileExists = fs.existsSync(targetPath);

    // 读取 .env 文件变量
    const fileVars = fileExists ? this.readEnvFile(targetPath) : {};

    // 获取进程中的 SII 环境变量
    const processVars: Record<string, string> = {};
    Object.entries(process.env).forEach(([key, value]) => {
      if (key.startsWith(this.SII_PREFIX) && value) {
        processVars[key] = value;
      }
    });

    // 计算差异
    const fileKeys = new Set(Object.keys(fileVars).filter(k => k.startsWith(this.SII_PREFIX)));
    const processKeys = new Set(Object.keys(processVars));

    const onlyInFile = Array.from(fileKeys).filter(k => !processKeys.has(k));
    const onlyInProcess = Array.from(processKeys).filter(k => !fileKeys.has(k));
    const different: Array<{ key: string; fileValue: string; processValue: string }> = [];

    // 检查值不同的变量
    Array.from(fileKeys).forEach(key => {
      if (processKeys.has(key) && fileVars[key] !== processVars[key]) {
        different.push({
          key,
          fileValue: fileVars[key],
          processValue: processVars[key]
        });
      }
    });

    return {
      envFile: {
        exists: fileExists,
        path: targetPath,
        variables: fileVars
      },
      processEnv: {
        variables: processVars
      },
      differences: {
        onlyInFile,
        onlyInProcess,
        different
      }
    };
  }
}
