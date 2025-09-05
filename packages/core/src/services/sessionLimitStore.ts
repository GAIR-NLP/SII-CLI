/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

// Simple process-global session limit store to coordinate defaults across services
let __GLOBAL_SESSION_LIMIT__: number | null = null;

export const setGlobalSessionLimit = (limit: number | null): void => {
  __GLOBAL_SESSION_LIMIT__ = typeof limit === 'number' && limit > 0 ? limit : null;
};

export const getGlobalSessionLimit = (): number | null => {
  return __GLOBAL_SESSION_LIMIT__;
};

