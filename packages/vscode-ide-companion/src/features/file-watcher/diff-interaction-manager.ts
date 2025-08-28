/**
 * Diff交互管理器 - 增强diff视图的用户体验和交互
 */

import * as vscode from 'vscode';
import * as path from 'path';
import { FileChange, FileChangeType } from './types';
import { SIIEnhancedFileChange } from './sii-cli-types';
import { EnhancedDiffDisplayManager } from './enhanced-diff-display-manager';

interface DiffSession {
  id: string;
  filePath: string;
  change: SIIEnhancedFileChange;
  diffUri?: vscode.Uri;
  isActive: boolean;
  openedAt: number;
}

interface CustomQuickPickItem extends vscode.QuickPickItem {
  id?: string;
}

export class DiffInteractionManager {
  private statusBarItem!: vscode.StatusBarItem;
  private activeDiffSessions = new Map<string, DiffSession>();
  private decorationType!: vscode.TextEditorDecorationType;
  private disposables: vscode.Disposable[] = [];

  constructor(
    private readonly logger: (message: string) => void,
    private readonly diffManager: EnhancedDiffDisplayManager
  ) {
    this.createStatusBarItem();
    this.createDecorations();
    this.registerCommands();
    this.setupEventListeners();
  }

  /**
   * 创建状态栏项
   */
  private createStatusBarItem(): void {
    this.statusBarItem = vscode.window.createStatusBarItem(
      vscode.StatusBarAlignment.Right,
      100
    );
    this.statusBarItem.command = 'sii-cli.diffInteraction.showActiveDiffs';
    this.statusBarItem.tooltip = 'SII CLI Diff Sessions';
    this.statusBarItem.hide(); // 初始隐藏
  }

  /**
   * 创建编辑器装饰类型
   */
  private createDecorations(): void {
    this.decorationType = vscode.window.createTextEditorDecorationType({
      backgroundColor: 'rgba(0, 255, 0, 0.1)',
      border: '1px solid rgba(0, 255, 0, 0.3)',
      isWholeLine: false,
      overviewRulerLane: vscode.OverviewRulerLane.Right,
      overviewRulerColor: 'rgba(0, 255, 0, 0.8)'
    });
  }

  /**
   * 注册交互命令
   */
  private registerCommands(): void {
    // 显示活跃的diff会话
    const showActiveDiffsCmd = vscode.commands.registerCommand(
      'sii-cli.diffInteraction.showActiveDiffs',
      () => this.showActiveDiffsQuickPick()
    );

    // 快速打开diff
    const quickDiffCmd = vscode.commands.registerCommand(
      'sii-cli.diffInteraction.quickDiff',
      () => this.showQuickDiffPicker()
    );

    // 关闭所有diff
    const closeAllDiffsCmd = vscode.commands.registerCommand(
      'sii-cli.diffInteraction.closeAllDiffs',
      () => this.closeAllDiffs()
    );

    // 切换diff装饰
    const toggleDecorationsCmd = vscode.commands.registerCommand(
      'sii-cli.diffInteraction.toggleDecorations',
      () => this.toggleDecorations()
    );

    // 复制diff到剪贴板
    const copyDiffCmd = vscode.commands.registerCommand(
      'sii-cli.diffInteraction.copyDiff',
      (uri?: vscode.Uri) => this.copyDiffToClipboard(uri)
    );

    this.disposables.push(
      showActiveDiffsCmd,
      quickDiffCmd,
      closeAllDiffsCmd,
      toggleDecorationsCmd,
      copyDiffCmd
    );
  }

  /**
   * 设置事件监听器
   */
  private setupEventListeners(): void {
    // 监听编辑器变化
    const activeEditorChangeListener = vscode.window.onDidChangeActiveTextEditor(editor => {
      this.updateActiveSession(editor);
      this.updateDecorations(editor);
    });

    // 监听文档变化
    const documentChangeListener = vscode.workspace.onDidChangeTextDocument(event => {
      this.handleDocumentChange(event);
    });

    // 监听标签页关闭
    const tabChangeListener = vscode.window.tabGroups.onDidChangeTabs(event => {
      this.handleTabChanges(event);
    });

    this.disposables.push(
      activeEditorChangeListener,
      documentChangeListener,
      tabChangeListener
    );
  }

