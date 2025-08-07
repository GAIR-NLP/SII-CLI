/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Authentication status information
 */
export interface AuthStatus {
  /** Whether the user is currently authenticated */
  isAuthenticated: boolean;
  
  /** Authentication method being used */
  method: 'OpenAI' | 'DAIR' | 'Gemini' | 'VertexAI' | 'Unknown';
  
  /** Username if available */
  username?: string;
  
  /** Connection status to the service */
  connectionStatus: 'connected' | 'failed' | 'checking' | 'error';
  
  /** When the status was last checked */
  lastChecked?: Date;
  
  /** Error message if authentication failed */
  error?: string;
  
  /** When the token expires (if known) */
  tokenExpiry?: Date;
  
  /** Additional service-specific information */
  serviceInfo?: {
    baseUrl?: string;
    model?: string;
    [key: string]: any;
  };
}

/**
 * Interface for components that can check authentication status
 */
export interface AuthStatusProvider {
  /**
   * Check the current authentication status
   * @returns Promise resolving to current authentication status
   */
  checkAuthStatus(): Promise<AuthStatus>;
}