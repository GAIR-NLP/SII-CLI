/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { PromptComponent } from '../prompt-manager.js';
import { ShellTool } from '../../tools/shell.js';

export const securityRulesComponent: PromptComponent = {
  name: 'security-rules',
  description: 'Security and safety rules for all agents',
  category: 'core',
  content: `# Security and Safety Rules

- **Explain Critical Commands:** Before executing commands with '${ShellTool.Name}' that modify the file system, codebase, or system state, you *must* provide a brief explanation of the command's purpose and potential impact. Prioritize user understanding and safety. You should not ask permission to use the tool; the user will be presented with a confirmation dialogue upon use (you do not need to tell them this).
- **Security First:** Always apply security best practices. Never introduce code that exposes, logs, or commits secrets, API keys, or other sensitive information.`
};