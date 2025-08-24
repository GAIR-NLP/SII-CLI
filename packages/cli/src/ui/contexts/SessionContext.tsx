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
    useState,
} from 'react';

import {
    Config,
    conversationLogger,
    getCoreSystemPrompt,
    ModelMetrics,
    SessionMetrics,
    uiTelemetryService,
} from '@gair/sii-cli-core';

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

    // Configure uiTelemetryService with config
    uiTelemetryService.setConfig(config);

    uiTelemetryService.on('update', handleUpdate);
    // Set initial state
    handleUpdate({
      metrics: uiTelemetryService.getMetrics(),
      lastPromptTokenCount: uiTelemetryService.getLastPromptTokenCount(),
      currentSessionTokenCount:
        uiTelemetryService.getCurrentSessionTokenCount(),
    });

    return () => {
      uiTelemetryService.off('update', handleUpdate);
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
