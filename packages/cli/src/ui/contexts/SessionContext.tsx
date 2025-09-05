/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';

import {
  Config,
  conversationLogger,
  getCoreSystemPrompt,
  getTokenTracker,
  ModelMetrics,
  SessionMetrics,
  uiTelemetryService
} from '@gair/sii-cli-core';
import { notify } from '../utils/globalNotifications.js';
import { taskInterruptionManager } from '../utils/taskInterruptionManager.js';

// --- Interface Definitions ---

export type { ModelMetrics, SessionMetrics };

export interface SessionStatsState {
  sessionStartTime: Date;
  metrics: SessionMetrics;
  lastPromptTokenCount: number;
  currentSessionTokenCount: number; // 新增：当前会话的总 token 数量
  promptCount: number;
}

export interface ComputedSessionStats {
  totalApiTime: number;
  totalToolTime: number;
  agentActiveTime: number;
  apiTimePercent: number;
  toolTimePercent: number;
  cacheEfficiency: number;
  totalDecisions: number;
  successRate: number;
  agreementRate: number;
  totalCachedTokens: number;
  totalPromptTokens: number;
}

// Defines the final "value" of our context, including the state
// and the functions to update it.
interface SessionStatsContextValue {
  stats: SessionStatsState;
  startNewPrompt: () => void;
  getPromptCount: () => number;
  resetSession: () => void;
  startConversationLogging: () => Promise<void>;
}

// --- Context Definition ---

const SessionStatsContext = createContext<SessionStatsContextValue | undefined>(
  undefined,
);

// --- Provider Component ---