  /**
   * 注册新的diff会话
   */
  registerDiffSession(change: SIIEnhancedFileChange, diffUri?: vscode.Uri): void {
    const sessionId = `${change.siiContext.sessionId}-${path.basename(change.base.filePath)}`;
    
    const session: DiffSession = {
      id: sessionId,
      filePath: change.base.filePath,
      change,
      diffUri,
      isActive: true,
      openedAt: Date.now()
    };

    this.activeDiffSessions.set(sessionId, session);
    this.updateStatusBar();
    
    this.logger(`Registered diff session: ${sessionId}`);
  }

  /**
   * 显示活跃diff会话的快速选择
   */
  private async showActiveDiffsQuickPick(): Promise<void> {
    const sessions = Array.from(this.activeDiffSessions.values());
    if (sessions.length === 0) {
      vscode.window.showInformationMessage('No active diff sessions');
      return;
    }

    const items: CustomQuickPickItem[] = sessions.map(session => {
      const fileName = path.basename(session.filePath);
      const timeStr = new Date(session.openedAt).toLocaleTimeString();
      const operation = session.change.siiContext.operation || 'modified';
      
      return {
        label: `🤖 ${fileName}`,
        description: `${operation} • ${timeStr}`,
        detail: `Session: ${session.change.siiContext.sessionId?.substring(0, 8)} • ${session.filePath}`,
        id: session.id
      };
    });

    const selected = await vscode.window.showQuickPick(items, {
      placeHolder: 'Select a diff session to view',
      matchOnDescription: true,
      matchOnDetail: true
    });

    if (selected && selected.id) {
      const session = this.activeDiffSessions.get(selected.id);
      if (session) {
        await this.focusOnDiffSession(session);
      }
    }
  }

  /**
   * 显示快速diff选择器
   */
  private async showQuickDiffPicker(): Promise<void> {
    const activeEditor = vscode.window.activeTextEditor;
    if (!activeEditor) {
      vscode.window.showInformationMessage('No active editor');
      return;
    }

    const filePath = activeEditor.document.uri.fsPath;
    const sessions = Array.from(this.activeDiffSessions.values())
      .filter(s => s.filePath === filePath);

    if (sessions.length === 0) {
      vscode.window.showInformationMessage('No diff sessions for current file');
      return;
    }

    if (sessions.length === 1) {
      await this.focusOnDiffSession(sessions[0]);
      return;
    }

    // 多个会话，显示选择器
    const items: CustomQuickPickItem[] = sessions.map(session => {
      const timeStr = new Date(session.openedAt).toLocaleTimeString();
      const operation = session.change.siiContext.operation || 'modified';
      
      return {
        label: `${operation} • ${timeStr}`,
        detail: `Command: ${session.change.siiContext.command}`,
        id: session.id
      };
    });

    const selected = await vscode.window.showQuickPick(items, {
      placeHolder: 'Select which diff to view'
    });

    if (selected && selected.id) {
      const session = this.activeDiffSessions.get(selected.id);
      if (session) {
        await this.focusOnDiffSession(session);
      }
    }
  }

  /**
   * 聚焦到diff会话
   */
  private async focusOnDiffSession(session: DiffSession): Promise<void> {
    try {
      // 重新打开diff视图
      await this.diffManager.showEnhancedDiff(session.change, {
        autoFocus: true,
        preview: false,
        siiContext: {
          sessionId: session.change.siiContext.sessionId,
          command: session.change.siiContext.command,
          operation: session.change.siiContext.operation
        }
      });

      session.isActive = true;
      this.updateStatusBar();
    } catch (error) {
      this.logger(`Failed to focus on diff session ${session.id}: ${error}`);
    }
  }

