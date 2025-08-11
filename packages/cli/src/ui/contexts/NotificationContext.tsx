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
  useEffect,
  useState,
} from 'react';
import { globalNotifications } from '../utils/globalNotifications.js';

export interface Notification {
  id: string;
  type: 'info' | 'warning' | 'error' | 'success';
  title: string;
  message?: string;
  duration?: number; // in milliseconds, 0 means persistent
  timestamp: Date;
}

interface NotificationContextType {
  notifications: Notification[];
  addNotification: (
    notification: Omit<Notification, 'id' | 'timestamp'>,
  ) => string;
  removeNotification: (id: string) => void;
  clearNotifications: () => void;
}

const NotificationContext = createContext<NotificationContextType | undefined>(
  undefined,
);

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error(
      'useNotifications must be used within a NotificationProvider',
    );
  }
  return context;
};

interface NotificationProviderProps {
  children: ReactNode;
}

export const NotificationProvider: React.FC<NotificationProviderProps> = ({
  children,
}) => {
  const [notifications, setNotifications] = useState<Notification[]>([]);

  const addNotification = useCallback(
    (notification: Omit<Notification, 'id' | 'timestamp'>) => {
      const id = `notification-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const newNotification: Notification = {
        ...notification,
        id,
        timestamp: new Date(),
        duration: notification.duration ?? 5000, // Default 5 seconds
      };

      setNotifications((prev) => [...prev, newNotification]);

      // Auto-remove notification after duration (if not persistent)
      if (newNotification.duration && newNotification.duration > 0) {
        setTimeout(() => {
          removeNotification(id);
        }, newNotification.duration);
      }

      return id;
    },
    [],
  );

  const removeNotification = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.filter((notification) => notification.id !== id),
    );
  }, []);

  const clearNotifications = useCallback(() => {
    setNotifications([]);
  }, []);

  // 初始化全局通知管理器
  useEffect(() => {
    globalNotifications.initialize(addNotification);
  }, [addNotification]);

  return (
    <NotificationContext.Provider
      value={{
        notifications,
        addNotification,
        removeNotification,
        clearNotifications,
      }}
    >
      {children}
    </NotificationContext.Provider>
  );
};

// Convenience hooks for different notification types
export const useNotificationHelpers = () => {
  const { addNotification } = useNotifications();

  return {
    showInfo: (title: string, message?: string, duration?: number) =>
      addNotification({ type: 'info', title, message, duration }),

    showWarning: (title: string, message?: string, duration?: number) =>
      addNotification({ type: 'warning', title, message, duration }),

    showError: (title: string, message?: string, duration?: number) =>
      addNotification({ type: 'error', title, message, duration }),

    showSuccess: (title: string, message?: string, duration?: number) =>
      addNotification({ type: 'success', title, message, duration }),

    showStreamingFallback: (errorMessage: string) =>
      addNotification({
        type: 'warning',
        title: '🔄 切换到非流式模式',
        message: `流式请求失败，自动回退: ${errorMessage}`,
        duration: 3000,
      }),

    showStreamingDisabled: () =>
      addNotification({
        type: 'info',
        title: '🚫 流式模式已禁用',
        message: '多次失败后已切换到非流式模式',
        duration: 4000,
      }),
  };
};
