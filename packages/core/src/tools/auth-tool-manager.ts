/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { Config } from '../config/config.js';
import { AuthType } from '../core/contentGenerator.js';
import { DAIRCognitionExtractUploadTool } from './dair-cognition-extract-upload.js';
import { DAIRCognitionsTool } from './dair-cognitions.js';
import { DAIRDeepResearchTool } from './dair-deep-research.js';
import { DAIRHybridSearchTool } from './dair-hybrid-search.js';
import { DAIRWebFetchTool } from './dair-web-fetch.js';
import { DAIRWebSearchTool } from './dair-web-search.js';
import { ToolRegistry } from './tool-registry.js';
import { Tool } from './tools.js';
import { WebFetchTool } from './web-fetch.js';
import { WebSearchTool } from './web-search.js';
// YoutubeAnalyseTool has been unregistered and removed from default tool definitions.
// The tool implementation still exists in source for reference/history, but it will
// not be created or registered by AuthToolManager. This keeps the compiled artifacts
// and tests intact while preventing the tool from being exposed at runtime.

/**
 * Interface for defining authentication-dependent tool configurations
 */
export interface AuthToolDefinition {
  /** Unique identifier for this tool type */
  id: string;

  /** Tool names that should be unregistered when refreshing */
  toolNames: string[];

  /** Function to create the appropriate tool based on auth type */
  createTool: (authType: AuthType | undefined, config: Config) => Tool | null;

  /** Optional function to get tool information */
  getToolInfo?: (authType: AuthType | undefined) => {
    name: string;
    description: string;
    limitations?: string;
  };
}

/**
 * Manager for authentication-dependent tools
 * Provides a unified way to register, refresh, and manage tools based on authentication type
 */
export class AuthToolManager {
  private toolDefinitions: Map<string, AuthToolDefinition> = new Map();

  constructor(private config: Config) {
    this.initializeDefaultToolDefinitions();
  }

  /**
   * Initialize default tool definitions for built-in auth-dependent tools
   */
  private initializeDefaultToolDefinitions(): void {
    // Search tool definition
    this.registerToolDefinition({
      id: 'search',
      toolNames: ['dair_web_search', 'google_web_search'],
      createTool: (authType: AuthType | undefined, config: Config) => {
        if (authType === AuthType.USE_DAIR) {
          return new DAIRWebSearchTool(config);
        }
        return new WebSearchTool(config);
      },
      getToolInfo: (authType: AuthType | undefined) => {
        if (authType === AuthType.USE_DAIR) {
          return {
            name: 'DAIR Search',
            description: 'Enhanced search service with browsing capabilities',
          };
        }
        return {
          name: 'Google Search',
          description: 'Google search via Gemini API with grounding support',
          limitations:
            authType !== AuthType.USE_GEMINI &&
            authType !== AuthType.USE_VERTEX_AI &&
            authType !== AuthType.LOGIN_WITH_GOOGLE &&
            authType !== AuthType.CLOUD_SHELL
              ? 'For enhanced search capabilities, consider using DAIR authentication'
              : undefined,
        };
      },
    });

    // Web fetch tool definition
    this.registerToolDefinition({
      id: 'web_fetch',
      toolNames: ['dair_web_fetch', 'web_fetch'],
      createTool: (authType: AuthType | undefined, config: Config) => {
        if (authType === AuthType.USE_DAIR) {
          return new DAIRWebFetchTool(config);
        }
        return new WebFetchTool(config);
      },
      getToolInfo: (authType: AuthType | undefined) => {
        if (authType === AuthType.USE_DAIR) {
          return {
            name: 'DAIR Web Fetch',
            description:
              'Enhanced web content fetching service via DAIR backend',
          };
        }
        return {
          name: 'Standard Web Fetch',
          description:
            'Web content fetching via Gemini API with fallback support',
          limitations:
            authType !== AuthType.USE_GEMINI &&
            authType !== AuthType.USE_VERTEX_AI &&
            authType !== AuthType.LOGIN_WITH_GOOGLE &&
            authType !== AuthType.CLOUD_SHELL
              ? 'For enhanced web fetching capabilities, consider using DAIR authentication'
              : undefined,
        };
      },
    });

    // Cognitions tool definition (DAIR-only)
    this.registerToolDefinition({
      id: 'cognitions',
      toolNames: ['dair_cognitions'],
      createTool: (authType: AuthType | undefined, config: Config) => {
        if (authType === AuthType.USE_DAIR) {
          // console.log(`[DEBUG] Creating DAIRCognitionsTool instance`);
          return new DAIRCognitionsTool(config);
        }
        // console.log(`[DEBUG] AuthType does not match USE_DAIR, returning null`);
        return null;
      },
    });

    // Deep Research tool definition (DAIR-only)
    this.registerToolDefinition({
      id: 'deep_research',
      toolNames: ['dair_deep_research'],
      createTool: (authType: AuthType | undefined, config: Config) => {
        if (authType === AuthType.USE_DAIR) {
          // console.log(`[DEBUG] Creating DAIRDeepResearchTool instance`);
          return new DAIRDeepResearchTool(config);
        }
        return null;
      },
    });

    // Hybrid Search tool definition (DAIR-only)
    this.registerToolDefinition({
      id: 'hybrid_search',
      toolNames: ['dair_hybrid_search'],
      createTool: (authType: AuthType | undefined, config: Config) => {
        if (authType === AuthType.USE_DAIR) {
          // console.log(`[DEBUG] Creating DAIRHybridSearchTool instance`);
          return new DAIRHybridSearchTool(config);
        }
        return null;
      },
    });

  // NOTE: The `youtube_analyse` tool has been intentionally unregistered.
  // Previously this block created and registered `YoutubeAnalyseTool` for DAIR auth.
  // We keep the implementation file in the repo for reference, but do not register
  // the tool here so it won't be exposed to the runtime tool registry.

    // Cognition Extract & Upload tool definition (DAIR-only)
    this.registerToolDefinition({
      id: 'cognition_extract_upload',
      toolNames: ['dair_cognition_extract_upload'],
      createTool: (authType: AuthType | undefined, config: Config) => {
        if (authType === AuthType.USE_DAIR) {
          // console.log(`[DEBUG] Creating DAIRCognitionExtractUploadTool instance`);
          return new DAIRCognitionExtractUploadTool(config);
        }
        return null;
      },
      getToolInfo: () => ({
        name: 'SII Cognition Extract & Upload',
        description: 'Extract cognition information from web URLs and upload to DAIR backend. Automatically analyzes content, generates structured cognition data with bilingual support, and saves to the cognition database.',
      }),
    });
  }

