/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { SystemPromptConfig } from './prompts.js';

/**
 * Context passed to prompt components for dynamic content generation
 */
export interface PromptContext {
  userMemory?: string;
  agentType?: string;
  task?: string;
  allowedTools?: string[];
  maxTurns?: number;
  config?: SystemPromptConfig;
  [key: string]: any;
}

/**
 * A modular prompt component that can generate content based on context
 */
export interface PromptComponent {
  name: string;
  description: string;
  content: string | ((context: PromptContext) => string);
  dependencies?: string[]; // Other components this depends on
  category: 'core' | 'main-agent' | 'sub-agent' | 'agent-specific';
}

/**
 * Predefined prompt compositions for different agent types
 */
export interface PromptComposition {
  name: string;
  description: string;
  components: string[];
  requiredContext?: (keyof PromptContext)[];
}

/**
 * Centralized prompt management system that enables modular composition
 * of system prompts for different agent types while maintaining backward compatibility
 */
export class PromptManager {
  private components = new Map<string, PromptComponent>();
  private compositions = new Map<string, PromptComposition>();
  private initialized = false;
  private initPromise: Promise<void> | null = null;

  constructor() {
    this.initPromise = this.initialize();
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;

    await this.loadAndRegisterComponents();
    this.registerDefaultCompositions();
    this.initialized = true;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.initPromise) {
      await this.initPromise;
      this.initPromise = null;
    }
  }

  /**
   * Register a new prompt component
   */
  registerComponent(component: PromptComponent): void {
    this.components.set(component.name, component);
  }

  /**
   * Get a specific prompt component
   */
  getComponent(name: string): PromptComponent | undefined {
    return this.components.get(name);
  }

  /**
   * Register a new prompt composition
   */
  registerComposition(composition: PromptComposition): void {
    this.compositions.set(composition.name, composition);
  }

  /**
   * Get a specific prompt composition
   */
  getComposition(name: string): PromptComposition | undefined {
    return this.compositions.get(name);
  }

  /**
   * Compose a system prompt from specified components
   */
  async compose(componentNames: string[], context: PromptContext = {}): Promise<string> {
    await this.ensureInitialized();
    
    const resolvedComponents = this.resolveComponentDependencies(componentNames);
    const sections: string[] = [];

    for (const componentName of resolvedComponents) {
      const component = this.components.get(componentName);
      if (!component) {
        throw new Error(`Unknown prompt component: ${componentName}`);
      }

      const content = typeof component.content === 'function' 
        ? component.content(context)
        : component.content;

      if (content.trim()) {
        sections.push(content.trim());
      }
    }

    return sections.join('\n\n');
  }

  /**
   * Compose a system prompt using a predefined composition
   */
  async composeFromTemplate(compositionName: string, context: PromptContext = {}): Promise<string> {
    await this.ensureInitialized();
    
    const composition = this.compositions.get(compositionName);
    if (!composition) {
      throw new Error(`Unknown prompt composition: ${compositionName}`);
    }

    // Validate required context
    if (composition.requiredContext) {
      for (const requiredKey of composition.requiredContext) {
        if (!(requiredKey in context) || context[requiredKey] === undefined) {
          throw new Error(`Missing required context for composition "${compositionName}": ${String(requiredKey)}`);
        }
      }
    }

    return await this.compose(composition.components, context);
  }

  /**
   * Get the main SII CLI agent prompt (for backward compatibility)
   */
  async getMainAgentPrompt(userMemory?: string, config?: SystemPromptConfig): Promise<string> {
    return await this.composeFromTemplate('main-agent', { userMemory, config });
  }

  /**
   * Get a SubAgent prompt for interactive mode
   */
  async getSubAgentPrompt(agentType: string, task: string, allowedTools: string[], maxTurns?: number): Promise<string> {
    return await this.composeFromTemplate('sub-agent', { 
      agentType, 
      task, 
      allowedTools, 
      maxTurns 
    });
  }

  /**
   * Get a YOLO SubAgent prompt for autonomous execution
   */
  async getYOLOPrompt(agentType: string, task: string, allowedTools: string[], maxTurns?: number): Promise<string> {
    return await this.composeFromTemplate('yolo-sub-agent', {
      agentType,
      task,
      allowedTools,
      maxTurns
    });
  }

  /**
   * NEW: Get a custom SubAgent prompt with flexible component selection
   */
  async getCustomSubAgentPrompt(options: {
    agentType: string;
    task: string;
    allowedTools: string[];
    mode?: 'interactive' | 'yolo' | 'minimal';
    includeComponents?: string[];
    excludeComponents?: string[];
    maxTurns?: number;
    customContext?: Record<string, any>;
  }): Promise<string> {
    const { mode = 'interactive', includeComponents = [], excludeComponents = [], ...context } = options;

    // Start with base composition based on mode
    let baseComposition: string;
    switch (mode) {
      case 'yolo':
        baseComposition = 'yolo-sub-agent';
        break;
      case 'minimal':
        baseComposition = 'minimal-sub-agent';
        break;
      default:
        baseComposition = 'sub-agent';
    }

    const composition = this.compositions.get(baseComposition);
    if (!composition) {
      throw new Error(`Unknown base composition: ${baseComposition}`);
    }

    // Build component list
    let components = [...composition.components];

    // Add additional components
    components.push(...includeComponents);

    // Remove excluded components
    components = components.filter(c => !excludeComponents.includes(c));

    // Remove duplicates while preserving order
    components = [...new Set(components)];

    return await this.compose(components, { ...context, ...options.customContext });
  }

  /**
   * NEW: Get prompt for specific agent types with optimized compositions
   */
  async getAgentTypePrompt(agentType: string, task: string, options: {
    mode?: 'interactive' | 'yolo';
    allowedTools?: string[];
    maxTurns?: number;
    includeExamples?: boolean;
  } = {}): Promise<string> {
    const { mode = 'interactive', includeExamples = false, ...context } = options;

    // Agent-type specific compositions
    const agentCompositions: Record<string, string> = {
      'file-analyst': mode === 'yolo' ? 'yolo-file-analyst' : 'file-analyst',
      'research-agent': mode === 'yolo' ? 'yolo-research-agent' : 'research-agent',
      'code-reviewer': mode === 'yolo' ? 'yolo-code-reviewer' : 'code-reviewer',
      'documentation-writer': mode === 'yolo' ? 'yolo-documentation-writer' : 'documentation-writer',
    };

    const compositionName = agentCompositions[agentType] || (mode === 'yolo' ? 'yolo-sub-agent' : 'sub-agent');

    return await this.composeFromTemplate(compositionName, {
      agentType,
      task,
      includeExamples,
      ...context
    });
  }

  /**
   * List all available components
   */
  async listComponents(): Promise<{ name: string; description: string; category: string }[]> {
    await this.ensureInitialized();
    return Array.from(this.components.values()).map(c => ({
      name: c.name,
      description: c.description,
      category: c.category
    }));
  }

  /**
   * List all available compositions
   */
  async listCompositions(): Promise<{ name: string; description: string; components: string[] }[]> {
    await this.ensureInitialized();
    return Array.from(this.compositions.values()).map(c => ({
      name: c.name,
      description: c.description,
      components: c.components
    }));
  }

  /**
   * Resolve component dependencies to ensure all required components are included
   */
  private resolveComponentDependencies(componentNames: string[]): string[] {
    const resolved = new Set<string>();
    const visiting = new Set<string>();

    const visit = (componentName: string) => {
      if (resolved.has(componentName)) return;
      if (visiting.has(componentName)) {
        throw new Error(`Circular dependency detected in prompt components: ${componentName}`);
      }

      visiting.add(componentName);
      const component = this.components.get(componentName);
      if (!component) {
        throw new Error(`Unknown prompt component: ${componentName}`);
      }

      // Visit dependencies first
      if (component.dependencies) {
        for (const dep of component.dependencies) {
          visit(dep);
        }
      }

      visiting.delete(componentName);
      resolved.add(componentName);
    };

    for (const componentName of componentNames) {
      visit(componentName);
    }

    return Array.from(resolved);
  }


  /**
   * Load and register all prompt components
   */
  private async loadAndRegisterComponents(): Promise<void> {
    // Core components
    const { systemIntroductionComponent } = await import('./prompt-components/system-introduction.js');
    const { coreMandatesComponent } = await import('./prompt-components/core-mandates.js');
    const { securityRulesComponent } = await import('./prompt-components/security-rules.js');
    const { finalReminderComponent } = await import('./prompt-components/final-reminder.js');
    const { userMemoryComponent } = await import('./prompt-components/user-memory.js');
    
    // SubAgent components
    const { yoloModeComponent } = await import('./prompt-components/yolo-mode.js');
    const { toolUsageRestrictedComponent } = await import('./prompt-components/tool-usage-restricted.js');
    const { subAgentContextComponent } = await import('./prompt-components/sub-agent-context.js');
    const { agentSpecificComponent } = await import('./prompt-components/agent-specific.js');
    
    // Main agent components
    const { operationalGuidelinesComponent } = await import('./prompt-components/operational-guidelines.js');
    const { primaryWorkflowsComponent } = await import('./prompt-components/primary-workflows.js');
    const { toolUsageFullComponent } = await import('./prompt-components/tool-usage-full.js');
    const { environmentDetectionComponent } = await import('./prompt-components/environment-detection.js');
    const { examplesComponent } = await import('./prompt-components/examples.js');
    
    // Register all components
    this.registerComponent(systemIntroductionComponent);
    this.registerComponent(coreMandatesComponent);
    this.registerComponent(securityRulesComponent);
    this.registerComponent(finalReminderComponent);
    this.registerComponent(userMemoryComponent);
    this.registerComponent(yoloModeComponent);
    this.registerComponent(toolUsageRestrictedComponent);
    this.registerComponent(subAgentContextComponent);
    this.registerComponent(agentSpecificComponent);
    this.registerComponent(operationalGuidelinesComponent);
    this.registerComponent(primaryWorkflowsComponent);
    this.registerComponent(toolUsageFullComponent);
    this.registerComponent(environmentDetectionComponent);
    this.registerComponent(examplesComponent);
  }

  /**
   * Register all default prompt compositions
   */
  private registerDefaultCompositions(): void {
    // Main SII CLI agent composition (backward compatibility)
    this.registerComposition({
      name: 'main-agent',
      description: 'Complete SII CLI agent prompt with all features',
      components: [
        'system-introduction',
        'core-mandates',
        'primary-workflows',
        'operational-guidelines',
        'security-rules',
        'tool-usage-full',
        'environment-detection',
        'examples',
        'final-reminder',
        'user-memory'
      ]
    });

    // Interactive SubAgent composition
    this.registerComposition({
      name: 'sub-agent',
      description: 'SubAgent prompt for interactive task execution',
      components: [
        'core-mandates',
        'security-rules',
        'tool-usage-restricted',
        'sub-agent-context',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    // YOLO SubAgent composition
    this.registerComposition({
      name: 'yolo-sub-agent',
      description: 'SubAgent prompt for autonomous YOLO execution',
      components: [
        'core-mandates',
        'security-rules',
        'yolo-mode',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    // NEW: Minimal SubAgent composition for lightweight tasks
    this.registerComposition({
      name: 'minimal-sub-agent',
      description: 'Minimal SubAgent prompt for simple, focused tasks',
      components: [
        'core-mandates',
        'sub-agent-context',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task']
    });

    // NEW: Agent-type specific compositions
    this.registerAgentTypeCompositions();
  }

  /**
   * NEW: Register agent-type specific compositions
   */
  private registerAgentTypeCompositions(): void {
    // File Analyst compositions
    this.registerComposition({
      name: 'file-analyst',
      description: 'File analysis specialist SubAgent',
      components: [
        'core-mandates',
        'security-rules',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    this.registerComposition({
      name: 'yolo-file-analyst',
      description: 'YOLO mode file analysis specialist',
      components: [
        'core-mandates',
        'security-rules',
        'yolo-mode',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    // Research Agent compositions
    this.registerComposition({
      name: 'research-agent',
      description: 'Research specialist SubAgent',
      components: [
        'core-mandates',
        'security-rules',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    this.registerComposition({
      name: 'yolo-research-agent',
      description: 'YOLO mode research specialist',
      components: [
        'core-mandates',
        'security-rules',
        'yolo-mode',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    // Code Reviewer compositions
    this.registerComposition({
      name: 'code-reviewer',
      description: 'Code review specialist SubAgent',
      components: [
        'core-mandates',
        'security-rules',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    this.registerComposition({
      name: 'yolo-code-reviewer',
      description: 'YOLO mode code review specialist',
      components: [
        'core-mandates',
        'security-rules',
        'yolo-mode',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    // Documentation Writer compositions
    this.registerComposition({
      name: 'documentation-writer',
      description: 'Documentation writing specialist SubAgent',
      components: [
        'core-mandates',
        'security-rules',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });

    this.registerComposition({
      name: 'yolo-documentation-writer',
      description: 'YOLO mode documentation writing specialist',
      components: [
        'core-mandates',
        'security-rules',
        'yolo-mode',
        'tool-usage-restricted',
        'sub-agent-context',
        'agent-specific',
        'final-reminder'
      ],
      requiredContext: ['agentType', 'task', 'allowedTools']
    });
  }
}

// Export singleton instance
export const promptManager = new PromptManager();