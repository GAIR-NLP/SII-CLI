# Sii CLI

[中文版](./README_zh.md)

Sii CLI is an interactive command-line tool developed by Sii Group, specifically designed for software engineering tasks. It is an AI-powered intelligent assistant that helps developers complete various programming tasks efficiently and securely.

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

### Build from Source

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
    npm run build
    # Or install globally
    npm install -g .
    ```

4.  **Run the CLI**
    ```bash
    npm start
    # Or if installed globally
    # sii
    ```

## Usage

### Basic Commands

Start the Sii CLI:
```bash
npm start
# Or if installed globally
# sii
```

### Debug Mode

Start in debug mode:
```bash
npm run debug
```

## Telemetry

`sii-cli` includes a telemetry system to collect usage data. This helps us understand how the tool is used, identify common issues, and continuously improve the user experience. We are committed to protecting user privacy, and all collected data is anonymized and used only for analysis purposes.

## Contributing

We welcome community contributions! Please follow these steps:

1.  **Fork the repository** and create a feature branch.
2.  **Follow the coding standards**:
    -   Use TypeScript.
    -   Adhere to the existing code style.
    -   Write test cases.
3.  **Submit a Pull Request**.

## License

This project is licensed under the terms of the [LICENSE](LICENSE) file.