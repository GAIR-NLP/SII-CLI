/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import * as fs from 'fs';
import * as path from 'path';
import { GEMINI_DIR } from './paths.js';

/**
 * 简单的 Git 忽略配置 - 在 .sii 文件夹内创建 .gitignore 文件
 * 这种方法更简单、更可靠，且会自动传播给其他用户
 */
export class SimpleGitIgnore {
  private siiDir: string;
  private gitignoreFile: string;

  constructor(projectRoot: string) {
    this.siiDir = path.join(projectRoot, GEMINI_DIR);
    this.gitignoreFile = path.join(this.siiDir, '.gitignore');
  }

  /**
   * 确保 .sii/.gitignore 文件存在并配置正确
   */
  public ensureGitIgnore(): void {
    try {
      // 确保 .sii 目录存在
      if (!fs.existsSync(this.siiDir)) {
        fs.mkdirSync(this.siiDir, { recursive: true });
      }

      // 检查 .gitignore 文件是否已存在且内容正确
      if (this.hasCorrectGitIgnore()) {
        return; // 已经配置正确，无需重复操作
      }

      // 创建或更新 .gitignore 文件
      const gitignoreContent = this.generateGitIgnoreContent();
      fs.writeFileSync(this.gitignoreFile, gitignoreContent, 'utf-8');

      // console.log(
      //   `[OK] ${GEMINI_DIR}/.gitignore configured — conversation records will be automatically ignored by Git.`,
      // );
    } catch (error) {
      // 静默处理错误，不影响主程序运行
      console.warn('Warning: Failed to create .sii/.gitignore file:', error);
    }
  }

  /**
   * 检查 .gitignore 文件是否存在且内容正确
   */
  private hasCorrectGitIgnore(): boolean {
    try {
      if (!fs.existsSync(this.gitignoreFile)) {
        return false;
      }

      const content = fs.readFileSync(this.gitignoreFile, 'utf-8');

      // 检查是否包含必要的忽略规则
      return content.includes('*') && content.includes('# SII CLI');
    } catch {
      return false;
    }
  }

  /**
   * 生成 .gitignore 文件内容
   */
  private generateGitIgnoreContent(): string {
    return `# SII CLI - Ignore all files and folders
  # This ensures that conversation records and temporary files won't be committed to Git repository
  # This .gitignore file itself won't be committed either, keeping everything clean

  # Ignore all files and folders
  *
  `;
  }

  /**
   * 移除 .gitignore 文件（用于清理）
   */
  public removeGitIgnore(): void {
    try {
      if (fs.existsSync(this.gitignoreFile)) {
        fs.unlinkSync(this.gitignoreFile);
        console.log(`[OK] 已移除 ${GEMINI_DIR}/.gitignore 文件`);
      }
    } catch (error) {
      console.warn('Warning: Failed to remove .sii/.gitignore file:', error);
    }
  }
}

/**
 * 便捷函数：确保 .sii/.gitignore 文件存在
 */
export function ensureSIIGitIgnore(projectRoot: string = process.cwd()): void {
  const gitIgnore = new SimpleGitIgnore(projectRoot);
  gitIgnore.ensureGitIgnore();
}
