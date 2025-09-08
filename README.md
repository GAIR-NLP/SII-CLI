# SII CLI

[中文版](./README_zh.md)

SII CLI is an AI cognitive partner deeply optimized for two core scenarios: vibe coding and research. Beyond a software-engineering CLI assistant, it supports end-to-end workflows for both development and research—from requirement understanding and implementation/debugging to retrieval, experimentation, and analysis.

## 🎯 Positioning & Highlights (vibe coding × research)

- Scenario specialization: Focused on vibe coding and research with end-to-end workflow support (requirements/retrieval → implementation/experiments → debugging/analysis → traceability/collaboration).
- Specialized model: Scene-oriented SFT fine-tuning based on GLM 4.5, continuously optimized with real data and feedback for quality and cost.
- Modular synergy:
   - Research: Deep Research, Web Search & Fetch, Cognition (extract & upload / search & fetch)
   - Vibe Coding: VSCode extension multi-tracking (command history, file changes, session management) plus cloud WebSocket sessions
- Data flywheel with Agents: Built-in agent auto-run and trajectory collection, enabling a virtuous loop of data synthesis → agent interaction → training iteration.
- Measurable evaluation: In-house Agency Bench tracking FTFC (First-Turn Functional Completeness), AIR (Average Iteration Rounds), FR (Failure Rate), and TC (Token Consumption).

For a deeper dive into the technical design and evaluation system, see the full report: [SII CLI Technical Report](./sii_cli_report.md).

## 📦 Standalone Executables (No Node.js Required!)

**NEW**: You can now use SII CLI without installing Node.js! Download the standalone executable for your platform:

| Platform | Download | Size | 
|----------|----------|------|
| 🐧 Linux (x64) | `sii-linux` | ~111MB |
| 🍎 macOS (Intel) | `sii-macos` | ~75MB |
| 🍎 macOS (Apple Silicon) | `sii-macos-arm64` | ~69MB |
| 🪟 Windows (x64) | `sii-windows.exe` | ~125MB |

### Quick Start with Executables

1. **Download** the appropriate executable for your system
2. **Make it executable** (Linux/macOS): `chmod +x sii-*`
3. **Run directly**: `./sii-linux --help` or `sii-windows.exe --help`

**No Node.js, npm, or any dependencies needed!** 🎉

For detailed instructions, see: [Standalone Executables Guide](./STANDALONE_EXECUTABLES.md)
For building instructions, see: [Build Guide](./BUILD_EXECUTABLES_GUIDE.md)

## Background

The development of `sii-cli` follows a unique technological evolution:

- **Original Project**: `gemini-cli` - An internal Google project with a complete telemetry system.
- **First Fork**: `qwen-code` - A fork of `gemini-cli` by the Qwen team, which **removed the telemetry system**.
- **Current Project**: `sii-cli` - Based on `qwen-code`, this project has been enhanced to **restore the telemetry system**, enabling better understanding of user behavior and continuous improvement of the tool.

## Features

- 🎛️ Scenario-based workflows:
   - Vibe Coding: From requirement understanding → code implementation → debugging/optimization → change traceability
   - Research: Retrieval & fetching → extraction & linking → experiment scripting/reproducibility → result analysis & writing
- 🧠 Cognition: Cognition (extract & upload / search & fetch) for structured information extraction, knowledge retrieval, and reuse
- 🔎 Deep Research & Web Search & Fetch: Enhanced research search, web fetching, and key-point summarization
- 🧩 VSCode extension triple tracking: Record command history, file changes, and file snapshots for reproducible collaboration and replay
- 🌐 WebSocket cloud CLI: Lift local terminal limits with browser-based remote sessions and long-running task mounting
- 🤖 AI-driven code assistant: Code analysis, generation, and modification suggestions
- 🌍 Multi-language support: TypeScript, JavaScript, Python, Go, and more
- 🛡️ Secure sandbox: Multiple sandbox options to reduce execution risk
- 📦 Project-aware: Auto-detect project structures and conventions
- 🎨 Modern CLI UI: Built with React + Ink
- 🔍 Intelligent search: Smart code search and querying capabilities

