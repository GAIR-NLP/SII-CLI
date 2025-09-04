/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { randomUUID } from 'crypto';

/**
 * Generate a unique session ID for each CLI process instance.
 * 
 * Each CLI startup should have a completely unique identifier.
 * No session reuse, no time windows, no terminal awareness - just pure uniqueness.
 */
export const sessionId = randomUUID();
