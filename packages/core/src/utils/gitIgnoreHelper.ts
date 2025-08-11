/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import * as path from 'path';
import { GEMINI_DIR } from './paths.js';

/**
 * Git 忽略配置助手
 * 自动配置 Git 忽略 .sii 文件夹，使用 .git/info/exclude 文件
 * 这样不会修改用户的 .gitignore 文件，也不会被提交到仓库
 */
export class GitIgnoreHelper {
  private projectRoot: string;

  constructor(projectRoot: string) {
    this.projectRoot = path.resolve(projectRoot);
  }

  /**
   * 检查是否在 Git 仓库中
   */
  private isGitRepository(): boolean {
    const gitDir = path.join(this.projectRoot, '.git');
    try {
      const stat = fs.statSync(gitDir);
      return stat.isDirectory() || stat.isFile(); // .git 可能是文件（submodule）
    } catch {
      return false;
    }
  }

  /**
   * 获取 .git/info/exclude 文件路径
   */
  private getExcludeFilePath(): string {
    return path.join(this.projectRoot, '.git', 'info', 'exclude');
  }

  /**
   * 检查 exclude 文件中是否已经包含 .sii/ 规则
   */
  private hasExcludeRule(): boolean {
    const excludeFile = this.getExcludeFilePath();
    
    try {
      const content = fs.readFileSync(excludeFile, 'utf-8');
      const lines = content.split('\n').map(line => line.trim());
      
      // 检查是否已经有 .sii/ 或 .sii 的规则
      return lines.some(line => 
        line === '.sii/' || 
        line === '.sii' || 
        line === `${GEMINI_DIR}/` || 
        line === GEMINI_DIR
      );
    } catch {
      // 文件不存在或无法读取
      return false;
    }
  }

  /**
   * 确保 .git/info 目录存在
   */
  private ensureInfoDirExists(): void {
    const infoDir = path.join(this.projectRoot, '.git', 'info');
    
    try {
      if (!fs.existsSync(infoDir)) {
        fs.mkdirSync(infoDir, { recursive: true });
      }
    } catch (error) {
      console.warn('Failed to create .git/info directory:', error);
      throw error;
    }
  }

  /**
   * 添加 .sii/ 到 exclude 文件
   */
  private addExcludeRule(): void {
    const excludeFile = this.getExcludeFilePath();
    
    try {
      // 确保 info 目录存在
      this.ensureInfoDirExists();
      
      let content = '';
      let needsNewline = false;
      
      // 读取现有内容
      try {
        content = fs.readFileSync(excludeFile, 'utf-8');
        // 检查文件是否以换行符结尾
        needsNewline = content.length > 0 && !content.endsWith('\n');
      } catch {
        // 文件不存在，将创建新文件
      }
      
      // 添加注释和规则
      const ruleComment = '# Sii CLI temporary files and conversation logs';
      const rule = `${GEMINI_DIR}/`;
      
      let newContent = content;
      if (needsNewline) {
        newContent += '\n';
      }
      if (content.length > 0) {
        newContent += '\n';
      }
      newContent += `${ruleComment}\n${rule}\n`;
      
      fs.writeFileSync(excludeFile, newContent, 'utf-8');
      
      console.log(`✅ 已自动配置 Git 忽略 ${GEMINI_DIR}/ 文件夹`);
      console.log(`📁 配置位置: ${excludeFile}`);
    } catch (error) {
      console.warn('Failed to add exclude rule:', error);
      throw error;
    }
  }

  /**
   * 自动配置 Git 忽略 .sii 文件夹
   * 这是主要的公共方法，会被在系统初始化时调用
   */
  public autoConfigureGitIgnore(): void {
    try {
      // 检查是否在 Git 仓库中
      if (!this.isGitRepository()) {
        // 不在 Git 仓库中，无需配置
        return;
      }

      // 检查是否已经配置过
      if (this.hasExcludeRule()) {
        // 已经配置过，无需重复配置
        return;
      }

      // 添加忽略规则
      this.addExcludeRule();
      
    } catch (error) {
      // 静默处理错误，不影响主程序运行
      console.warn('Warning: Failed to auto-configure Git ignore for .sii folder:', error);
    }
  }

  /**
   * 检查 .sii 文件夹是否被 Git 忽略
   * 用于验证配置是否生效
   */
  public isIgnored(): boolean {
    if (!this.isGitRepository()) {
      return false;
    }

    // 首先检查 exclude 文件中是否有规则
    if (this.hasExcludeRule()) {
      return true;
    }

    try {
      // 使用 git check-ignore 命令检查（如果可用）
      const { execSync } = require('child_process');
      const siiPath = path.join(this.projectRoot, GEMINI_DIR);

      try {
        execSync(`git check-ignore "${siiPath}"`, {
          cwd: this.projectRoot,
          stdio: 'pipe'
        });
        return true; // 如果命令成功，说明被忽略了
      } catch {
        return false; // 如果命令失败，说明没有被忽略
      }
    } catch {
      // 如果 git 命令不可用，回退到检查文件内容
      return this.hasExcludeRule();
    }
  }

  /**
   * 移除 .sii/ 的忽略规则（用于清理）
   */
  public removeExcludeRule(): void {
    const excludeFile = this.getExcludeFilePath();
    
    try {
      if (!fs.existsSync(excludeFile)) {
        return;
      }

      const content = fs.readFileSync(excludeFile, 'utf-8');
      const lines = content.split('\n');
      
      // 移除相关的行
      const filteredLines = lines.filter(line => {
        const trimmed = line.trim();
        return !(
          trimmed === '.sii/' || 
          trimmed === '.sii' || 
          trimmed === `${GEMINI_DIR}/` || 
          trimmed === GEMINI_DIR ||
          trimmed === '# Sii CLI temporary files and conversation logs'
        );
      });
      
      // 如果有变化，写回文件
      if (filteredLines.length !== lines.length) {
        fs.writeFileSync(excludeFile, filteredLines.join('\n'), 'utf-8');
        console.log(`✅ 已移除 Git 忽略 ${GEMINI_DIR}/ 的配置`);
      }
      
    } catch (error) {
      console.warn('Failed to remove exclude rule:', error);
    }
  }
}

/**
 * 便捷函数：自动配置当前项目的 Git 忽略
 */
export function autoConfigureGitIgnore(projectRoot: string = process.cwd()): void {
  const helper = new GitIgnoreHelper(projectRoot);
  helper.autoConfigureGitIgnore();
}

/**
 * 便捷函数：检查 .sii 文件夹是否被忽略
 */
export function isSiiIgnored(projectRoot: string = process.cwd()): boolean {
  const helper = new GitIgnoreHelper(projectRoot);
  return helper.isIgnored();
}
