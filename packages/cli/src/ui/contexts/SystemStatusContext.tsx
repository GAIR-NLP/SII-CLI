/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import React, {
  createContext,
  ReactNode,
  useCallback,
  useContext,
  useState,
} from 'react';

export interface SystemStatus {
  id: string;
  type: 'streaming' | 'auth' | 'network' | 'config' | 'general';
  level: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message?: string;
  timestamp: Date;
  persistent: boolean; // 是否持久显示
}

interface SystemStatusContextType {
  statuses: SystemStatus[];
  addStatus: (status: Omit<SystemStatus, 'id' | 'timestamp'>) => string;
  updateStatus: (id: string, updates: Partial<SystemStatus>) => void;
  removeStatus: (id: string) => void;
  clearStatuses: (type?: SystemStatus['type']) => void;
  getLatestStatus: (type: SystemStatus['type']) => SystemStatus | null;
}

const SystemStatusContext = createContext<SystemStatusContextType | undefined>(
  undefined,
);

export const useSystemStatus = () => {
  const context = useContext(SystemStatusContext);
  if (!context) {
    throw new Error(
      'useSystemStatus must be used within a SystemStatusProvider',
    );
  }
  return context;
};

interface SystemStatusProviderProps {
  children: ReactNode;
}

export const SystemStatusProvider: React.FC<SystemStatusProviderProps> = ({
  children,
}) => {
  const [statuses, setStatuses] = useState<SystemStatus[]>([]);

  const addStatus = useCallback(
    (status: Omit<SystemStatus, 'id' | 'timestamp'>) => {
      const id = `status-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const newStatus: SystemStatus = {
        ...status,
        id,
        timestamp: new Date(),
      };

      setStatuses((prev) => {
        // 如果是同类型的持久状态，替换旧的
        if (newStatus.persistent) {
          const filtered = prev.filter(
            (s) => !(s.type === newStatus.type && s.persistent),
          );
          return [...filtered, newStatus];
        }
        // 非持久状态直接添加
        return [...prev, newStatus];
      });

      return id;
    },
    [],
  );

  const updateStatus = useCallback(
    (id: string, updates: Partial<SystemStatus>) => {
      setStatuses((prev) =>
        prev.map((status) =>
          status.id === id ? { ...status, ...updates } : status,
        ),
      );
    },
    [],
  );

  const removeStatus = useCallback((id: string) => {
    setStatuses((prev) => prev.filter((status) => status.id !== id));
  }, []);

  const clearStatuses = useCallback((type?: SystemStatus['type']) => {
    if (type) {
      setStatuses((prev) => prev.filter((status) => status.type !== type));
    } else {
      setStatuses([]);
    }
  }, []);

  const getLatestStatus = useCallback(
    (type: SystemStatus['type']) => {
      const typeStatuses = statuses.filter((s) => s.type === type);
      return typeStatuses.length > 0
        ? typeStatuses[typeStatuses.length - 1]
        : null;
    },
    [statuses],
  );

  return (
    <SystemStatusContext.Provider
      value={{
        statuses,
        addStatus,
        updateStatus,
        removeStatus,
        clearStatuses,
        getLatestStatus,
      }}
    >
      {children}
    </SystemStatusContext.Provider>
  );
};

// 便捷的状态管理hooks
export const useSystemStatusHelpers = () => {
  const { addStatus, getLatestStatus } = useSystemStatus();

  return {
    // 流式状态管理
    setStreamingStatus: (
      status: 'enabled' | 'disabled' | 'fallback',
      message?: string,
    ) => {
      const statusMap = {
        enabled: {
          level: 'success' as const,
          title: '🚀 流式模式',
          message: message || '流式响应已启用',
        },
        disabled: {
          level: 'warning' as const,
          title: '🚫 非流式模式',
          message: message || '已切换到非流式模式',
        },
        fallback: {
          level: 'warning' as const,
          title: '🔄 流式回退',
          message: message || '流式失败，已回退到非流式',
        },
      };

      return addStatus({
        type: 'streaming',
        persistent: true,
        ...statusMap[status],
      });
    },

    // 认证状态管理
    setAuthStatus: (
      status: 'success' | 'failed' | 'checking',
      method?: string,
      message?: string,
    ) => {
      const statusMap = {
        success: {
          level: 'success' as const,
          title: '🔐 认证成功',
          message: message || `已通过 ${method} 认证`,
        },
        failed: {
          level: 'error' as const,
          title: '🔐 认证失败',
          message: message || `${method} 认证失败`,
        },
        checking: {
          level: 'info' as const,
          title: '🔐 检查认证',
          message: message || '正在验证认证状态',
        },
      };

      return addStatus({
        type: 'auth',
        persistent: true,
        ...statusMap[status],
      });
    },

    // 网络状态管理
    setNetworkStatus: (
      status: 'connected' | 'error' | 'timeout',
      message?: string,
    ) => {
      const statusMap = {
        connected: {
          level: 'success' as const,
          title: '🌐 网络正常',
          message: message || '网络连接正常',
        },
        error: {
          level: 'error' as const,
          title: '🌐 网络错误',
          message: message || '网络连接异常',
        },
        timeout: {
          level: 'warning' as const,
          title: '🌐 网络超时',
          message: message || '网络请求超时',
        },
      };

      return addStatus({
        type: 'network',
        persistent: true,
        ...statusMap[status],
      });
    },

    // 获取当前状态
    getCurrentStreamingStatus: () => getLatestStatus('streaming'),
    getCurrentAuthStatus: () => getLatestStatus('auth'),
    getCurrentNetworkStatus: () => getLatestStatus('network'),
  };
};
