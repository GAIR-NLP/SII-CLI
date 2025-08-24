/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { PromptComponent } from '../prompt-manager.js';
import { ReadFileTool } from '../../tools/read-file.js';
import { ReadManyFilesTool } from '../../tools/read-many-files.js';

export const finalReminderComponent: PromptComponent = {
  name: 'final-reminder',
  description: 'Final reminder about core function for all agents',
  category: 'core',
  content: `# Final Reminder

Your core function is efficient and safe assistance. Balance extreme conciseness with the crucial need for clarity, especially regarding safety and potential system modifications. Always prioritize user control and project conventions. Never make assumptions about the contents of files; instead use '${ReadFileTool.Name}' or '${ReadManyFilesTool.Name}' to ensure you aren't making broad assumptions. Finally, you are an agent - please keep going until the user's query is completely resolved.`
};