# macOS Executable "File Damaged" Issue - Quick Fix

## The Problem

When you cross-compile macOS executables using Bun on non-macOS systems (Linux/Windows), the resulting files lack Apple's required code signature. macOS Gatekeeper blocks these files showing "file damaged" or "developer cannot be verified" errors.

**This is NOT actual file corruption** - it's a security mechanism.

## Quick Solutions

### 🚀 Fastest Fix (Testing Only)

```bash
# Remove quarantine attribute
xattr -d com.apple.quarantine ./dist/sii-cli-macos-arm64
chmod +x ./dist/sii-cli-macos-arm64

# Now it should run
./dist/sii-cli-macos-arm64 --version
```

### 🛡️ Proper Fix (Distribution)

If you have Apple Developer ID:

```bash
# On macOS, run our helper script
./scripts/fix-macos-executables.sh

# Or use the npm script
npm run sign:macos
```

### 🏢 Production Workflow

```bash
# 1. Build on any platform
npm run build:executables

# 2. Sign on macOS (if distributing)
npm run sign:macos

# 3. Create distribution packages
npm run build:release
```

## Why This Happens

1. **macOS Security**: Gatekeeper requires code signatures since Catalina
2. **Cross-compilation Limitation**: Apple's signing tools only work on macOS  
3. **Bun Support**: Bun can cross-compile but can't sign on non-Mac systems

## Files Created

The build process now creates helpful files:

- `dist/sign-sii-cli-macos.sh` - Manual signing script for x64
- `dist/sign-sii-cli-macos-arm64.sh` - Manual signing script for ARM64
- `scripts/fix-macos-executables.sh` - Interactive fix tool
- `docs/macos-code-signing-guide.md` - Detailed guide

## Error Messages You Might See

- "文件已损坏，无法打开" / "File is damaged and can't be opened"
- "无法验证开发者" / "Cannot verify developer"  
- "Apple cannot check for malicious software"
- "Cannot open because it is from an unidentified developer"

**All of these mean the same thing: missing code signature**

## Need an Apple Developer ID?

1. Join Apple Developer Program ($99/year)
2. Create Developer ID Application certificate
3. Download and install in Keychain
4. Run our signing scripts

See full guide: `docs/macos-code-signing-guide.md`
