# SII CLI VSCode Companion

A VSCode extension that provides comprehensive IDE environment awareness for CLI tools, featuring complete command execution tracking and file change monitoring.

## Core Features

### 📋 Command History Tracking
- **Real-time Command Recording**: Captures all CLI tool invocations with execution status
- **Multi-Session Support**: Handles concurrent CLI sessions with independent operation tracking
- **Execution Lifecycle Monitoring**: Tracks complete tool call lifecycle (awaiting approval, executing, completed, failed)
- **Session Management**: Organizes command history by session, with access to closed session history

### 📄 File Change Monitoring  
- **Precise Change Tracking**: Records all file system modifications made by CLI tools
- **Operation Attribution**: Links file changes to specific commands that caused them
- **Integrated Diff Viewer**: Quick access to VSCode's built-in diff view for before/after comparison
- **Modification Timeline**: Complete file change history with chronological browsing

### 🔗 IDE Environment Integration
- **Auto-Discovery**: CLI automatically detects and connects to VSCode environment
- **Port Communication**: Seamless CLI-IDE communication via `.sii/ide-port` discovery
- **Session Synchronization**: Real-time synchronization of CLI session states with IDE
- **Workspace Awareness**: Automatic project root and working directory detection

## Interface Components

### Session Management Panel
- **Multi-Session View**: Display all CLI sessions (active/closed) with status indicators
- **Quick Session Switching**: One-click switching between different session views
- **Session Statistics**: Clear visibility into session activity and command counts

### Command History Panel
- **Operation Timeline**: Chronological display of all command executions
- **Status Visualization**: Distinct icons for different command execution states
- **Session Filtering**: Filter command history by specific sessions

### File Changes Panel
- **Change Inventory**: Real-time display of all file system modifications
- **Command Attribution**: Shows which specific command caused each file change
- **Quick Diff Access**: Right-click to open file comparison views

---

*Powered by advanced tools from [Deep Cognition](https://www.opensii.ai/backend) - your cognitive partner for cutting-edge development workflows.*

# Installation & Usage

## Requirements
- VS Code version 1.101.0 or newer
- SII CLI tools (compatible CLI environment)

## Quick Start
1. Install the extension from VS Code Marketplace
2. Launch your CLI in VS Code's integrated terminal
3. The extension automatically detects and connects to your CLI environment
4. Start using CLI tools - all operations are automatically tracked in the side panels

## Key Commands
- **View Command History**: Browse all CLI tool executions by session
- **Monitor File Changes**: Track file modifications with diff comparison
- **Session Management**: Switch between multiple concurrent CLI sessions
- **Export History**: Save operation logs for analysis and review

---

## About Deep Cognition

This extension leverages advanced tools from [Deep Cognition](https://www.opensii.ai/backend), a cognitive computing platform designed to enhance developer workflows with cutting-edge AI capabilities. Deep Cognition serves as your intelligent development partner, providing sophisticated tools and insights to accelerate your coding journey.
