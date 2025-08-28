/**
 * 文件变化监控系统类型定义
 */

import * as vscode from 'vscode';

export enum FileChangeType {
  CREATED = 'created',
  MODIFIED = 'modified',
  DELETED = 'deleted'
}

export interface FileChange {
  filePath: string;
  changeType: FileChangeType;
  timestamp: number;
  originalContent?: string;
  newContent?: string;
  source: ChangeSource;
  size: number;
}

export enum ChangeSource {
  SII_CLI = 'sii-cli',
  USER = 'user',
  EXTERNAL = 'external'
}

/**
 * 增强的变化源标识，提供更细粒度的分类
 */
export enum EnhancedChangeSource {
  SII_CLI = 'sii-cli',
  USER_MANUAL = 'user-manual',
  GIT_OPERATION = 'git',
  EXTERNAL_TOOL = 'external-tool',
  VSCODE_EXTENSION = 'vscode-extension'
}

export interface FileSnapshot {
  filePath: string;
  lastModified: number;
  contentHash: string;
  size: number;
}

export interface DiffViewOptions {
  title?: string;
  leftTitle?: string;
  rightTitle?: string;
  autoFocus?: boolean;
  split?: vscode.ViewColumn;
}

export interface FileWatcherConfig {
  enabled: boolean;
  excludePatterns: string[];
  debounceMs: number;
  maxHistoryEntries: number;
  autoOpenDiff: boolean;
  trackingSources: ChangeSource[];
}

export interface IFileChangeDetector {
  startWatching(): void;
  stopWatching(): void;
  onFileChange: vscode.Event<FileChange>;
  isWatching: boolean;
}

export interface IDiffDisplayManager {
  showDiff(change: FileChange, options?: DiffViewOptions): Promise<void>;
  showChangeSummary(changes: FileChange[]): Promise<void>;
  createTempFile(content: string, fileName: string): Promise<vscode.Uri>;
}

export interface IFileChangeHistory {
  addChange(change: FileChange): void;
  getChanges(filePath?: string): FileChange[];
  getChangesByTimeRange(start: number, end: number): FileChange[];
  getLatestChanges(count: number): FileChange[];
  clear(): void;
  size: number;
  getStats(): any;
  exportToJson(): string;
  importFromJson(jsonData: string): void;
}

export interface IFeatureManager {
  registerFeature(feature: IFeature): void;
  unregisterFeature(featureId: string): void;
  getFeature<T extends IFeature>(featureId: string): T | undefined;
  getAllFeatures(): IFeature[];
}

export interface IFeature {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  activate(context: vscode.ExtensionContext): Promise<void>;
  deactivate(): Promise<void>;
  isActive: boolean;
}

export interface FileChangeTreeItem extends vscode.TreeItem {
  readonly fileChange: FileChange;
  readonly uri: vscode.Uri;
}