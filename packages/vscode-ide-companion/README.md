# SII Cli Companion

The SII Cli Companion extension seamlessly integrates [SII Cli](https://github.com/GAIR-NLP/sii-cli) into your VS Code environment. This integration enables SII Cli to access active information like your open files.

# Features

## Core Integration
- **Open Editor File Context**: SII Cli gains awareness of the files you have open in your editor, providing it with a richer understanding of your project's structure and content.

- **Selection Context**: SII Cli can easily access your cursor's position and selected text within the editor, giving it valuable context directly from your current work.

## File Change Monitoring (New!)
- **Real-time File Watching**: Monitor file changes made by SII CLI and other tools
- **Visual Diff Viewer**: Automatically compare original vs modified files with side-by-side diff view
- **Change History**: Track and browse file modification history
- **Smart Filtering**: Configurable patterns to exclude node_modules, logs, and other irrelevant files
- **Tree View Integration**: Browse file changes directly in VS Code's Explorer panel
- **Export/Import**: Save and restore change history for analysis

## Tree View Features
- **File Changes Panel**: Dedicated panel showing all monitored file changes
- **Grouping Options**: Group changes by file or show chronologically
- **Quick Actions**: Right-click to open diffs, clear history, export data
- **Status Indicators**: Visual icons showing file creation, modification, and deletion

## Commands
- `SII CLI: Show File Changes` - Display comprehensive file change summary
- `SII CLI: Clear Change History` - Reset all change tracking
- `SII CLI: Toggle File Watcher` - Enable/disable monitoring
- `SII CLI: Export History` - Save change history to JSON file

# Requirements

To use this extension, you'll need:

- VS Code version 1.101.0 or newer
- SII Cli (installed separately) running within the VS Code integrated terminal

# Terms of Service and Privacy Notice

By installing this extension, you agree to the [Terms of Service](https://github.com/GAIR-NLP/sii-cli/blob/main/docs/tos-privacy.md).
