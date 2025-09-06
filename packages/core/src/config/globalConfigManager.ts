/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import { homedir } from 'os';
import * as path from 'path';

/**
 * 全局配置文件管理器
 * 提供统一的全局和项目级配置文件管理，支持优先级覆盖
 */

/**
 * 配置文件查找结果
 */
export interface ConfigFileResult {
  /** 文件路径 */
  path: string;
  /** 是否存在 */
  exists: boolean;
  /** 配置级别 */
  level: 'global' | 'project';
  /** 文件内容（如果存在） */
  content?: string;
}

/**
 * 配置文件管理选项
 */
export interface ConfigFileOptions {
  /** 配置文件名 */
  fileName: string;
  /** 是否自动创建目录 */
  autoCreateDir?: boolean;
  /** 默认内容（用于首次创建） */
  defaultContent?: string;
  /** 文件编码 */
  encoding?: BufferEncoding;
}

/**
 * 全局配置文件管理器
 */
export class GlobalConfigManager {
  private static readonly CONFIG_DIR = '.sii';

  /**
   * 获取全局配置文件路径
   * @param fileName 配置文件名
   * @returns 全局配置文件路径
   */
  static getGlobalConfigPath(fileName: string): string {
    return path.join(homedir(), this.CONFIG_DIR, fileName);
  }

  /**
   * 获取项目配置文件路径
   * @param fileName 配置文件名
   * @param projectRoot 项目根目录（默认为当前工作目录）
   * @returns 项目配置文件路径
   */
  static getProjectConfigPath(fileName: string, projectRoot?: string): string {
    const root = projectRoot || process.cwd();
    return path.join(root, this.CONFIG_DIR, fileName);
  }

  /**
   * 按优先级查找配置文件
   * @param fileName 配置文件名
   * @param projectRoot 项目根目录（可选）
   * @returns 配置文件查找结果数组，按优先级排序（项目 > 全局）
   */
  static findConfigFiles(fileName: string, projectRoot?: string): ConfigFileResult[] {
    const results: ConfigFileResult[] = [];

    // 1. 项目级配置（优先级高）
    const projectPath = this.getProjectConfigPath(fileName, projectRoot);
    results.push({
      path: projectPath,
      exists: fs.existsSync(projectPath),
      level: 'project',
      content: fs.existsSync(projectPath) ? fs.readFileSync(projectPath, 'utf8') : undefined,
    });

    // 2. 全局配置（优先级低）
    const globalPath = this.getGlobalConfigPath(fileName);
    results.push({
      path: globalPath,
      exists: fs.existsSync(globalPath),
      level: 'global',
      content: fs.existsSync(globalPath) ? fs.readFileSync(globalPath, 'utf8') : undefined,
    });

    return results;
  }

  /**
   * 获取最高优先级的配置文件内容
   * @param fileName 配置文件名
   * @param projectRoot 项目根目录（可选）
   * @returns 配置内容，如果没有找到则返回 undefined
   */
  static getConfigContent(fileName: string, projectRoot?: string): string | undefined {
    const configFiles = this.findConfigFiles(fileName, projectRoot);
    
    // 返回第一个存在的配置文件内容（项目级优先）
    for (const config of configFiles) {
      if (config.exists && config.content) {
        return config.content;
      }
    }

    return undefined;
  }

  /**
   * 写入配置文件
   * @param fileName 配置文件名
   * @param content 文件内容
   * @param options 配置选项
   * @returns 写入的文件路径
   */
  static writeConfigFile(
    fileName: string,
    content: string,
    options: { level?: 'global' | 'project'; projectRoot?: string; autoCreateDir?: boolean; encoding?: BufferEncoding }
  ): string {
    const { level = 'global', projectRoot, autoCreateDir = true, encoding = 'utf8' } = options;

    const filePath = level === 'global' 
      ? this.getGlobalConfigPath(fileName)
      : this.getProjectConfigPath(fileName, projectRoot);

    // 确保目录存在
    if (autoCreateDir) {
      const dir = path.dirname(filePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }

    // 写入文件
    fs.writeFileSync(filePath, content, encoding);
    return filePath;
  }

  /**
   * 删除配置文件
   * @param fileName 配置文件名
   * @param level 配置级别
   * @param projectRoot 项目根目录（当 level 为 'project' 时需要）
   * @returns 是否成功删除
   */
  static deleteConfigFile(
    fileName: string,
    level: 'global' | 'project',
    projectRoot?: string
  ): boolean {
    try {
      const filePath = level === 'global'
        ? this.getGlobalConfigPath(fileName)
        : this.getProjectConfigPath(fileName, projectRoot);

      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
        return true;
      }
      return false;
    } catch (error) {
      console.warn(`Failed to delete config file ${fileName}:`, error);
      return false;
    }
  }

  /**
   * 检查配置目录是否存在
   * @param level 配置级别
   * @param projectRoot 项目根目录（当 level 为 'project' 时需要）
   * @returns 目录是否存在
   */
  static configDirExists(level: 'global' | 'project', projectRoot?: string): boolean {
    const dirPath = level === 'global'
      ? path.join(homedir(), this.CONFIG_DIR)
      : path.join(projectRoot || process.cwd(), this.CONFIG_DIR);

    return fs.existsSync(dirPath);
  }

  /**
   * 创建配置目录
   * @param level 配置级别
   * @param projectRoot 项目根目录（当 level 为 'project' 时需要）
   * @returns 创建的目录路径
   */
  static createConfigDir(level: 'global' | 'project', projectRoot?: string): string {
    const dirPath = level === 'global'
      ? path.join(homedir(), this.CONFIG_DIR)
      : path.join(projectRoot || process.cwd(), this.CONFIG_DIR);

    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }

    return dirPath;
  }

  /**
   * 列出配置目录中的所有文件
   * @param level 配置级别
   * @param projectRoot 项目根目录（当 level 为 'project' 时需要）
   * @returns 文件名数组
   */
  static listConfigFiles(level: 'global' | 'project', projectRoot?: string): string[] {
    try {
      const dirPath = level === 'global'
        ? path.join(homedir(), this.CONFIG_DIR)
        : path.join(projectRoot || process.cwd(), this.CONFIG_DIR);

      if (!fs.existsSync(dirPath)) {
        return [];
      }

      return fs.readdirSync(dirPath).filter(file => {
        const filePath = path.join(dirPath, file);
        return fs.statSync(filePath).isFile();
      });
    } catch (error) {
      console.warn(`Failed to list config files for ${level} level:`, error);
      return [];
    }
  }

  /**
   * 迁移项目配置到全局配置
   * @param fileName 配置文件名
   * @param projectRoot 项目根目录（可选）
   * @param deleteOriginal 是否删除原始项目配置文件
   * @returns 迁移结果
   */
  static migrateToGlobal(
    fileName: string,
    projectRoot?: string,
    deleteOriginal: boolean = false
  ): { success: boolean; globalPath?: string; error?: string } {
    try {
      const projectPath = this.getProjectConfigPath(fileName, projectRoot);
      
      if (!fs.existsSync(projectPath)) {
        return { success: false, error: 'Project config file does not exist' };
      }

      const content = fs.readFileSync(projectPath, 'utf8');
      const globalPath = this.writeConfigFile(fileName, content, { level: 'global' });

      if (deleteOriginal) {
        fs.unlinkSync(projectPath);
      }

      return { success: true, globalPath };
    } catch (error) {
      return { 
        success: false, 
        error: error instanceof Error ? error.message : String(error) 
      };
    }
  }
}
