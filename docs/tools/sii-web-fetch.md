# SII Web Fetch Tool (`sii_web_fetch`)

This document describes the `sii_web_fetch` tool for the SII CLI when using SII authentication.

## Description

The `sii_web_fetch` tool is a specialized web content fetching tool that uses the SII backend service for enhanced web scraping capabilities. It is automatically enabled when using SII authentication and provides an alternative to the standard `web_fetch` tool.

### Key Features

- **SII Backend Integration**: Uses SII's `/engineer/browse` API endpoint for reliable web content extraction
- **Authentication Management**: Automatic token acquisition and refresh using SII credentials
- **Multiple URL Support**: Can process up to 20 URLs in a single request
- **GitHub URL Conversion**: Automatically converts GitHub blob URLs to raw content URLs
- **Error Handling**: Robust error handling with automatic retry on authentication failures

### Arguments

`sii_web_fetch` takes one argument:

- `prompt` (string, required): A comprehensive prompt that includes the URL(s) (up to 20) to fetch and specific instructions on how to process their content. For example: `"Summarize https://example.com/article and extract key points from https://another.com/data"`. The prompt must contain at least one URL starting with `http://` or `https://`.

## Prerequisites

To use the SII Web Fetch tool, you need:

1. **SII Authentication**: The tool is only available when using SII authentication mode
2. **SII Credentials**: Set the following environment variables:
   ```bash
   export SII_USERNAME="your_username"
   export SII_PASSWORD="your_password"
   export SII_BASE_URL="https://www.opensii.ai/backend"  # optional
   ```

## How to use `sii_web_fetch` with the SII CLI

The tool is automatically selected when you're authenticated with SII. Simply use natural language prompts that contain URLs, and the tool will be invoked automatically.

### Automatic Tool Selection

The SII CLI automatically chooses between `web_fetch` and `sii_web_fetch` based on your authentication method:

- **SII Authentication**: Uses `sii_web_fetch` (this tool)
- **Other Authentication**: Uses standard `web_fetch`

### Usage Examples

#### Basic Web Content Fetching

```
sii_web_fetch(prompt="Fetch and summarize the content from https://example.com/article")
```

#### Multiple URL Processing

```
sii_web_fetch(prompt="Compare the content from https://site1.com and https://site2.com, highlighting the key differences")
```

#### GitHub Repository Content

```
sii_web_fetch(prompt="Extract the main features from https://github.com/user/repo/blob/main/README.md")
```

#### Specific Data Extraction

```
sii_web_fetch(prompt="Extract all the pricing information from https://company.com/pricing and format it as a table")
```

## API Integration Details

### Authentication Flow

1. **Token Check**: The tool first checks for an existing valid SII token
2. **Credential Validation**: Verifies that SII username and password are available
3. **Login Request**: If needed, authenticates with SII using `/auth/login` endpoint
4. **Token Storage**: Stores the access token for subsequent requests

### Browse API Call

The tool makes POST requests to the SII `/engineer/browse` endpoint:

```json
{
  "url": "https://example.com"
}
```

With headers:

```
Authorization: Bearer <sii_token>
Content-Type: application/json
```

### Response Handling

The tool expects responses in the format:

```json
{
  "success": true,
  "content": "Extracted web page content..."
}
```

## Error Handling

The tool includes comprehensive error handling for:

- **Authentication Failures**: Automatic token refresh and retry
- **Network Issues**: Graceful handling of connection problems
- **API Errors**: Clear error messages for various failure scenarios
- **Invalid URLs**: Validation of URL format and accessibility

## Comparison with Standard Web Fetch

| Feature         | Standard `web_fetch` | SII `sii_web_fetch`     |
| --------------- | -------------------- | ------------------------- |
| Backend         | Gemini API           | SII Backend              |
| Authentication  | API Key              | SII Credentials          |
| Private URLs    | Limited support      | Enhanced support          |
| Rate Limiting   | Gemini limits        | SII limits               |
| Content Quality | Good                 | Optimized for development |

## Troubleshooting

### Common Issues

1. **Authentication Errors**

   ```
   Error: SII credentials not found
   ```

   **Solution**: Set `SII_USERNAME` and `SII_PASSWORD` environment variables

2. **Token Expiry**

   ```
   Error: SII authentication failed
   ```

   **Solution**: The tool automatically refreshes tokens, but check your credentials if this persists

3. **URL Access Issues**
   ```
   Error: Failed to fetch content from any of the provided URLs
   ```
   **Solution**: Verify the URLs are accessible and not behind authentication

### Debug Mode

Enable debug logging to see detailed API interactions:

```bash
DEBUG=1 npm start
```

## Security Considerations

- **Credential Storage**: SII credentials are only stored in environment variables
- **Token Management**: Access tokens are automatically managed and refreshed
- **HTTPS**: All API communications use HTTPS encryption
- **No Logging**: Sensitive data is not logged in debug mode

## Integration with SII CLI

The tool integrates seamlessly with the SII CLI's tool selection system:

1. **Automatic Selection**: Chosen automatically when using SII authentication
2. **Confirmation Prompts**: Respects user approval settings
3. **Tool Registry**: Dynamically registered based on authentication type
4. **Error Reporting**: Consistent error handling with other CLI tools

## Development Notes

### File Structure

```
packages/core/src/tools/
├── sii-web-fetch.ts          # Main implementation
├── sii-web-fetch.test.ts     # Unit tests
└── web-fetch.ts               # Standard web fetch tool
```

### Key Classes

- `SIIWebFetchTool`: Main tool implementation
- `SIIWebFetchToolParams`: Parameter interface
- `Config.selectBestWebFetchTool()`: Tool selection logic

### Testing

Run the unit tests:

```bash
cd packages/core
npm test -- src/tools/sii-web-fetch.test.ts
```

Run the integration test:

```bash
python3 test_sii_webfetch_integration.py
```

## Future Enhancements

Potential improvements for future versions:

1. **Content Processing**: Integration with LLM for intelligent content processing
2. **Caching**: Response caching for frequently accessed URLs
3. **Batch Processing**: Optimized handling of multiple URLs
4. **Content Filtering**: Advanced filtering options for specific content types
5. **Metadata Extraction**: Enhanced metadata extraction capabilities

## Support

For issues related to:

- **SII Backend**: Contact SII support team
- **Tool Integration**: Create an issue in the SII CLI repository
- **Feature Requests**: Submit via GitHub issues