## System Requirements

- **Node.js**: >= 20.0.0
- **Operating System**: Linux, macOS, Windows
- **Git**: For version control functions.

## Installation

### 🚀 Quick Install (Recommended)

Install SII CLI globally using npm:

```bash
npm install -g @gair/sii-cli
```

After installation, you can use the `sii` command anywhere:

```bash
sii --version
sii --help
```

#### Verify Installation

```bash
# Check if SII CLI is installed correctly
sii --version

# Expected output:
# SII CLI v1.x.x
```

### 🔧 Alternative Installation Methods

#### Method 1: Using npx (No Installation Required)

```bash
# Run SII CLI directly without installing
npx @gair/sii-cli
```

#### Method 2: Build from Source

1.  **Clone the repository**

    ```bash
    git clone https://github.com/GAIR-NLP/sii-cli.git
    cd sii-cli
    ```

2.  **Install dependencies**

    ```bash
    npm install
    ```

3.  **Build the project**

    ```bash
    npm run build && npm run bundle
    ```

4.  **Run the CLI**

    ```bash
    # Run directly from bundle
    ./bundle/sii.js

    # Or install globally from source
    npm install -g .
    ```

#### 🧹 Clean Build (Recommended for Source Updates)

If you're updating from a previous source build or encountering build issues, clean all build artifacts and caches:

```bash
# 1. Clean all build artifacts and dependencies
npm run clean
rm -rf node_modules
rm -rf bundle
rm -rf packages/*/dist
rm -rf packages/*/node_modules

# 2. Clear npm cache
npm cache clean --force

# 3. Reinstall dependencies
npm install

# 4. Rebuild the project
npm run build && npm run bundle

# 5. Reinstall globally (if previously installed from source)
npm uninstall -g @gair/sii-cli  # Remove old global installation
npm install -g .                # Install fresh build
```

> 💡 **Tip**: Always perform a clean build when:
>
> - Switching between different versions or branches
> - Encountering unexpected build or runtime errors
> - After pulling major updates from the repository
> - When build artifacts seem corrupted or outdated

### 🔄 Upgrading from Previous Versions

If you have an older version of SII CLI installed, follow these steps:

#### For Users with Old Package Names

```bash
# 1. Uninstall old versions (if any)
npm uninstall -g @sii-cli/sii-cli
npm uninstall -g @gair/sii-cli

# 2. Clear npm cache
npm cache clean --force

# 3. Install the new version
npm install -g @gair/sii-cli

# 4. Verify installation
sii --version
```

#### For Users Upgrading @gair/sii-cli

```bash
# Update to the latest version
npm update -g @gair/sii-cli

# Or reinstall
npm uninstall -g @gair/sii-cli
npm install -g @gair/sii-cli
```

### 🛠️ Troubleshooting Installation Issues

#### Permission Errors (Linux/macOS)

If you encounter permission errors during global installation:

**Option 1: Use sudo (Quick Fix)**

```bash
sudo npm install -g @gair/sii-cli
```

**Option 2: Configure npm Global Directory (Recommended)**

```bash
# Create a directory for global packages
mkdir ~/.npm-global

# Configure npm to use the new directory
npm config set prefix '~/.npm-global'

# Add to your shell profile (~/.bashrc, ~/.zshrc, etc.)
echo 'export PATH=~/.npm-global/bin:$PATH' >> ~/.bashrc

# Reload your shell configuration
source ~/.bashrc

# Now install without sudo
npm install -g @gair/sii-cli
```

**Option 3: Use Local Installation**

```bash
# Install locally and create an alias
npm install @gair/sii-cli
echo 'alias sii="npx @gair/sii-cli"' >> ~/.bashrc
source ~/.bashrc
```

#### Windows Installation Issues

**Option 1: Run as Administrator**

