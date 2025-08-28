/**
 * 文件变化检测器 - 负责监控文件系统变化
 */

import * as crypto from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as vscode from 'vscode';
import { ChangeSource, FileChange, FileChangeType, FileSnapshot, IFileChangeDetector } from './types';

export class FileChangeDetector implements IFileChangeDetector {
  private readonly _onFileChange = new vscode.EventEmitter<FileChange>();
  public readonly onFileChange = this._onFileChange.event;

  private watchers: vscode.FileSystemWatcher[] = [];
  private documentWatcher: vscode.Disposable | undefined;
  private fileSnapshots = new Map<string, FileSnapshot>();
  private debounceTimers = new Map<string, NodeJS.Timeout>();
  private _isWatching = false;

  constructor(
    private readonly config: () => vscode.WorkspaceConfiguration,
    private readonly logger: (message: string) => void
  ) {}

  get isWatching(): boolean {
    return this._isWatching;
  }

  startWatching(): void {
    if (this._isWatching) {
      this.logger('File watcher already running');
      return;
    }

    this.logger('Starting file change detection');
    this._isWatching = true;

    try {
      this.setupFileSystemWatchers();
      this.setupDocumentWatcher();
      this.initializeSnapshots();
      this.logger('File change detection started successfully');
    } catch (error) {
      this.logger(`Error starting file watcher: ${error}`);
      this._isWatching = false;
      throw error;
    }
  }

  stopWatching(): void {
    if (!this._isWatching) {
      return;
    }

    this.logger('Stopping file change detection');
    this._isWatching = false;

    // 清理文件系统监控器
    this.watchers.forEach(watcher => watcher.dispose());
    this.watchers = [];

    // 清理文档监控器
    if (this.documentWatcher) {
      this.documentWatcher.dispose();
      this.documentWatcher = undefined;
    }

    // 清理防抖计时器
    this.debounceTimers.forEach(timer => clearTimeout(timer));
    this.debounceTimers.clear();
  }

  private setupFileSystemWatchers(): void {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) {
      this.logger('No workspace folders found for file watching');
      return;
    }

    this.logger(`Setting up file watchers for ${workspaceFolders.length} workspace folders`);
    const excludePatterns = this.config().get<string[]>('fileWatcher.excludePatterns', []);
    this.logger(`Exclude patterns: ${JSON.stringify(excludePatterns)}`);