  /**
   * 关闭所有diff
   */
  private async closeAllDiffs(): Promise<void> {
    const diffTabs: vscode.Tab[] = [];
    
    // 查找所有diff标签页
    for (const tabGroup of vscode.window.tabGroups.all) {
      for (const tab of tabGroup.tabs) {
        if (tab.input instanceof vscode.TabInputTextDiff) {
          diffTabs.push(tab);
        }
      }
    }

    if (diffTabs.length === 0) {
      vscode.window.showInformationMessage('No diff tabs to close');
      return;
    }

    // 关闭diff标签页
    for (const tab of diffTabs) {
      await vscode.window.tabGroups.close(tab);
    }

    // 清理会话
    this.activeDiffSessions.clear();
    this.updateStatusBar();

    vscode.window.showInformationMessage(`Closed ${diffTabs.length} diff tabs`);
  }

  /**
   * 切换装饰显示
   */
  private toggleDecorations(): void {
    const config = vscode.workspace.getConfiguration('siiCli');
    const current = config.get<boolean>('fileWatcher.showDecorations', true);
    
    config.update('fileWatcher.showDecorations', !current, vscode.ConfigurationTarget.Workspace)
      .then(() => {
        const status = current ? 'disabled' : 'enabled';
        vscode.window.showInformationMessage(`SII CLI decorations ${status}`);
        
        // 刷新装饰
        const activeEditor = vscode.window.activeTextEditor;
        if (activeEditor) {
          this.updateDecorations(activeEditor);
        }
      });
  }

  /**
   * 复制diff到剪贴板
   */
  private async copyDiffToClipboard(uri?: vscode.Uri): Promise<void> {
    const activeEditor = vscode.window.activeTextEditor;
    const targetUri = uri || activeEditor?.document.uri;
    
    if (!targetUri) {
      vscode.window.showWarningMessage('No file to copy diff from');
      return;
    }

    // 查找相关的diff会话
    const sessions = Array.from(this.activeDiffSessions.values())
      .filter(s => s.filePath === targetUri.fsPath);

    if (sessions.length === 0) {
      vscode.window.showWarningMessage('No diff session found for this file');
      return;
    }

    const session = sessions[0]; // 使用最新的会话
    const change = session.change;
    
    // 生成diff文本
    let diffText = `# SII CLI Diff: ${path.basename(change.base.filePath)}\n\n`;
    diffText += `**Command:** ${change.siiContext.command}\n`;
    diffText += `**Operation:** ${change.siiContext.operation}\n`;
    diffText += `**Time:** ${new Date(change.base.timestamp).toLocaleString()}\n\n`;
    
    if (change.siiContext.diff?.unified) {
      diffText += '```diff\n';
      diffText += change.siiContext.diff.unified;
      diffText += '\n```\n';
    } else {
      diffText += '*(No diff data available)*\n';
    }

    await vscode.env.clipboard.writeText(diffText);
    vscode.window.showInformationMessage('Diff copied to clipboard');
  }

  /**
   * 更新活跃会话
   */
  private updateActiveSession(editor?: vscode.TextEditor): void {
    if (!editor) {
      return;
    }

    // 检查是否是diff编辑器
    const isDiffEditor = editor.document.uri.scheme === 'file' && 
                        editor.document.uri.fsPath.includes('sii-cli-diff-');

    // 更新会话状态
    for (const session of this.activeDiffSessions.values()) {
      session.isActive = session.filePath === editor.document.uri.fsPath || isDiffEditor;
    }

    this.updateStatusBar();
  }