- Open Command Prompt or PowerShell as Administrator
- Run: `npm install -g @gair/sii-cli`

**Option 2: Use Windows Package Manager**

```powershell
# If you have winget installed
winget install nodejs
npm install -g @gair/sii-cli
```

### 🔧 Environment Configuration

#### Setting Up PATH (If Needed)

**Linux/macOS:**

```bash
# Check if npm global bin is in PATH
npm config get prefix

# Add to PATH if needed (replace with your npm prefix)
echo 'export PATH="/usr/local/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc
```

**Windows:**

```cmd
# Check npm global directory
npm config get prefix

# Add to PATH through System Properties > Environment Variables
# Or use PowerShell:
$env:PATH += ";C:\Users\YourUsername\AppData\Roaming\npm"
```

#### Verify Environment Setup

```bash
# Check if sii command is available
which sii          # Linux/macOS
where sii          # Windows

# Test the installation
sii --version
sii --help
```

#### Refresh Environment Variables

**Linux/macOS:**

```bash
# Reload shell configuration
source ~/.bashrc    # For bash
source ~/.zshrc     # For zsh

# Or restart your terminal
```

**Windows:**

```cmd
# Restart Command Prompt/PowerShell
# Or refresh environment variables
refreshenv          # If using Chocolatey
```

## Usage

### Basic Commands

Start SII CLI:

```bash
# If installed globally
sii

# If using npx
npx @gair/sii-cli

# If running from source
npm start
```

### Command Line Options

```bash
# Show help
sii --help

# Show version
sii --version

# Run with specific model
sii --model gpt-4

# Run in debug mode
sii --debug

# Run with prompt (non-interactive)
sii --prompt "Explain this code"

# Run in sandbox mode
sii --sandbox
```

## Quick Start

```bash
# Start SII CLI
sii

# Example commands
> Explain this codebase structure
> Help me refactor this function
> Generate unit tests for this module
```

### First Time Setup

When you run SII CLI for the first time, you'll see an interactive authentication dialog:

```bash
sii

# You'll see an authentication selection screen:
# ┌─────────────────────────────────────────────────────────────┐
# │ Get started                                                 │
# │                                                             │
# │ How would you like to authenticate for this project?       │
# │                                                             │
# │ ● OpenAI                                                    │
# │   SII Account                                               │
# │                                                             │
# │ (Use Enter to Set Auth)                                     │
# └─────────────────────────────────────────────────────────────┘
```

#### Authentication Options

**Option 1: OpenAI-Compatible APIs**
- Choose "OpenAI" and enter your API key, base URL, and model
- Supports OpenAI, OpenRouter, Alibaba Cloud, ModelScope, and other compatible APIs
- Configuration is validated before saving

**Option 2: SII Account**
- Choose "SII Account" and enter your SII credentials
- Provides access to specialized models optimized for software engineering
- Includes enhanced search capabilities and automatic token management

### Session Management

Control your token usage with configurable session limits to optimize costs and performance.

#### Configure Session Token Limit

Create or edit `~/.sii/config.json` in your home directory:

```json
{
  "sessionTokenLimit": 32000
}
```

#### Session Commands

- **`/compress`** - Compress conversation history to continue within token limits
- **`/clear`** - Clear all conversation history and start fresh
- **`/status`** - Check current token usage and limits

> 📝 **Note**: Session token limit applies to a single conversation, not cumulative API calls.

### API Configuration

SII CLI supports multiple AI providers with a streamlined authentication flow that includes credential validation and automatic configuration persistence.

#### Configuration Methods

1. **Interactive Authentication (Recommended)**

   ```bash
   # Run SII CLI and use the interactive authentication dialog
   sii
   # 1. Select your authentication method (OpenAI or SII Account)
   # 2. Enter your credentials (validated before saving)
   # 3. Choose your model (for both OpenAI and SII authentication)
   # 4. Configuration is automatically saved to environment variables
   ```

   **Key Features:**
   - ✅ **Pre-validation**: Credentials are tested before saving
   - ✅ **Model Selection**: Choose your preferred model for both authentication types
   - ✅ **Auto-persistence**: Configuration is saved to shell profile files
   - ✅ **Error Handling**: Clear error messages with retry options

