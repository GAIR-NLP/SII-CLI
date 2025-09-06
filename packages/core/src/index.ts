/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

// Export config
export * from './config/config.js';
export * from './config/configAdapter.js';

export * from './config/configInitializer.js';
export * from './config/configManager.js';
export * from './config/configPersistenceManager.js';
export * from './config/configSchema.js';
export * from './config/configStatusChecker.js';
export * from './config/configTemplates.js';
export * from './config/defaults.js';
export * from './config/envFileManager.js';
export * from './config/environmentHandler.js';
export * from './config/firstTimeSetupGuide.js';
export * from './config/globalConfigManager.js';
export * from './config/siiEnvironmentManager.js';

// Export Core Logic
export * from './core/client.js';
export * from './core/contentGenerator.js';
export * from './core/coreToolScheduler.js';
export * from './core/geminiChat.js';
export * from './core/geminiRequest.js';
export * from './core/logger.js';
export * from './core/nonInteractiveToolExecutor.js';
export * from './core/prompts.js';
export * from './core/tokenLimits.js';
export * from './core/turn.js';

export * from './code_assist/codeAssist.js';
export * from './code_assist/oauth2.js';
export * from './code_assist/server.js';
export * from './code_assist/types.js';

// Export utilities
export * from './utils/authStatusUtils.js';
export * from './utils/editor.js';
export * from './utils/errors.js';
export * from './utils/fileUtils.js';
export * from './utils/formatters.js';
export * from './utils/getFolderStructure.js';
export * from './utils/gitIgnoreParser.js';
export * from './utils/memoryDiscovery.js';
export * from './utils/paths.js';
export * from './utils/quotaErrorDetection.js';
export * from './utils/retry.js';
export * from './utils/schemaValidator.js';
export * from './utils/shell-utils.js';

// Export types
export * from './types/auth.js';
export * from './utils/systemEncoding.js';
export * from './utils/textUtils.js';

// Export services
export * from './services/fileDiscoveryService.js';
export * from './services/gitService.js';

// Export critical singleton services (avoid deep path imports)
export { getCompressionManager, resetCompressionManager } from './services/contextCompressionManager.js';
export { getTokenTracker, resetTokenTracker } from './services/tokenTrackingService.js';

// Export utility functions (avoid deep path imports)
export { checkNextSpeaker } from './utils/nextSpeakerChecker.js';

// Export IDE specific logic
export * from './ide/file-change-notifier.js';
export * from './ide/ide-client.js';
export * from './ide/ideContext.js';
export * from './ide/idePortManager.js';
export * from './ide/tool-call-notifier.js';

// Export Shell Execution Service
export * from './services/shellExecutionService.js';

// Export base tool definitions
export * from './tools/timeout-monitor.js';
export * from './tools/tool-registry.js';
export * from './tools/tools.js';
export * from './tools/user-interaction-handler.js';

// Export prompt logic
export * from './prompts/mcp-prompts.js';

// Export specific tool logic
export * from './tools/edit.js';
export * from './tools/glob.js';
export * from './tools/grep.js';
export * from './tools/ls.js';
export * from './tools/mcp-client.js';
export * from './tools/mcp-tool.js';
export * from './tools/memoryTool.js';
export * from './tools/read-file.js';
export * from './tools/read-many-files.js';
export * from './tools/shell.js';
export * from './tools/sii-cognitions.js';
export * from './tools/sii-deep-research.js';
export * from './tools/sii-hybrid-search.js';
export * from './tools/sii-web-search.js';
export * from './tools/web-fetch.js';
export * from './tools/web-search.js';
export * from './tools/write-file.js';
export * from './tools/youtube-analyse.js';

// MCP OAuth
export { MCPOAuthProvider } from './mcp/oauth-provider.js';
export type { MCPOAuthConfig } from './mcp/oauth-provider.js';
export {
    MCPOAuthCredentials,
    MCPOAuthToken,
    MCPOAuthTokenStorage
} from './mcp/oauth-token-storage.js';
export { OAuthUtils } from './mcp/oauth-utils.js';
export type {
    OAuthAuthorizationServerMetadata,
    OAuthProtectedResourceMetadata
} from './mcp/oauth-utils.js';

// Export telemetry functions
export * from './telemetry/index.js';
export * from './utils/browser.js';
export { sessionId } from './utils/session.js';
// OpenAI Logging Utilities
export { default as OpenAIAnalytics } from './utils/openaiAnalytics.js';
export { OpenAILogger, openaiLogger } from './utils/openaiLogger.js';
export { default as OpenAILogViewer } from './utils/openaiLogViewer.js';

