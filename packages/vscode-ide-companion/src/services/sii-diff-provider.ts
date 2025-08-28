/**
 * SII diff 虚拟文档提供器
 * 用于在VSCode中显示AI修改前的文件内容
 */

import * as vscode from 'vscode';

interface DiffContent {
  originalContent: string;
  filePath: string;
  timestamp: number;
}

interface VirtualContent {
  content: string;
  timestamp: number;
}

export class SIIDiffProvider implements vscode.TextDocumentContentProvider {
  private static readonly SCHEME = 'sii-diff';
  
  private _onDidChange = new vscode.EventEmitter<vscode.Uri>();
  public readonly onDidChange = this._onDidChange.event;

  private contentCache = new Map<string, DiffContent>();
  private virtualContentCache = new Map<string, VirtualContent>();

  /**
   * 提供虚拟文档内容
   */
  provideTextDocumentContent(uri: vscode.Uri): string | undefined {
    const uriString = uri.toString();

    // 首先检查虚拟内容缓存（新文件内容）
    const virtualContent = this.virtualContentCache.get(uriString);
    if (virtualContent) {
      return virtualContent.content;
    }

    // 然后检查原始内容缓存（diff的左侧）
    const diffContent = this.contentCache.get(uriString);
    if (diffContent) {
      return diffContent.originalContent;
    }

    return '';
  }

  /**
   * 存储原始内容用于diff显示
   */
  storeOriginalContent(filePath: string, originalContent: string): vscode.Uri {
    const timestamp = Date.now();
    const diffUri = this.createDiffUri(filePath, timestamp);
    
    this.contentCache.set(diffUri.toString(), {
      originalContent,
      filePath,
      timestamp
    });

    // 清理过期内容（保持缓存清洁）
    this.cleanupExpiredContent();

    return diffUri;
  }

  /**
   * 存储新内容到虚拟文档（用于显示新文件的内容）
   */
  storeNewContent(filePath: string, content: string): vscode.Uri {
    const timestamp = Date.now();
    const fileName = filePath.split(/[\\/]/).pop() || 'unknown';
    const encodedPath = encodeURIComponent(filePath);

    // 为新内容创建特殊的URI（使用"new"前缀区分）
    const newUri = vscode.Uri.parse(
      `${SIIDiffProvider.SCHEME}:new-${fileName}?path=${encodedPath}&t=${timestamp}&type=new`
    );

    // 存储内容到虚拟内容缓存
    this.virtualContentCache.set(newUri.toString(), {
      content,
      timestamp
    });

    // 清理过期内容
    this.cleanupExpiredContent();

    return newUri;
  }

  /**
   * 创建diff专用的URI
   */
  private createDiffUri(filePath: string, timestamp: number): vscode.Uri {
    const fileName = filePath.split(/[\\/]/).pop() || 'unknown';
    const encodedPath = encodeURIComponent(filePath);
    
    return vscode.Uri.parse(
      `${SIIDiffProvider.SCHEME}:${fileName}?path=${encodedPath}&t=${timestamp}`
    );
  }

  /**
   * 清理过期的缓存内容
   */
  private cleanupExpiredContent(): void {
    const now = Date.now();
    const maxAge = 10 * 60 * 1000; // 10分钟过期

    // 清理原始内容缓存
    for (const [uri, content] of this.contentCache.entries()) {
      if (now - content.timestamp > maxAge) {
        this.contentCache.delete(uri);
      }
    }

    // 清理虚拟内容缓存
    for (const [uri, content] of this.virtualContentCache.entries()) {
      if (now - content.timestamp > maxAge) {
        this.virtualContentCache.delete(uri);
      }
    }
  }

  /**
   * 获取协议名称
   */
  static getScheme(): string {
    return SIIDiffProvider.SCHEME;
  }

  /**
   * 清理所有缓存和资源
   */
  dispose(): void {
    this.contentCache.clear();
    this.virtualContentCache.clear();
    this._onDidChange.dispose();
  }
}