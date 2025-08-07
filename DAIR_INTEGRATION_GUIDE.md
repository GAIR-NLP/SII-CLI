# DAIR Integration Guide

This guide explains how to use the new DAIR authentication and search functionality integrated into the SII CLI.

## Overview

The SII CLI now supports two authentication methods:
1. **OpenAI API Key**: Direct OpenAI API access with your API key
2. **DAIR Account**: Use DAIR backend services with your DAIR account credentials

## DAIR Authentication Setup

### Option 1: Interactive Login
When you run the CLI and select "DAIR Account" from the authentication dialog, you'll be prompted to enter:
- **Username**: Your DAIR account username
- **Password**: Your DAIR account password  
- **Server URL**: DAIR backend URL (default: http://hk.opensii.ai:8001)

### Option 2: Environment Variables
You can pre-configure DAIR authentication using environment variables:

```bash
# Option A: Using username and password
export SII_DAIR_USERNAME="your_username"
export SII_DAIR_PASSWORD="your_password"
export SII_DAIR_BASE_URL="http://hk.opensii.ai:8001"  # optional

# Option B: Using pre-obtained token
export SII_DAIR_TOKEN="your_access_token"
export SII_DAIR_BASE_URL="http://hk.opensii.ai:8001"  # optional
```

### Option 3: .env File
Create a `.env` file in your project root:

```env
# DAIR Authentication
SII_DAIR_USERNAME=your_username
SII_DAIR_PASSWORD=your_password
SII_DAIR_BASE_URL=http://hk.opensii.ai:8001

# Or use token directly
# SII_DAIR_TOKEN=your_access_token
```

## Features

### Smart Search Tool Selection
The CLI automatically selects the appropriate search tool based on your authentication method:
- **DAIR Account**: Uses DAIR backend search API
- **OpenAI/Other**: Uses Google Search via Gemini API

### DAIR Enhanced Capabilities
When using DAIR authentication, you get access to enhanced tools:

#### Web Search
1. **Web Search**: Basic web search functionality
   ```bash
   search for "Python async programming best practices"
   ```

2. **Search and Browse**: Enhanced search with content extraction
   ```bash
   search for "machine learning tutorials" and browse the results
   ```

#### Web Content Fetching
1. **Direct URL Browsing**: Extract content from specific URLs
   ```bash
   web_fetch(prompt="Summarize the content from https://example.com/article")
   ```

2. **Multiple URL Processing**: Process multiple URLs in one request
   ```bash
   web_fetch(prompt="Compare https://site1.com and https://site2.com")
   ```

3. **GitHub Content Extraction**: Automatic handling of GitHub URLs
   ```bash
   web_fetch(prompt="Extract features from https://github.com/user/repo/blob/main/README.md")
   ```

## Usage Examples

### Starting the CLI with DAIR
```bash
# Run with DAIR authentication
SII_AUTH_METHOD=dair npm start

# Or set it interactively when prompted
npm start
# Select "DAIR Account" from the auth dialog
```

### Switching Authentication Methods
You can switch between authentication methods using the `/auth` command:

```bash
/auth
# Select your preferred authentication method
```

## Backend API Integration

The DAIR integration uses the following API endpoints:

- `POST /auth/login` - User authentication
- `POST /engineer/search` - Web search
- `POST /engineer/browse` - URL content extraction  
- `POST /engineer/search-and-browse` - Enhanced search with browsing
- `GET /auth/me` - User information

## Troubleshooting

### Common Issues

1. **Login Failed**
   - Verify your username and password are correct
   - Check that the DAIR server URL is accessible
   - Ensure your account is active

2. **Search Not Working**
   - Verify you're authenticated with DAIR
   - Check your token hasn't expired
   - Confirm the DAIR backend is running

3. **Network Issues**
   - Check your internet connection
   - Verify the DAIR server URL is correct
   - Ensure no firewall is blocking the connection

### Debug Mode
Enable debug mode to see detailed logs:

```bash
DEBUG=1 npm start
```

## Migration from OpenAI

If you're currently using OpenAI authentication and want to try DAIR:

1. Keep your existing OpenAI configuration
2. Add DAIR environment variables
3. Use `/auth` command to switch between methods
4. Both authentication methods can coexist

## API Compatibility

The DAIR integration maintains compatibility with the existing CLI interface:
- All existing commands work the same way
- Tool calls are identical
- Only the backend implementation changes
- Seamless switching between providers

## Development Notes

### Architecture
- `DAIRContentGenerator`: Handles DAIR API communication
- `DAIRWebSearchTool`: Implements DAIR-specific search functionality
- `DAIRWebFetchTool`: Implements DAIR-specific web content fetching
- `DAIRLoginPrompt`: Interactive login component
- Smart tool selection in `Config.createToolRegistry()`

### File Structure
```
packages/core/src/
├── core/
│   ├── dairContentGenerator.ts    # DAIR API client
│   └── contentGenerator.ts        # Extended with DAIR support
├── tools/
│   ├── dair-web-search.ts        # DAIR search tool
│   └── dair-web-fetch.ts         # DAIR web fetch tool
packages/cli/src/
├── ui/components/
│   ├── DAIRLoginPrompt.tsx       # Login interface
│   └── AuthDialog.tsx            # Updated auth selection
└── config/
    └── auth.ts                   # Extended validation
```

## Support

For issues related to:
- **DAIR Backend**: Contact DAIR support team
- **CLI Integration**: Create an issue in the SII CLI repository
- **Feature Requests**: Submit via GitHub issues

## Security Notes

- Credentials are stored in environment variables only
- Tokens are transmitted securely via HTTPS
- No sensitive data is logged in debug mode
- Session tokens expire according to DAIR backend policy