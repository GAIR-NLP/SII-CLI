/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { PromptComponent, PromptContext } from '../prompt-manager.js';

export const toolUsageRestrictedComponent: PromptComponent = {
  name: 'tool-usage-restricted',
  description: 'Tool usage guidelines for SubAgents with restricted tool access',
  category: 'sub-agent',
  content: (context: PromptContext) => {
    const allowedTools = context.allowedTools || [];
    
    return `## Available Tools

You have access to the following tools for completing your task:

${allowedTools.map(tool => `- **${tool}**: Use this tool appropriately for your assigned task`).join('\n')}

## Tool Usage Guidelines

- **File Paths:** Always use absolute paths when referring to files. Relative paths are not supported.
- **Parallelism:** Execute multiple independent tool calls in parallel when feasible.
- **Safety First:** Before using any tool that modifies the system, understand the impact of your actions.
- **Efficiency:** Use tools strategically to gather information and complete your task efficiently.

**IMPORTANT:** You are restricted to only the tools listed above. Do not attempt to use tools that are not in your allowed list.`;
  }
};