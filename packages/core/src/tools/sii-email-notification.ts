/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Type } from '@google/genai';
import { Config } from '../config/config.js';
import { getErrorMessage } from '../utils/errors.js';
import { SchemaValidator } from '../utils/schemaValidator.js';
import { SIIClient } from './sii-client.js';
import {
    BaseTool,
    Icon,
    ToolResult,
} from './tools.js';

export type NotificationEvent =
  | 'critical_failure'
  | 'long_running_completed'
  | 'need_user_action';

export interface SIIEmailNotificationParams {
  // 使用约束与触发条件
  user_requested?: boolean; // 用户明确要求
  user_remote_monitoring?: boolean; // 用户提到远离现场
  event: NotificationEvent; // 实际触发事件（必须）

  // 邮件内容（可选：传 raw_content 或结构化字段）
  subject?: string;
  raw_content?: string; // 如果提供，则直接使用此内容
  background?: string; // 前因背景说明
  current_status?: string; // 当前状态
  result_summary?: string; // 结果摘要（成功/失败信息）
  errors?: string[]; // 具体的错误信息
  next_steps?: string[]; // 建议的下一步操作
  sender_name?: string; // 发送者名称
}

/**
 * Send important email notifications via SII backend. This tool is constrained:
 * - Only send when user explicitly asked OR user is away and needs remote monitoring;
 *   AND one of these occurs: critical failure, long-running job completed, or user action required.
 * - Avoid frequent/low-signal notifications; use only for important events.
 * - Email content must include: background, current status, errors or result summary, and next steps.
 */
export class SIIEmailNotificationTool extends BaseTool<
  SIIEmailNotificationParams,
  ToolResult