    workspaceFolders.forEach((folder, index) => {
      this.logger(`Setting up watcher ${index + 1} for folder: ${folder.uri.fsPath}`);
      
      // 监控所有文件
      const pattern = new vscode.RelativePattern(folder, '**/*');
      const watcher = vscode.workspace.createFileSystemWatcher(
        pattern,
        false, // ignoreCreateEvents
        false, // ignoreChangeEvents
        false  // ignoreDeleteEvents
      );

      this.logger(`Created file system watcher with pattern: ${pattern.pattern} in ${pattern.baseUri.fsPath}`);

      watcher.onDidCreate(uri => {
        this.logger(`File created: ${uri.fsPath}`);
        this.handleFileSystemEvent(uri, FileChangeType.CREATED);
      });
      
      watcher.onDidChange(uri => {
        this.logger(`File changed: ${uri.fsPath}`);
        this.handleFileSystemEvent(uri, FileChangeType.MODIFIED);
      });
      
      watcher.onDidDelete(uri => {
        this.logger(`File deleted: ${uri.fsPath}`);
        this.handleFileSystemEvent(uri, FileChangeType.DELETED);
      });

      this.watchers.push(watcher);
    });
  }

  private setupDocumentWatcher(): void {
    // 监控文档内容变化
    this.documentWatcher = vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document.uri.scheme === 'file') {
        this.handleDocumentChange(event.document);
      }
    });
  }

  private async handleFileSystemEvent(uri: vscode.Uri, changeType: FileChangeType): Promise<void> {
    const filePath = uri.fsPath;
    this.logger(`Handling file system event: ${changeType} for ${filePath}`);
    
    if (this.shouldIgnoreFile(filePath)) {
      this.logger(`Ignoring file: ${filePath} (matches exclude pattern)`);
      return;
    }

    const debounceMs = this.config().get<number>('fileWatcher.debounceMs', 500);

    // 防抖处理
    if (this.debounceTimers.has(filePath)) {
      this.logger(`Clearing existing debounce timer for: ${filePath}`);
      clearTimeout(this.debounceTimers.get(filePath)!);
    }

    this.logger(`Setting debounce timer (${debounceMs}ms) for: ${filePath}`);
    this.debounceTimers.set(filePath, setTimeout(async () => {
      this.debounceTimers.delete(filePath);
      this.logger(`Processing debounced file change: ${filePath}`);
      await this.processFileChange(filePath, changeType);
    }, debounceMs));
  }

  private async handleDocumentChange(document: vscode.TextDocument): Promise<void> {
    if (this.shouldIgnoreFile(document.uri.fsPath)) {
      return;
    }

    // 对文档变化也进行防抖处理
    await this.handleFileSystemEvent(document.uri, FileChangeType.MODIFIED);
  }

  private async processFileChange(filePath: string, changeType: FileChangeType): Promise<void> {
    try {
      const existingSnapshot = this.fileSnapshots.get(filePath);
      let originalContent = existingSnapshot ? await fs.readFile(filePath, 'utf-8').catch(() => '') : '';
      let newContent: string | undefined;

      if (changeType === FileChangeType.DELETED) {
        this.fileSnapshots.delete(filePath);
        newContent = undefined;
      } else {
        // 读取新内容
        try {
          newContent = await fs.readFile(filePath, 'utf-8');
          const checksum = this.calculateChecksum(newContent);

          // 检查内容是否真的发生了变化
          if (existingSnapshot && existingSnapshot.contentHash === checksum) {
            return; // 内容没有实际变化，跳过
          }

          // 更新快照
          this.fileSnapshots.set(filePath, {
            filePath,
            lastModified: Date.now(),
            contentHash: checksum,
            size: newContent.length
          });
        } catch (error) {
          this.logger(`Failed to read file ${filePath}: ${error}`);
          return;
        }
      }

      // 确定变化源
      const source = this.determineChangeSource(filePath);

      const fileChange: FileChange = {
        filePath,
        changeType,
        timestamp: Date.now(),
        originalContent,
        newContent,
        source,
        size: newContent?.length || 0
      };

      this._onFileChange.fire(fileChange);
    } catch (error) {
      this.logger(`Error processing file change for ${filePath}: ${error}`);
    }
  }

  private async initializeSnapshots(): Promise<void> {
    const workspaceFolders = vscode.workspace.workspaceFolders;
    if (!workspaceFolders) {
      return;
    }

    // 为当前打开的文档创建初始快照
    vscode.workspace.textDocuments.forEach(async document => {
      if (document.uri.scheme === 'file' && !this.shouldIgnoreFile(document.uri.fsPath)) {
        const content = document.getText();
        const checksum = this.calculateChecksum(content);

        this.fileSnapshots.set(document.uri.fsPath, {
          filePath: document.uri.fsPath,
          lastModified: Date.now(),
          contentHash: checksum,
          size: content.length
        });
      }
    });
  }

  private shouldIgnoreFile(filePath: string): boolean {
    const excludePatterns = this.config().get<string[]>('fileWatcher.excludePatterns', []);
    const normalizedPath = path.normalize(filePath).replace(/\\/g, '/'); // 统一使用正斜杠

    return excludePatterns.some(pattern => {
      // 改进的glob模式匹配
      const regexPattern = this.globToRegex(pattern);
      const regex = new RegExp(regexPattern);
      const matches = regex.test(normalizedPath);

      // 添加调试日志
      if (matches) {
        this.logger(`File ${normalizedPath} matches exclude pattern: ${pattern}`);
      }

      return matches;
    });
  }

  private globToRegex(pattern: string): string {
    // 特殊处理一些常见的模式
    if (pattern === '**/.*/**') {
      // 匹配路径中包含以点开头的目录的文件
      // 这个模式应该匹配包含隐藏目录的路径，如 /path/.git/file 或 /path/.vscode/file
      return '^.*\/\.[^/]*\/.*$';
    }

    // 转义正则表达式特殊字符，但保留glob通配符
    let regex = pattern
      .replace(/[.+^${}()|[\]\\]/g, '\\$&') // 转义特殊字符
      .replace(/\\\*/g, '__STAR__') // 临时替换星号
      .replace(/\\\?/g, '__QUESTION__'); // 临时替换问号

    // 处理 ** (匹配任意深度的目录)
    regex = regex.replace(/\*\*\//g, '(?:.*/)?');
    regex = regex.replace(/\/\*\*/g, '(?:/.*)?');
    regex = regex.replace(/\*\*/g, '.*');

    // 处理 * (匹配单个目录层级中的任意字符，但不包括路径分隔符)
    regex = regex.replace(/__STAR__/g, '[^/]*');

    // 处理 ? (匹配单个字符)
    regex = regex.replace(/__QUESTION__/g, '[^/]');

    // 确保模式匹配整个路径
    return `^${regex}$`;
  }

  private determineChangeSource(filePath: string): ChangeSource {
    // 简单的启发式方法来确定变化源
    // 在实际应用中，这可以通过进程监控、时间戳分析等方式更精确地判断
    
    // 如果在最近的时间窗口内有SII CLI活动，则假设是CLI引起的变化
    // 这里简化为总是返回EXTERNAL，实际实现需要更复杂的逻辑
    return ChangeSource.EXTERNAL;
  }

  private calculateChecksum(content: string): string {
    return crypto.createHash('md5').update(content, 'utf-8').digest('hex');
  }

  dispose(): void {
    this.stopWatching();
    this._onFileChange.dispose();
  }
}