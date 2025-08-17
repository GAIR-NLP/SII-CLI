/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Box, Text } from 'ink';
import React from 'react';
import { Colors } from '../colors.js';
import {
  Notification,
  useNotifications,
} from '../contexts/NotificationContext.js';

interface NotificationItemProps {
  notification: Notification;
  onDismiss: (id: string) => void;
}

const NotificationItem: React.FC<NotificationItemProps> = ({
  notification,
  onDismiss,
}) => {
  const getTypeColor = (type: Notification['type']) => {
    switch (type) {
      case 'success':
        return Colors.AccentGreen;
      case 'warning':
        return Colors.AccentYellow;
      case 'error':
        return Colors.AccentRed;
      case 'info':
      default:
        return Colors.AccentBlue;
    }
  };

  const getTypeIcon = (type: Notification['type']) => {
    switch (type) {
      case 'success':
        return '[OK]';
      case 'warning':
        return '[WARN]';
      case 'error':
        return '[ERROR]';
      case 'info':
      default:
        return '[INFO]';
    }
  };

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={getTypeColor(notification.type)}
      paddingX={1}
      paddingY={0}
      marginBottom={1}
      width="100%"
    >
      <Box justifyContent="space-between" alignItems="center">
        <Box alignItems="center">
          <Text color={getTypeColor(notification.type)}>
            {getTypeIcon(notification.type)} {notification.title}
          </Text>
        </Box>
        <Text color={Colors.Gray} dimColor>
          {notification.timestamp.toLocaleTimeString()}
        </Text>
      </Box>
      {notification.message && (
        <Box marginTop={0}>
          <Text color={Colors.Gray}>{notification.message}</Text>
        </Box>
      )}
    </Box>
  );
};

interface NotificationDisplayProps {
  maxVisible?: number;
  position?: 'top' | 'bottom';
}

export const NotificationDisplay: React.FC<NotificationDisplayProps> = ({
  maxVisible = 3,
  position = 'top',
}) => {
  const { notifications, removeNotification } = useNotifications();

  // Show only the most recent notifications
  const visibleNotifications = notifications.slice(-maxVisible).reverse(); // Show newest first

  if (visibleNotifications.length === 0) {
    return null;
  }

  return (
    <Box flexDirection="column" width="100%">
      {visibleNotifications.map((notification) => (
        <NotificationItem
          key={notification.id}
          notification={notification}
          onDismiss={removeNotification}
        />
      ))}
    </Box>
  );
};

// Compact notification for footer
export const FooterNotificationIndicator: React.FC = () => {
  const { notifications } = useNotifications();

  // Show only active notifications (recent ones)
  const activeNotifications = notifications.filter(
    (n) => Date.now() - n.timestamp.getTime() < 10000, // Last 10 seconds
  );

  if (activeNotifications.length === 0) {
    return null;
  }

  const latestNotification =
    activeNotifications[activeNotifications.length - 1];

  const getTypeColor = (type: Notification['type']) => {
    switch (type) {
      case 'success':
        return Colors.AccentGreen;
      case 'warning':
        return Colors.AccentYellow;
      case 'error':
        return Colors.AccentRed;
      case 'info':
      default:
        return Colors.AccentBlue;
    }
  };

  const getTypeIcon = (type: Notification['type']) => {
    switch (type) {
      case 'success':
        return '[OK]';
      case 'warning':
        return '[WARN]';
      case 'error':
        return '[ERROR]';
      case 'info':
      default:
        return '[INFO]';
    }
  };

  return (
    <Box alignItems="center">
      <Text color={getTypeColor(latestNotification.type)}>
        {getTypeIcon(latestNotification.type)} {latestNotification.title}
      </Text>
      <Text color={Colors.Gray}> | </Text>
    </Box>
  );
};
