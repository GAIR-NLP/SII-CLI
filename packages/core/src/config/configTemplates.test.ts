/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { ConfigScope, DEFAULT_CONFIG } from './configSchema.js';
import {
  getConfigTemplate,
  getGlobalConfigTemplate,
  getProjectConfigTemplate,
  validateConfigTemplateConsistency,
} from './configTemplates.js';

describe('ConfigTemplates', () => {
  describe('getGlobalConfigTemplate', () => {
    it('should return a global config template with all required sections', () => {
      const template = getGlobalConfigTemplate();
      
      expect(template).toHaveProperty('general');
      expect(template).toHaveProperty('telemetry');
      expect(template).toHaveProperty('ui');
      expect(template).toHaveProperty('memory');
      expect(template).toHaveProperty('conversation');
      expect(template).toHaveProperty('logging');
    });

    it('should have telemetry settings consistent with DEFAULT_CONFIG', () => {
      const template = getGlobalConfigTemplate();
      const defaultTelemetry = DEFAULT_CONFIG.telemetry;
      
      expect(template.telemetry).toEqual(defaultTelemetry);
    });
  });

  describe('getProjectConfigTemplate', () => {
    it('should return a project config template with required sections', () => {
      const template = getProjectConfigTemplate();
      
      expect(template).toHaveProperty('general');
      expect(template).toHaveProperty('tools');
      expect(template).toHaveProperty('memory');
    });

    it('should have tools settings consistent with DEFAULT_CONFIG', () => {
      const template = getProjectConfigTemplate();
      const defaultTools = DEFAULT_CONFIG.tools;
      
      expect(template.tools).toEqual(defaultTools);
    });

    it('should allow unlimited memory size for projects', () => {
      const template = getProjectConfigTemplate();
      
      expect(template.memory?.maxMemorySize).toBeNull();
    });
  });

  describe('getConfigTemplate', () => {
    it('should return global template for GLOBAL scope', () => {
      const template = getConfigTemplate(ConfigScope.GLOBAL);
      const globalTemplate = getGlobalConfigTemplate();
      
      expect(template).toEqual(globalTemplate);
    });

    it('should return project template for PROJECT scope', () => {
      const template = getConfigTemplate(ConfigScope.PROJECT);
      const projectTemplate = getProjectConfigTemplate();
      
      expect(template).toEqual(projectTemplate);
    });

    it('should return empty template for SESSION scope', () => {
      const template = getConfigTemplate(ConfigScope.SESSION);
      
      expect(template).toEqual({});
    });

    it('should throw error for invalid scope', () => {
      expect(() => getConfigTemplate('invalid' as ConfigScope)).toThrow();
    });
  });

  describe('validateConfigTemplateConsistency', () => {
    it('should validate that templates are consistent with DEFAULT_CONFIG', () => {
      const result = validateConfigTemplateConsistency();
      
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });
  });

  describe('Configuration consistency across all sources', () => {
    it('should ensure telemetry sessionContinuation is consistent', () => {
      const globalTemplate = getGlobalConfigTemplate();
      const defaultValue = DEFAULT_CONFIG.telemetry?.sessionContinuation;
      
      expect(globalTemplate.telemetry?.sessionContinuation).toBe(defaultValue);
    });

    it('should ensure telemetry timestampFormat is consistent', () => {
      const globalTemplate = getGlobalConfigTemplate();
      const defaultValue = DEFAULT_CONFIG.telemetry?.timestampFormat;
      
      expect(globalTemplate.telemetry?.timestampFormat).toBe(defaultValue);
    });

    it('should ensure telemetry logPrompts is consistent', () => {
      const globalTemplate = getGlobalConfigTemplate();
      const defaultValue = DEFAULT_CONFIG.telemetry?.logPrompts;
      
      expect(globalTemplate.telemetry?.logPrompts).toBe(defaultValue);
    });
  });
});