export const SessionStatsProvider: React.FC<{
  children: React.ReactNode;
  config: Config;
}> = ({ children, config }) => {
  const [stats, setStats] = useState<SessionStatsState>({
    sessionStartTime: new Date(),
    metrics: uiTelemetryService.getMetrics(),
    lastPromptTokenCount: 0,
    currentSessionTokenCount: 0,
    promptCount: 0,
  });

  // Initialize conversation logger configuration (but don't start session yet)
  useEffect(() => {
    // Set the config to initialize the global conversation logger
    conversationLogger.setConfig(config);

    // Clean up on unmount
    return () => {
      conversationLogger.endSession();
    };
  }, [config]);

  // 30秒冷却的单弹窗系统状态
  const lastPopupTimeRef = useRef<number>(0);
  const activePopupRef = useRef<boolean>(false);

  // 自动压缩状态
  const isCompressingRef = useRef<boolean>(false);

  // 任务中断与恢复状态
  const interruptedTaskRef = useRef<{
    type: 'model_execution' | 'tool_execution';
    context: any;
    resumeCallback?: () => Promise<void>;
    timestamp: number;
  } | null>(null);

  useEffect(() => {
    const handleUpdate = ({
      metrics,
      lastPromptTokenCount,
      currentSessionTokenCount,
    }: {
      metrics: SessionMetrics;
      lastPromptTokenCount: number;
      currentSessionTokenCount: number;
    }) => {
      setStats((prevState) => ({
        ...prevState,
        metrics,
        lastPromptTokenCount,
        currentSessionTokenCount,
      }));
    };

    // 提取警告通知逻辑为独立方法
    const showCompressionWarning = (payload: any, now: number, COOLDOWN_MS: number) => {
      // 门控机制：检查是否已有活跃弹窗或在冷却期内
      if (activePopupRef.current || (now - lastPopupTimeRef.current) < COOLDOWN_MS) {
        console.log(`🚫 压缩弹窗被门控阻止: 活跃=${activePopupRef.current}, 冷却剩余=${Math.max(0, COOLDOWN_MS - (now - lastPopupTimeRef.current))}ms`);
        return;
      }

      // 设置门控状态
      activePopupRef.current = true;
      lastPopupTimeRef.current = now;

      const title = payload.urgent ? 'Context Nearly Full' : 'Consider Compressing Context';
      const msg =
        `Model ${payload.model}: ${(payload.usage * 100).toFixed(1)}% used\n` +
        `Current ${payload.currentTokens.toLocaleString()} / Limit ${payload.tokenLimit.toLocaleString()} tokens` +
        (payload.estimatedSavings ? `\nEstimated savings: ~${payload.estimatedSavings.toLocaleString()} tokens` : '') +
        `\n\nTip: you can run /compress to compress the context.`;

      // 显示通知，并在通知结束后重置门控
      notify.warning(title, msg, 5000);

      // 5秒后重置活跃状态（通知显示时间）
      setTimeout(() => {
        activePopupRef.current = false;
      }, 5000);
    };

    const handleCompression = async (payload: {
      model: string;
      usage: number;
      currentTokens: number;
      tokenLimit: number;
      estimatedSavings?: number;
      urgent: boolean;
    }) => {
      const now = Date.now();
      const COOLDOWN_MS = 30000; // 30秒冷却时间

      // 自动压缩逻辑：当urgent=true（≥80%）时自动触发压缩
      if (payload.urgent && !isCompressingRef.current && !taskInterruptionManager.isCurrentlyCompressing()) {
        console.log(`🤖 自动压缩触发: 使用率${(payload.usage * 100).toFixed(1)}%`);

        isCompressingRef.current = true;

        // 发出压缩开始事件，供 App 层禁用输入与显示状态
        uiTelemetryService.emit('compression:started', {
          model: payload.model,
          usage: payload.usage,
          currentTokens: payload.currentTokens,
          tokenLimit: payload.tokenLimit,
          timestamp: Date.now()
        });

        // 使用任务中断管理器执行智能压缩
        const result = await taskInterruptionManager.executeAutoCompressionWithResume(async () => {
          try {
            const promptId = `auto-compress-${Date.now()}`;
            const compressed = await config.getGeminiClient()?.tryCompressChat(promptId, true);

            if (compressed) {
              // 立即更新TokenTracker，避免UI卡在90%
              getTokenTracker().recordCompression(compressed.originalTokenCount, compressed.newTokenCount);

              console.log(`✅ 自动压缩成功: ${compressed.originalTokenCount} → ${compressed.newTokenCount} tokens`);

              // 注意：不在这里显示成功通知，由 App.tsx 的 compression:finished 事件处理
              // 避免重复通知

              return {
                success: true,
                originalTokenCount: compressed.originalTokenCount,
                newTokenCount: compressed.newTokenCount
              };
            } else {
              console.warn('⚠️ 自动压缩失败：无法压缩');
              return { success: false };
            }
          } catch (error) {
            console.error('❌ 自动压缩出错:', error);
            return { success: false };
          }
        });

        // 发出压缩结束事件
        uiTelemetryService.emit('compression:finished', {
          success: !!result?.success,
          originalTokenCount: result?.originalTokenCount,
          newTokenCount: result?.newTokenCount,
          timestamp: Date.now()
        });

        // 如果压缩失败，显示警告通知
        if (!result?.success) {
          showCompressionWarning(payload, now, COOLDOWN_MS);
        }

        isCompressingRef.current = false;
        return;
      }

      // 非紧急情况或压缩中，显示警告通知
      showCompressionWarning(payload, now, COOLDOWN_MS);
    };

    // Configure uiTelemetryService with config
    uiTelemetryService.setConfig(config);

    uiTelemetryService.on('update', handleUpdate);
    uiTelemetryService.on('token:compression', handleCompression);
    // Set initial state
    handleUpdate({
      metrics: uiTelemetryService.getMetrics(),
      lastPromptTokenCount: uiTelemetryService.getLastPromptTokenCount(),
      currentSessionTokenCount:
        uiTelemetryService.getCurrentSessionTokenCount(),
    });

    return () => {
      uiTelemetryService.off('update', handleUpdate);
      uiTelemetryService.off('token:compression', handleCompression);
    };
  }, [config]);

  const startNewPrompt = useCallback(() => {
    setStats((prevState) => ({
      ...prevState,
      promptCount: prevState.promptCount + 1,
    }));
  }, []);

  const getPromptCount = useCallback(
    () => stats.promptCount,
    [stats.promptCount],
  );

  const resetSession = useCallback(() => {
    setStats({
      sessionStartTime: new Date(),
      metrics: uiTelemetryService.getMetrics(),
      lastPromptTokenCount: uiTelemetryService.getLastPromptTokenCount(),
      currentSessionTokenCount:
        uiTelemetryService.getCurrentSessionTokenCount(),
      promptCount: 0,
    });
  }, []);

  const startConversationLogging = useCallback(async () => {
    if (conversationLogger.isLoggingEnabled()) {
      const authType = config.getContentGeneratorConfig()?.authType;
      // Only start if we have a valid authentication type
      if (authType) {
        const model = config.getModel();
        const sessionId = config.getSessionId();

        // Get system instruction from prompts - use the actual resolved system prompt
        const systemInstruction = await getCoreSystemPrompt();

        // Get available tools for the session
        try {
          const toolRegistry = await config.getToolRegistry();
          const tools = toolRegistry.getAllTools().map(tool => ({
            name: tool.name,
            description: tool.description,
            parameters: tool.schema.parameters,
          }));

          conversationLogger.startSession(
            sessionId,
            model,
            authType.toString(),
            systemInstruction,
            tools,
          );
        } catch (error) {
          // If tool registry fails, start session without tools
          console.warn('Failed to get tool registry for conversation logging:', error);
          conversationLogger.startSession(
            sessionId,
            model,
            authType.toString(),
            systemInstruction,
          );
        }
      }
    }
  }, [config]);

  const value = useMemo(
    () => ({
      stats,
      startNewPrompt,
      getPromptCount,
      resetSession,
      startConversationLogging,
    }),
    [
      stats,
      startNewPrompt,
      getPromptCount,
      resetSession,
      startConversationLogging,
    ],
  );

  return (
    <SessionStatsContext.Provider value={value}>
      {children}
    </SessionStatsContext.Provider>
  );
};

// --- Consumer Hook ---

export const useSessionStats = () => {
  const context = useContext(SessionStatsContext);
  if (context === undefined) {
    throw new Error(
      'useSessionStats must be used within a SessionStatsProvider',
    );
  }
  return context;
};