> {
  static readonly Name = 'sii_email_notification';

  private siiClient: SIIClient;

  constructor(private readonly config: Config) {
    super(
      SIIEmailNotificationTool.Name,
      'SII Email Notification',
      'Send important email notifications to the authenticated user via SII. Only use when the user explicitly requests or indicates remote monitoring AND an important event occurs (critical failure, long-running job completed, or action required). Avoid frequent notifications. Include full context so the user needs no follow-up to understand the situation.',
      Icon.LightBulb,
      {
        type: Type.OBJECT,
        properties: {
          user_requested: {
            type: Type.BOOLEAN,
            description:
              'Whether the user explicitly requested an email notification for this task/session.',
          },
          user_remote_monitoring: {
            type: Type.BOOLEAN,
            description:
              'Whether the user indicated they are away and need remote monitoring notifications.',
          },
          event: {
            type: Type.STRING,
            enum: ['critical_failure', 'long_running_completed', 'need_user_action'],
            description:
              'The event that triggers the notification. Email will be sent only when preconditions are satisfied.',
          },
          subject: {
            type: Type.STRING,
            description:
              'Optional email subject. If omitted, a suitable subject will be generated from the event.',
          },
          raw_content: {
            type: Type.STRING,
            description:
              'Optional raw content to embed directly into the email. If provided, structured fields are ignored.',
          },
          background: { type: Type.STRING, description: 'Background and cause.' },
          current_status: { type: Type.STRING, description: 'Current state.' },
          result_summary: {
            type: Type.STRING,
            description: 'Result summary (success/failure and key metrics).',
          },
          errors: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Specific error details if any.',
          },
          next_steps: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Suggested next actions for the user (if applicable).',
          },
          sender_name: {
            type: Type.STRING,
            description: 'Optional sender display name. Default: "SII CLI Agent".',
          },
        },
        required: ['event'],
      },
    );

    this.siiClient = new SIIClient(this.config);
  }

  validateToolParams(params: SIIEmailNotificationParams): string | null {
    const errors = SchemaValidator.validate(this.schema.parameters, params);
    if (errors) return errors;

    // 认证检查（使用 SIIClient 登录）
    const username = process.env.SII_USERNAME;
    const password = process.env.SII_PASSWORD;
    if (!username || !password) {
      return 'SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.';
    }

    // 触发条件约束：必须先满足用户请求或远程监控
    const precondition = !!(params.user_requested || params.user_remote_monitoring);
    if (!precondition) {
      return 'Precondition not met: Only send when the user explicitly requested notifications or indicated remote monitoring.';
    }

    // 事件必须是重要事件之一
    if (!params.event) {
      return "Missing required 'event' parameter.";
    }

    // 内容完整性：若没有 raw_content，则至少提供若干结构化字段以保证信息完整
    const hasStructuredContent =
      !!(
        params.background ||
        params.current_status ||
        params.result_summary ||
        (params.errors && params.errors.length > 0) ||
        (params.next_steps && params.next_steps.length > 0)
      );

    if (!params.raw_content && !hasStructuredContent) {
      return 'Insufficient content: Provide raw_content or structured fields like background/current_status/result_summary/errors/next_steps.';
    }

    return null;
  }

  getDescription(params: SIIEmailNotificationParams): string {
    const reason = params.event.replaceAll('_', ' ');
    const subject = params.subject || this.generateSubject(params.event);
    const pre = params.user_requested ? 'user_requested' : params.user_remote_monitoring ? 'remote_monitor' : 'unspecified';
    return `Prepare to send an important email (reason: ${reason}; precondition: ${pre}; subject: "${subject}")`;
  }



  async execute(
    params: SIIEmailNotificationParams,
    signal: AbortSignal,
  ): Promise<ToolResult> {
    const validationError = this.validateToolParams(params);
    if (validationError) {
      return {
        llmContent: `Error: Invalid parameters provided. Reason: ${validationError}`,
        returnDisplay: validationError,
      };
    }

    try {
      const url = `${this.siiClient.getBaseUrl()}/email/cli-notification`;
      const token = await this.siiClient.ensureValidToken();

      const subject = params.subject || this.generateSubject(params.event);
      const content = params.raw_content || this.generateContent(params);
      const senderName = params.sender_name || 'SII CLI Agent';

      const response = await this.siiClient.makeRequestWithRetry(async () => {
        return fetch(url, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ subject, content, sender_name: senderName }),
          signal,
        });
      });

      if (!response.ok) {
        const errorText = await response.text().catch(() => 'No response body');
        throw new Error(
          `Email API returned status ${response.status}: ${response.statusText}. Response: ${errorText}`,
        );
      }

      const result = await response.json().catch(() => ({} as any));
      if (result && result.success) {
        const msg = result.message || 'Email notification sent successfully.';
        const sentAt = result.sent_at ? `\nSent at: ${result.sent_at}` : '';
        const display = `✅ ${msg}${sentAt}`;
        return {
          llmContent: `Email notification sent. Subject: "${subject}"\n${display}`,
          returnDisplay: display,
        };
      } else if (result && result.success === false) {
        const msg = result.message || 'Unknown failure from email service.';
        return {
          llmContent: `Error: Email service reported failure. ${msg}`,
          returnDisplay: `❌ Email not sent: ${msg}`,
        };
      }

      // Fallback when response body is unexpected
      return {
        llmContent: `Email notification attempted. Subject: "${subject}"`,
        returnDisplay: 'Email notification attempted (unknown response).',
      };
    } catch (error: unknown) {
      const errorMessage = `Error during SII email notification: ${getErrorMessage(error)}`;
      console.error(errorMessage, error);
      return {
        llmContent: `Error: ${errorMessage}`,
        returnDisplay: `Error sending email notification.`,
      };
    }
  }

  private generateSubject(event: NotificationEvent): string {
    switch (event) {
      case 'critical_failure':
        return '[Alert] Critical issue detected';
      case 'long_running_completed':
        return '[Info] Long-running job completed';
      case 'need_user_action':
        return '[Action Required] Next step needed';
      default:
        return 'Notification from SII CLI';
    }
  }

  private generateContent(params: SIIEmailNotificationParams): string {
    const lines: string[] = [];
    const now = new Date().toISOString();

    lines.push('SII CLI 邮件通知');
    lines.push('');
    lines.push(`触发事件: ${params.event}`);
    lines.push(`发送时间: ${now}`);
    lines.push('');

    if (params.background) {
      lines.push('【前因背景】');
      lines.push(params.background.trim());
      lines.push('');
    }

    if (params.current_status) {
      lines.push('【当前状态】');
      lines.push(params.current_status.trim());
      lines.push('');
    }

    if (params.result_summary) {
      lines.push('【结果摘要】');
      lines.push(params.result_summary.trim());
      lines.push('');
    }

    if (params.errors && params.errors.length > 0) {
      lines.push('【错误详情】');
      for (const e of params.errors) {
        lines.push(`- ${e}`);
      }
      lines.push('');
    }

    if (params.next_steps && params.next_steps.length > 0) {
      lines.push('【建议的下一步】');
      for (const ns of params.next_steps) {
        lines.push(`- ${ns}`);
      }
      lines.push('');
    }

    lines.push('（系统说明：本通知遵循“先决条件+重要事件”约束，仅在必要时发送，避免频繁打扰。）');

    return lines.join('\n');
  }
}