  /**
   * Register a new tool definition
   */
  registerToolDefinition(definition: AuthToolDefinition): void {
    this.toolDefinitions.set(definition.id, definition);
  }

  /**
   * Unregister a tool definition
   */
  unregisterToolDefinition(id: string): void {
    this.toolDefinitions.delete(id);
  }

  /**
   * Register all authentication-dependent tools to the registry
   */
  registerAllTools(
    registry: ToolRegistry,
    authType: AuthType | undefined,
  ): void {
    // console.log(
    //   `[DEBUG] AuthToolManager: Registering tools for authType: ${authType}`,
    // );

    for (const [id, definition] of this.toolDefinitions) {
      const tool = definition.createTool(authType, this.config);
      if (tool) {
        // console.log(`[DEBUG] Registering ${id} tool: ${tool.name}`);
        registry.registerTool(tool);
      } else {
        // console.log(
        //   `[DEBUG] No tool created for ${id} with authType: ${authType}`,
        // );
      }
    }
  }

  /**
   * Refresh all authentication-dependent tools in the registry
   */
  async refreshAllTools(registry: ToolRegistry): Promise<void> {
    const authType = this.config.getContentGeneratorConfig()?.authType;
    // console.log(
    //   `[DEBUG] AuthToolManager: Refreshing tools for authType: ${authType}`,
    // );

    // Remove all existing auth-dependent tools
    for (const definition of this.toolDefinitions.values()) {
      for (const toolName of definition.toolNames) {
        if (registry.getTool(toolName)) {
          // console.log(`[DEBUG] Unregistering tool: ${toolName}`);
          registry.unregisterTool(toolName);
        }
      }
    }

    // Register new tools based on current auth type
    this.registerAllTools(registry, authType);

    // Update the client with the new tools
    const geminiClient = this.config.getGeminiClient();
    if (geminiClient) {
      await geminiClient.setTools();
    }
  }

  /**
   * Get tool information for a specific tool type
   */
  getToolInfo(toolId: string): {
    name: string;
    description: string;
    limitations?: string;
  } | null {
    const definition = this.toolDefinitions.get(toolId);
    if (!definition || !definition.getToolInfo) {
      return null;
    }

    const authType = this.config.getContentGeneratorConfig()?.authType;
    return definition.getToolInfo(authType);
  }

  /**
   * Get all registered tool definitions
   */
  getToolDefinitions(): Map<string, AuthToolDefinition> {
    return new Map(this.toolDefinitions);
  }
}