2. **Command Line Options**

   ```bash
   # Configure via command line
   sii --openai-api-key "your_api_key_here" \
       --openai-base-url "your_api_endpoint" \
       --model "your_model_choice"
   ```

3. **SII Environment Variables (Auto-configured)**

   ```bash
   # SII CLI automatically configures these when using interactive authentication
   export SII_OPENAI_API_KEY="your_api_key_here"
   export SII_OPENAI_BASE_URL="your_api_endpoint"
   export SII_OPENAI_MODEL="your_model_choice"

   # For SII Account authentication
   export SII_USERNAME="your_username"
   export SII_PASSWORD="your_password"
   export SII_BASE_URL="https://www.opensii.ai/backend"
   export SII_OPENAI_MODEL="your_model_choice"  # Shared model setting
   ```

   > ⚠️ **Important**: After interactive configuration, you need to **restart your terminal** or run `source ~/.bashrc` (Linux/macOS) for environment variables to persist in new sessions.

4. **Legacy Environment Variables (Auto-Migration)**

   ```bash
   # Traditional variables (will prompt for migration to SII_ prefix)
   export OPENAI_API_KEY="your_api_key_here"
   export OPENAI_BASE_URL="your_api_endpoint"
   export OPENAI_MODEL="your_model_choice"

   # SII CLI will detect these and suggest migration to:
   # SII_OPENAI_API_KEY, SII_OPENAI_BASE_URL, SII_OPENAI_MODEL
   ```

5. **SII Account Authentication (Enhanced)**

   ```bash
   # Configure SII credentials with model selection
   export SII_USERNAME="your_username"
   export SII_PASSWORD="your_password"
   export SII_BASE_URL="https://www.opensii.ai/backend"  # Optional, defaults to this URL
   export SII_OPENAI_MODEL="anthropic/claude-sonnet-4"    # Model choice (configurable during setup)
   ```

   **New Features:**
   - ✅ **Model Selection**: Choose your preferred model during SII Account setup
   - ✅ **Credential Validation**: Login credentials are verified before saving
   - ✅ **Unified Model Setting**: Uses the same `SII_OPENAI_MODEL` variable as OpenAI authentication

6. **Project `.env` File**
   Create a `.env` file in your project root:

   ```env
   # Recommended: Use SII_ prefixed variables
   SII_OPENAI_API_KEY=your_api_key_here
   SII_OPENAI_BASE_URL=your_api_endpoint
   SII_OPENAI_MODEL=your_model_choice

   # SII Authentication
   SII_USERNAME=your_username
   SII_PASSWORD=your_password
   SII_BASE_URL=https://www.opensii.ai/backend

   # Legacy variables also supported (with migration prompt)
   OPENAI_API_KEY=your_api_key_here
   OPENAI_BASE_URL=your_api_endpoint
   OPENAI_MODEL=your_model_choice
   ```

#### API Provider Options

**SII Account (Recommended)** - GAIR-NLP's AI Research Infrastructure

```bash
# Interactive setup (recommended)
sii
# Select "SII Account" and follow the prompts

# Manual configuration
export SII_USERNAME="your_username"
export SII_PASSWORD="your_password"
export SII_BASE_URL="https://www.opensii.ai/backend"  # Optional
export SII_OPENAI_MODEL="anthropic/claude-sonnet-4"    # Configurable during setup
```

SII provides:

- ✅ **Specialized Models**: Fine-tuned models for software engineering tasks
- ✅ **Enhanced Search**: Integrated web search capabilities optimized for development
- ✅ **Token Management**: Automatic authentication and token lifecycle management
- ✅ **Research-grade Performance**: Models optimized by GAIR-NLP research team
- ✅ **Model Selection**: Choose from available models during interactive setup
- ✅ **Credential Validation**: Login credentials are verified before saving configuration