  /**
   * 更新编辑器装饰
   */
  private updateDecorations(editor?: vscode.TextEditor): void {
    if (!editor) {
      return;
    }

    const config = vscode.workspace.getConfiguration('siiCli');
    const showDecorations = config.get<boolean>('fileWatcher.showDecorations', true);
    
    if (!showDecorations) {
      editor.setDecorations(this.decorationType, []);
      return;
    }

    // 检查是否有相关的diff会话
    const sessions = Array.from(this.activeDiffSessions.values())
      .filter(s => s.filePath === editor.document.uri.fsPath);

    if (sessions.length === 0) {
      editor.setDecorations(this.decorationType, []);
      return;
    }

    // 创建装饰范围（这里简单地在第一行显示标记）
    const decorations: vscode.DecorationOptions[] = [{
      range: new vscode.Range(0, 0, 0, 0),
      hoverMessage: this.createHoverMessage(sessions)
    }];

    editor.setDecorations(this.decorationType, decorations);
  }

  /**
   * 创建悬停消息
   */
  private createHoverMessage(sessions: DiffSession[]): vscode.MarkdownString {
    const md = new vscode.MarkdownString();
    md.isTrusted = true;
    
    md.appendMarkdown('## 🤖 SII CLI Changes\n\n');
    
    for (const session of sessions) {
      const timeStr = new Date(session.openedAt).toLocaleTimeString();
      const operation = session.change.siiContext.operation || 'modified';
      const command = session.change.siiContext.command || 'Unknown command';
      
      md.appendMarkdown(`**${operation}** at ${timeStr}\n`);
      md.appendMarkdown(`Command: \`${command}\`\n\n`);
    }
    
    md.appendMarkdown('[View Diff](command:sii-cli.diffInteraction.quickDiff)');
    
    return md;
  }

  /**
   * 处理文档变化
   */
  private handleDocumentChange(event: vscode.TextDocumentChangeEvent): void {
    // 如果文档被修改，标记相关会话为可能过期
    const sessions = Array.from(this.activeDiffSessions.values())
      .filter(s => s.filePath === event.document.uri.fsPath);

    for (const session of sessions) {
      // 可以在这里添加逻辑来处理文件变化后的diff更新
      this.logger(`Document changed for session ${session.id}`);
    }
  }

  /**
   * 处理标签页变化
   */
  private handleTabChanges(event: vscode.TabChangeEvent): void {
    // 检查是否有diff标签页被关闭
    for (const tab of event.closed) {
      if (tab.input instanceof vscode.TabInputTextDiff) {
        // 查找并清理相关会话
        this.cleanupClosedDiffSession(tab);
      }
    }

    this.updateStatusBar();
  }

  /**
   * 清理已关闭的diff会话
   */
  private cleanupClosedDiffSession(tab: vscode.Tab): void {
    // 这里可以根据tab的信息查找并清理相关会话
    // 简单实现：清理非活跃会话
    const now = Date.now();
    for (const [sessionId, session] of this.activeDiffSessions) {
      if (now - session.openedAt > 60000) { // 超过1分钟未活跃
        this.activeDiffSessions.delete(sessionId);
        this.logger(`Cleaned up inactive session: ${sessionId}`);
      }
    }
  }

  /**
   * 更新状态栏
   */
  private updateStatusBar(): void {
    const activeCount = Array.from(this.activeDiffSessions.values())
      .filter(s => s.isActive).length;
    const totalCount = this.activeDiffSessions.size;

    if (totalCount === 0) {
      this.statusBarItem.hide();
      return;
    }

    this.statusBarItem.text = `🤖 ${activeCount}/${totalCount} diffs`;
    this.statusBarItem.show();
  }

  /**
   * 清理指定会话
   */
  cleanupSession(sessionId: string): void {
    this.activeDiffSessions.delete(sessionId);
    this.updateStatusBar();
    this.logger(`Cleaned up session: ${sessionId}`);
  }

  /**
   * 获取统计信息
   */
  getStats() {
    return {
      totalSessions: this.activeDiffSessions.size,
      activeSessions: Array.from(this.activeDiffSessions.values()).filter(s => s.isActive).length
    };
  }

  /**
   * 清理所有资源
   */
  dispose(): void {
    this.statusBarItem.dispose();
    this.decorationType.dispose();
    this.disposables.forEach(d => d.dispose());
    this.activeDiffSessions.clear();
  }
}