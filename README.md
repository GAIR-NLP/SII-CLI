# SII CLI

[中文版](./README_zh.md)

SII CLI is an interactive command-line tool developed by GAIR-NLP, specifically designed for software engineering tasks. It is an AI-powered intelligent assistant that helps developers complete various programming tasks efficiently and securely.

## Background

The development of `sii-cli` follows a unique technological evolution:

- **Original Project**: `gemini-cli` - An internal Google project with a complete telemetry system.
- **First Fork**: `qwen-code` - A fork of `gemini-cli` by the Qwen team, which **removed the telemetry system**.
- **Current Project**: `sii-cli` - Based on `qwen-code`, this project has been enhanced to **restore the telemetry system**, enabling better understanding of user behavior and continuous improvement of the tool.

## Features

- 🤖 **AI-Driven Code Assistant**: Provides intelligent code analysis, generation, and modification suggestions based on advanced AI models.
- 🔧 **Multi-Language Support**: Supports multiple programming languages, including TypeScript, JavaScript, Python, Go, and more.
- 🛡️ **Secure Sandbox Environment**: Offers various sandbox options to ensure the security of code execution.
- 📦 **Project-Aware**: Automatically recognizes project structures and conventions to provide suggestions that align with project norms.
- 🎨 **Modern UI**: A beautiful command-line interface built with React and Ink.
- 🔍 **Intelligent Search**: Powerful code search and analysis capabilities.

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

When you run SII CLI for the first time, you'll be prompted to configure your API settings:

```bash
sii

# You'll see a configuration wizard:
# 1. Choose your API provider (OpenAI, Alibaba Cloud, etc.)
# 2. Enter your API key
# 3. Select your preferred model
# 4. Configure optional settings
```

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

SII CLI supports multiple AI providers. You can configure your API settings through several methods:

#### Configuration Methods

1. **Interactive Configuration (Recommended)**

   ```bash
   # Run SII CLI and follow the setup wizard
   sii
   # The CLI will guide you through API configuration
   ```

2. **Command Line Options**

   ```bash
   # Configure via command line
   sii --openai-api-key "your_api_key_here" \
       --openai-base-url "your_api_endpoint" \
       --model "your_model_choice"
   ```

3. **SII Environment Variables (Recommended)**

   ```bash
   # SII CLI uses SII_ prefixed environment variables
   export SII_OPENAI_API_KEY="your_api_key_here"
   export SII_OPENAI_BASE_URL="your_api_endpoint"
   export SII_OPENAI_MODEL="your_model_choice"
   ```

4. **Legacy Environment Variables (Auto-Migration)**

   ```bash
   # Traditional variables (will prompt for migration to SII_ prefix)
   export OPENAI_API_KEY="your_api_key_here"
   export OPENAI_BASE_URL="your_api_endpoint"
   export OPENAI_MODEL="your_model_choice"

   # SII CLI will detect these and suggest migration to:
   # SII_OPENAI_API_KEY, SII_OPENAI_BASE_URL, SII_OPENAI_MODEL
   ```

5. **SII Account Authentication**

   ```bash
   # Configure DAIR credentials
   export SII_DAIR_USERNAME="your_username"
   export SII_DAIR_PASSWORD="your_password"
   export SII_DAIR_BASE_URL="http://www.opensii.ai:8001"  # Optional, defaults to this URL
   ```

6. **Project `.env` File**
   Create a `.env` file in your project root:

   ```env
   # Recommended: Use SII_ prefixed variables
   SII_OPENAI_API_KEY=your_api_key_here
   SII_OPENAI_BASE_URL=your_api_endpoint
   SII_OPENAI_MODEL=your_model_choice

   # DAIR Authentication
   SII_DAIR_USERNAME=your_username
   SII_DAIR_PASSWORD=your_password
   SII_DAIR_BASE_URL=http://www.opensii.ai:8001

   # Legacy variables also supported (with migration prompt)
   OPENAI_API_KEY=your_api_key_here
   OPENAI_BASE_URL=your_api_endpoint
   OPENAI_MODEL=your_model_choice
   ```

#### API Provider Options

**SII Account (Recommended)** - GAIR-NLP's AI Research Infrastructure

```bash
# Configure DAIR credentials
export SII_DAIR_USERNAME="your_username"
export SII_DAIR_PASSWORD="your_password"
export SII_DAIR_BASE_URL="http://www.opensii.ai:8001"  # Optional
```

DAIR provides:

- ✅ **Specialized Models**: Fine-tuned models for software engineering tasks
- ✅ **Enhanced Search**: Integrated web search capabilities optimized for development
- ✅ **Token Management**: Automatic authentication and token lifecycle management
- ✅ **Research-grade Performance**: Models optimized by GAIR-NLP research team

> ⚠️ **Regional Notice for Other Providers:**
>
> - **Mainland China**: Use Alibaba Cloud Bailian or ModelScope
> - **International**: Use Alibaba Cloud ModelStudio or OpenRouter

<details>
<summary><b>🇨🇳 For Users in Mainland China</b></summary>

**Option 1: Alibaba Cloud Bailian** ([Apply for API Key](https://bailian.console.aliyun.com/))

```bash
# Recommended: Use SII_ prefixed variables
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
# Recommended: Use SII_ prefixed variables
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
# Recommended: Use SII_ prefixed variables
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
# Recommended: Use SII_ prefixed variables
export SII_OPENAI_API_KEY="your_api_key_here"
export SII_OPENAI_BASE_URL="https://openrouter.ai/api/v1"
export SII_OPENAI_MODEL="qwen/qwen3-coder:free"

# Legacy variables (will prompt for migration)
export OPENAI_API_KEY="your_api_key_here"
export OPENAI_BASE_URL="https://openrouter.ai/api/v1"
export OPENAI_MODEL="qwen/qwen3-coder:free"
```

</details>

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

## Benchmark Results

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