**OpenAI-Compatible API Configuration**

> 💡 **Recommended**: Use the interactive authentication dialog (`sii`) which validates credentials before saving and automatically configures environment variables.

> ⚠️ **Regional Notice for Other Providers:**
>
> - **Mainland China**: Use Alibaba Cloud Bailian or ModelScope
> - **International**: Use Alibaba Cloud ModelStudio or OpenRouter

<details>
<summary><b>🇨🇳 For Users in Mainland China</b></summary>

**Option 1: Alibaba Cloud Bailian** ([Apply for API Key](https://bailian.console.aliyun.com/))

```bash
# Interactive setup (recommended) - validates API key before saving
sii
# Select "OpenAI" and enter your Alibaba Cloud credentials

# Manual configuration
export SII_OPENAI_API_KEY="your_api_key_here"
export SII_OPENAI_BASE_URL="https://dashscope.aliyuncs.com/compatible-mode/v1"
export SII_OPENAI_MODEL="qwen3-coder-plus"

# Legacy variables (will prompt for migration)
export OPENAI_API_KEY="your_api_key_here"
export OPENAI_BASE_URL="https://dashscope.aliyuncs.com/compatible-mode/v1"
export OPENAI_MODEL="qwen3-coder-plus"
```

**Option 2: ModelScope (Free Tier)** ([Apply for API Key](https://modelscope.cn/docs/model-service/API-Inference/intro))

- ✅ **2,000 free API calls per day**
- ⚠️ Connect your Aliyun account to avoid authentication errors

```bash
# Interactive setup (recommended) - validates API key before saving
sii
# Select "OpenAI" and enter your ModelScope credentials

# Manual configuration
export SII_OPENAI_API_KEY="your_api_key_here"
export SII_OPENAI_BASE_URL="https://api-inference.modelscope.cn/v1"
export SII_OPENAI_MODEL="Qwen/Qwen3-Coder-480B-A35B-Instruct"

# Legacy variables (will prompt for migration)
export OPENAI_API_KEY="your_api_key_here"
export OPENAI_BASE_URL="https://api-inference.modelscope.cn/v1"
export OPENAI_MODEL="Qwen/Qwen3-Coder-480B-A35B-Instruct"
```

</details>

<details>
<summary><b>🌍 For International Users</b></summary>

**Option 1: Alibaba Cloud ModelStudio** ([Apply for API Key](https://modelstudio.console.alibabacloud.com/))

```bash
# Interactive setup (recommended) - validates API key before saving
sii
# Select "OpenAI" and enter your Alibaba Cloud ModelStudio credentials

# Manual configuration
export SII_OPENAI_API_KEY="your_api_key_here"
export SII_OPENAI_BASE_URL="https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
export SII_OPENAI_MODEL="qwen3-coder-plus"

# Legacy variables (will prompt for migration)
export OPENAI_API_KEY="your_api_key_here"
export OPENAI_BASE_URL="https://dashscope-intl.aliyuncs.com/compatible-mode/v1"
export OPENAI_MODEL="qwen3-coder-plus"
```

**Option 2: OpenRouter (Free Tier Available)** ([Apply for API Key](https://openrouter.ai/))

```bash
# Interactive setup (recommended) - validates API key before saving
sii
# Select "OpenAI" and enter your OpenRouter credentials

# Manual configuration
export SII_OPENAI_API_KEY="your_api_key_here"
export SII_OPENAI_BASE_URL="https://openrouter.ai/api/v1"
export SII_OPENAI_MODEL="qwen/qwen3-coder:free"

# Legacy variables (will prompt for migration)
export OPENAI_API_KEY="your_api_key_here"
export OPENAI_BASE_URL="https://openrouter.ai/api/v1"
export OPENAI_MODEL="qwen/qwen3-coder:free"
```

</details>

### 🔄 Environment Variable Persistence

After using the interactive authentication dialog, your configuration is automatically saved to your shell profile file (`.bashrc`, `.zshrc`, etc.). However, there are important considerations:

**✅ Current Session**: Environment variables are immediately active in the current terminal session.

**⚠️ New Sessions**: To use the configuration in new terminal sessions, you must:

```bash
# Option 1: Restart your terminal (recommended)
# Close and reopen your terminal application

# Option 2: Manually reload your shell profile
source ~/.bashrc    # For bash users
source ~/.zshrc     # For zsh users
```

**🔍 Verify Configuration**: Check if your environment variables are properly set:

```bash
# Check OpenAI configuration
echo $SII_OPENAI_API_KEY
echo $SII_OPENAI_MODEL

# Check SII Account configuration
echo $SII_USERNAME
echo $SII_PASSWORD
```

## Usage Examples

### 🔍 Explore Codebases

```bash
cd your-project/
sii

# Architecture analysis
> Describe the main pieces of this system's architecture
> What are the key dependencies and how do they interact?
> Find all API endpoints and their authentication methods
```

### 💻 Code Development

```bash
# Refactoring
> Refactor this function to improve readability and performance
> Convert this class to use dependency injection
> Split this large module into smaller, focused components

# Code generation
> Create a REST API endpoint for user management
> Generate unit tests for the authentication module
> Add error handling to all database operations
```

### 🔄 Automate Workflows

```bash
# Git automation
> Analyze git commits from the last 7 days, grouped by feature
> Create a changelog from recent commits
> Find all TODO comments and create GitHub issues

# File operations
> Convert all images in this directory to PNG format
> Rename all test files to follow the *.test.ts pattern
> Find and remove all console.log statements
```

### 🐛 Debugging & Analysis

```bash
# Performance analysis
> Identify performance bottlenecks in this React component
> Find all N+1 query problems in the codebase

# Security audit
> Check for potential SQL injection vulnerabilities
> Find all hardcoded credentials or API keys
```

## Popular Tasks

### 📚 Understand New Codebases

```text
> What are the core business logic components?
> What security mechanisms are in place?
> How does the data flow through the system?
> What are the main design patterns used?
> Generate a dependency graph for this module
```

### 🔨 Code Refactoring & Optimization

```text
> What parts of this module can be optimized?
> Help me refactor this class to follow SOLID principles
> Add proper error handling and logging
> Convert callbacks to async/await pattern
> Implement caching for expensive operations
```

### 📝 Documentation & Testing

```text
> Generate comprehensive JSDoc comments for all public APIs
> Write unit tests with edge cases for this component
> Create API documentation in OpenAPI format
> Add inline comments explaining complex algorithms
> Generate a README for this module
```

### 🚀 Development Acceleration

```text
> Set up a new Express server with authentication
> Create a React component with TypeScript and tests
> Implement a rate limiter middleware
> Add database migrations for new schema
> Configure CI/CD pipeline for this project
```

## Commands & Shortcuts

### Session Commands

- `/help` - Display available commands
- `/clear` - Clear conversation history
- `/compress` - Compress history to save tokens
- `/status` - Show current session information
- `/exit` or `/quit` - Exit SII CLI

### Keyboard Shortcuts

- `Ctrl+C` - Cancel current operation
- `Ctrl+D` - Exit (on empty line)
- `Up/Down` - Navigate command history

## Version Management & Publishing

SII CLI uses a monorepo structure with unified version management across all packages. This ensures consistency and simplifies dependency management.

### 🔄 Version Update Workflow

#### Manual Step-by-Step Process

For more control over the release process:

```bash
# 1. Update version numbers (all packages sync automatically)
npm run release:version patch  # or minor/major

# 2. Build all packages
npm run release:build

# 3. Publish to npm
# npm run release:publish
npm publish --access public

# 4. Commit and tag the release
npm run release:git
```

#### Standard Release Process

```bash
# 1. Ensure you're in the project root
cd /path/to/sii-cli

# Recommend build before release to make sure everything is working
npm run release:build

# 2. Release a patch version (0.0.12 → 0.0.13)
npm run release:patch

# 3. Release a minor version (0.0.12 → 0.1.0)
npm run release:minor

# 4. Release a major version (0.0.12 → 1.0.0)
npm run release:major
```

### 🎯 Version Types

Choose the appropriate version type based on your changes:

- **Patch (`0.0.12` → `0.0.13`)**: Bug fixes, documentation updates, minor improvements
- **Minor (`0.0.12` → `0.1.0`)**: New features, API additions, non-breaking changes
- **Major (`0.0.12` → `1.0.0`)**: Breaking changes, major refactoring, API removals

### 📦 Package Structure

```
sii-cli/
├── packages/
│   ├── core/        # @gair/sii-cli-core
│   └── cli/         # @gair/sii-cli
└── package.json     # Root package (monorepo configuration)
```

### 🔧 What Happens During Release

The release scripts automatically:

1. ✅ **Sync Versions**: Updates all package.json files to the same version
2. ✅ **Update Docker Tags**: Updates `sandboxImageUri` configuration
3. ✅ **Build Packages**: Compiles TypeScript and bundles the CLI
4. ✅ **Run Tests**: Ensures code quality before publishing
5. ✅ **Publish Packages**: Publishes both core and cli packages to npm
6. ✅ **Git Operations**: Commits changes and creates git tags

### 🚨 Important Notes

#### Publishing Order

- **Core package** is published first (`@gair/sii-cli-core`)
- **CLI package** is published second (`@gair/sii-cli`)
- This order is important due to dependency relationships

#### Version Consistency

- All packages maintain the **same version number**
- Never manually update individual package versions
- Always use the provided release scripts

#### Prerequisites

- Ensure you have npm publish permissions for `@gair` scope
- Run `npm login` if you haven't already
- Make sure you're on the correct git branch (usually `main`)

### 🛠️ Custom Release Scripts

Available npm scripts for version management:

```bash
# Version management only
npm run release:version patch    # Update version numbers
npm run release:version minor    # Update version numbers
npm run release:version major    # Update version numbers
npm run release:version 1.2.3    # Set specific version

# Build and publish
npm run release:build            # Build all packages
npm run release:publish          # Publish to npm registry
npm run release:publish:core     # Publish only core package
npm run release:publish:cli      # Publish only CLI package

# Git operations
npm run release:git              # Commit, tag, and push

# Combined workflows
npm run release:patch            # Version + Build + Publish
npm run release:minor            # Version + Build + Publish
npm run release:major            # Version + Build + Publish
npm run release:full             # Complete release with preflight checks
```

### 🔍 Troubleshooting Releases

#### Common Issues

**Publishing Permission Errors:**

```bash
# Login to npm
npm login

# Verify access to @gair scope
npm access ls-packages @gair
```

**Version Conflicts:**

```bash
# Check current versions
npm run release:version --dry-run

# Reset to clean state
git checkout -- package.json packages/*/package.json
```

**Build Failures:**

```bash
# Clean and rebuild
npm run clean
npm install
npm run preflight
```

#### Recovery from Failed Releases

If a release fails partway through:

```bash
# 1. Check what was published
npm view @gair/sii-cli-core versions --json
npm view @gair/sii-cli versions --json

# 2. If core was published but cli wasn't:
npm run release:publish:cli

# 3. If nothing was published, retry:
npm run release:build
npm run release:publish

# 4. Complete git operations:
npm run release:git
```

### 📋 Release Checklist

Before releasing:

- [ ] All tests pass (`npm test`)
- [ ] Code is formatted (`npm run format`)
- [ ] No linting errors (`npm run lint`)
- [ ] Documentation is updated
- [ ] Breaking changes are documented
- [ ] You're on the correct branch

After releasing:

- [ ] Verify packages are available on npm
- [ ] Test installation: `npm install -g @gair/sii-cli`
- [ ] Update GitHub release notes
- [ ] Announce the release if needed

## Development & Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) to learn how to contribute to the project.

## Troubleshooting

### Common Issues and Solutions

#### 1. Command Not Found: `sii`

**Problem**: After installation, running `sii` shows "command not found"

**Solutions**:

```bash
# Check if package is installed
npm list -g @gair/sii-cli

# If not installed, install it
npm install -g @gair/sii-cli

# Check npm global bin directory
npm config get prefix

# Add npm global bin to PATH (Linux/macOS)
echo 'export PATH="$(npm config get prefix)/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc

# For Windows, add to PATH through System Properties
```

#### 2. Permission Denied Errors

**Problem**: `EACCES` or permission denied during installation

**Solutions**:

```bash
# Option 1: Use sudo (Linux/macOS)
sudo npm install -g @gair/sii-cli

# Option 2: Configure npm to use different directory
mkdir ~/.npm-global
npm config set prefix '~/.npm-global'
echo 'export PATH=~/.npm-global/bin:$PATH' >> ~/.bashrc
source ~/.bashrc
npm install -g @gair/sii-cli

# Option 3: Use npx instead
npx @gair/sii-cli
```

#### 3. API Configuration Issues

**Problem**: API key not working or authentication errors

**Solutions**:

```bash
# Check current configuration
sii --help

# Reconfigure API settings
sii  # Follow the interactive setup

# Set environment variables
export OPENAI_API_KEY="your_key_here"
export OPENAI_BASE_URL="your_endpoint"

# Check configuration file
cat ~/.sii/config.json
```

#### 4. Node.js Version Issues

**Problem**: Compatibility errors or unexpected behavior

**Solutions**:

```bash
# Check Node.js version
node --version

# SII CLI requires Node.js >= 20.0.0
# Update Node.js if needed:

# Using nvm (recommended)
nvm install 20
nvm use 20

# Or download from nodejs.org
```

#### 5. Network/Proxy Issues

**Problem**: Connection errors or timeouts

**Solutions**:

```bash
# Configure proxy if needed
sii --proxy "http://proxy.company.com:8080"

# Or set environment variables
export HTTP_PROXY="http://proxy.company.com:8080"
export HTTPS_PROXY="http://proxy.company.com:8080"

# Test connection
curl -I https://api.openai.com
```

#### 6. Package Installation Issues

**Problem**: npm install fails or packages are corrupted

**Solutions**:

```bash
# Clear npm cache
npm cache clean --force

# Remove and reinstall
npm uninstall -g @gair/sii-cli
npm install -g @gair/sii-cli

# Check for conflicting packages
npm list -g | grep -E "(sii|qwen|gemini)"

# Remove old conflicting packages
npm uninstall -g @sii-cli/sii-cli
```

### Getting Help

If you encounter issues not covered here:

1. **Check the logs**: SII CLI logs are stored in `~/.sii/logs/`
2. **Enable debug mode**: Run `sii --debug` for verbose output
3. **Check GitHub Issues**: [https://github.com/GAIR-NLP/sii-cli/issues](https://github.com/GAIR-NLP/sii-cli/issues)
4. **Create a new issue**: Include your OS, Node.js version, and error messages

### Diagnostic Commands

```bash
# System information
node --version
npm --version
which sii
sii --version

# Configuration check
sii --help
cat ~/.sii/config.json

# Network test
ping api.openai.com
curl -I https://api.openai.com
```

## Acknowledgments

This project is based on [Google Gemini CLI](https://github.com/google-gemini/gemini-cli) and [Qwen Code](https://github.com/QwenLM/Qwen-Code). We acknowledge and appreciate the excellent work of the Gemini CLI and Qwen Code teams.

Special thanks to:

- **Google Gemini CLI Team** - For the original foundation and architecture
- **Qwen Team** - For their improvements and optimizations
- **GAIR-NLP** - For continued development and maintenance
- **Open Source Community** - For contributions, feedback, and support

## License

This project is licensed under the terms of the [LICENSE](LICENSE) file.
