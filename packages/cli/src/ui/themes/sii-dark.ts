/**
 * @license
 * Copyright 2025 Google LLC
 * SPDX-License-Identifier: Apache-2.0
 */

import { type ColorsTheme, Theme } from './theme.js';

const siiDarkColors: ColorsTheme = {
  type: 'dark',
  Background: '#0b0e14',
  Foreground: '#bfbdb6',
  LightBlue: '#59C2FF',
  AccentBlue: '#39BAE6',
  AccentPurple: '#D2A6FF',
  AccentCyan: '#95E6CB',
  AccentGreen: '#AAD94C',
  AccentYellow: '#FFD700',
  AccentRed: '#F26D78',
  DiffAdded: '#AAD94C',
  DiffRemoved: '#F26D78',
  Comment: '#646A71',
  Gray: '#3D4149',
  GradientColors: ['#1E90FF', '#00BFFF', '#00CED1'], // 蓝青渐变色：深蓝 -> 天蓝 -> 暗青
};

export const SiiDark: Theme = new Theme(
  'Sii Dark',
  'dark',
  {
    hljs: {
      display: 'block',
      overflowX: 'auto',
      padding: '0.5em',
      background: siiDarkColors.Background,
      color: siiDarkColors.Foreground,
    },
    'hljs-keyword': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-literal': {
      color: siiDarkColors.AccentPurple,
    },
    'hljs-symbol': {
      color: siiDarkColors.AccentCyan,
    },
    'hljs-name': {
      color: siiDarkColors.LightBlue,
    },
    'hljs-link': {
      color: siiDarkColors.AccentBlue,
    },
    'hljs-function .hljs-keyword': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-subst': {
      color: siiDarkColors.Foreground,
    },
    'hljs-string': {
      color: siiDarkColors.AccentGreen,
    },
    'hljs-title': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-type': {
      color: siiDarkColors.AccentBlue,
    },
    'hljs-attribute': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-bullet': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-addition': {
      color: siiDarkColors.AccentGreen,
    },
    'hljs-variable': {
      color: siiDarkColors.Foreground,
    },
    'hljs-template-tag': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-template-variable': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-comment': {
      color: siiDarkColors.Comment,
      fontStyle: 'italic',
    },
    'hljs-quote': {
      color: siiDarkColors.AccentCyan,
      fontStyle: 'italic',
    },
    'hljs-deletion': {
      color: siiDarkColors.AccentRed,
    },
    'hljs-meta': {
      color: siiDarkColors.AccentYellow,
    },
    'hljs-doctag': {
      fontWeight: 'bold',
    },
    'hljs-strong': {
      fontWeight: 'bold',
    },
    'hljs-emphasis': {
      fontStyle: 'italic',
    },
  },
  siiDarkColors,
);
