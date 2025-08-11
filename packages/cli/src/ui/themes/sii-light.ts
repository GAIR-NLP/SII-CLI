/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ColorsTheme, Theme } from './theme.js';

const siiLightColors: ColorsTheme = {
  type: 'light',
  Background: '#f8f9fa',
  Foreground: '#5c6166',
  LightBlue: '#55b4d4',
  AccentBlue: '#399ee6',
  AccentPurple: '#a37acc',
  AccentCyan: '#4cbf99',
  AccentGreen: '#86b300',
  AccentYellow: '#f2ae49',
  AccentRed: '#f07171',
  DiffAdded: '#86b300',
  DiffRemoved: '#f07171',
  Comment: '#ABADB1',
  Gray: '#CCCFD3',
  GradientColors: ['#399ee6', '#86b300'],
};

export const SIILight: Theme = new Theme(
  'SII Light',
  'light',
  {
    hljs: {
      display: 'block',
      overflowX: 'auto',
      padding: '0.5em',
      background: siiLightColors.Background,
      color: siiLightColors.Foreground,
    },
    'hljs-comment': {
      color: siiLightColors.Comment,
      fontStyle: 'italic',
    },
    'hljs-quote': {
      color: siiLightColors.AccentCyan,
      fontStyle: 'italic',
    },
    'hljs-string': {
      color: siiLightColors.AccentGreen,
    },
    'hljs-constant': {
      color: siiLightColors.AccentCyan,
    },
    'hljs-number': {
      color: siiLightColors.AccentPurple,
    },
    'hljs-keyword': {
      color: siiLightColors.AccentYellow,
    },
    'hljs-selector-tag': {
      color: siiLightColors.AccentYellow,
    },
    'hljs-attribute': {
      color: siiLightColors.AccentYellow,
    },
    'hljs-variable': {
      color: siiLightColors.Foreground,
    },
    'hljs-variable.language': {
      color: siiLightColors.LightBlue,
      fontStyle: 'italic',
    },
    'hljs-title': {
      color: siiLightColors.AccentBlue,
    },
    'hljs-section': {
      color: siiLightColors.AccentGreen,
      fontWeight: 'bold',
    },
    'hljs-type': {
      color: siiLightColors.LightBlue,
    },
    'hljs-class .hljs-title': {
      color: siiLightColors.AccentBlue,
    },
    'hljs-tag': {
      color: siiLightColors.LightBlue,
    },
    'hljs-name': {
      color: siiLightColors.AccentBlue,
    },
    'hljs-builtin-name': {
      color: siiLightColors.AccentYellow,
    },
    'hljs-meta': {
      color: siiLightColors.AccentYellow,
    },
    'hljs-symbol': {
      color: siiLightColors.AccentRed,
    },
    'hljs-bullet': {
      color: siiLightColors.AccentYellow,
    },
    'hljs-regexp': {
      color: siiLightColors.AccentCyan,
    },
    'hljs-link': {
      color: siiLightColors.LightBlue,
    },
    'hljs-deletion': {
      color: siiLightColors.AccentRed,
    },
    'hljs-addition': {
      color: siiLightColors.AccentGreen,
    },
    'hljs-emphasis': {
      fontStyle: 'italic',
    },
    'hljs-strong': {
      fontWeight: 'bold',
    },
    'hljs-literal': {
      color: siiLightColors.AccentCyan,
    },
    'hljs-built_in': {
      color: siiLightColors.AccentRed,
    },
    'hljs-doctag': {
      color: siiLightColors.AccentRed,
    },
    'hljs-template-variable': {
      color: siiLightColors.AccentCyan,
    },
    'hljs-selector-id': {
      color: siiLightColors.AccentRed,
    },
  },
  siiLightColors,
);
