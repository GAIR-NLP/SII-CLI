#!/usr/bin/env node

/**
 * Build script to create standalone executables for all platforms
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const distDir = 'dist';
const bundlePath = 'bundle/sii.js';

console.log('🔧 Building standalone executables...');

// Ensure dist directory exists
if (!fs.existsSync(distDir)) {
  fs.mkdirSync(distDir);
}

// Step 1: Fix the bundle file
console.log('📝 Fixing bundle file...');
let content = fs.readFileSync(bundlePath, 'utf8');

// Remove the shebang line
content = content.replace(/^#!.*\n/, '');

// Find and replace duplicate createRequire imports
let createRequireFound = false;
const lines = content.split('\n');
const fixedLines = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  
  if (line.includes('import { createRequire } from "module"') || 
      line.includes("import { createRequire } from 'module'")) {
    if (createRequireFound) {
      // Skip this duplicate import
      continue;
    } else {
      createRequireFound = true;
    }
  }
  
  fixedLines.push(line);
}

// Write the fixed content
const fixedBundle = path.join(distDir, 'sii-fixed.js');
fs.writeFileSync(fixedBundle, fixedLines.join('\n'));
console.log(`✅ Fixed bundle created: ${fixedBundle}`);

// Step 2: Compile for all platforms using Bun
const platforms = [
  { target: 'bun-linux-x64', output: 'sii-cli-linux', name: 'Linux (x64)' },
  { target: 'bun-darwin-x64', output: 'sii-cli-macos', name: 'macOS (x64)' },
  { target: 'bun-darwin-arm64', output: 'sii-cli-macos-arm64', name: 'macOS (ARM64)' },
  { target: 'bun-windows-x64', output: 'sii-windows.exe', name: 'Windows (x64)' }
];

console.log('\n🚀 Compiling executables...');

for (const platform of platforms) {
  try {
    console.log(`   Building ${platform.name}...`);
    execSync(`bun build ${fixedBundle} --compile --target=${platform.target} --outfile=dist/${platform.output}`, {
      stdio: 'inherit'
    });
    console.log(`   ✅ ${platform.name} built successfully`);
  } catch (error) {
    console.error(`   ❌ Failed to build ${platform.name}:`, error.message);
  }
}

// Step 3: Create release info
const packageJson = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const releaseInfo = {
  version: packageJson.version,
  buildDate: new Date().toISOString(),
  platforms: platforms.map(p => p.name),
  description: 'Standalone executables - no Node.js installation required!'
};

fs.writeFileSync(path.join(distDir, 'release-info.json'), JSON.stringify(releaseInfo, null, 2));

// Step 4: Apply Windows manifest if available
const manifestPath = path.join(distDir, 'sii-windows.exe.manifest');
const windowsExePath = path.join(distDir, 'sii-windows.exe');

if (fs.existsSync(manifestPath) && fs.existsSync(windowsExePath)) {
  console.log('\n📋 Applying Windows manifest...');
  try {
    // Try to apply manifest using mt.exe if available (Windows SDK tool)
    try {
      execSync(`mt.exe -manifest "${manifestPath}" -outputresource:"${windowsExePath}";1`, { stdio: 'inherit' });
      console.log('✅ Windows manifest applied successfully');
    } catch (e) {
      console.log('⚠️  mt.exe not available - manifest will be used as external file');
    }
  } catch (error) {
    console.log(`⚠️  Manifest application failed: ${error.message}`);
  }
}

// Step 5: Post-process macOS executables for code signing compatibility
console.log('\nPost-processing macOS executables...');
const macOSExecutables = [
  { path: path.join(distDir, 'sii-cli-macos'), name: 'macOS (x64)' },
  { path: path.join(distDir, 'sii-cli-macos-arm64'), name: 'macOS (ARM64)' }
];

for (const executable of macOSExecutables) {
  if (fs.existsSync(executable.path)) {
    try {
      // Make executable
      fs.chmodSync(executable.path, '755');
      
      // Check if we're on macOS and have codesign available
      let shouldSign = false;
      let signingIdentity = null;
      
      if (process.platform === 'darwin') {
        try {
          // Check for signing identity
          const identities = execSync('security find-identity -v -p codesigning', { encoding: 'utf8' });
          const developerIdMatch = identities.match(/Developer ID Application: ([^"]+)/);
          if (developerIdMatch) {
            signingIdentity = developerIdMatch[0];
            shouldSign = true;
          }
        } catch (e) {
          console.log(`   ⚠️  No signing identity found for ${executable.name}`);
        }
        
        if (shouldSign && signingIdentity) {
          console.log(`   🔒 Signing ${executable.name} with: ${signingIdentity}`);
          try {
            // Create entitlements for JIT
            const entitlementsPath = path.join(distDir, 'entitlements.plist');
            const entitlementsContent = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>com.apple.security.cs.allow-jit</key>
    <true/>
    <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
    <true/>
    <key>com.apple.security.cs.disable-executable-page-protection</key>
    <true/>
    <key>com.apple.security.cs.allow-dyld-environment-variables</key>
    <true/>
    <key>com.apple.security.cs.disable-library-validation</key>
    <true/>
</dict>
</plist>`;
            
            if (!fs.existsSync(entitlementsPath)) {
              fs.writeFileSync(entitlementsPath, entitlementsContent);
            }
            
            // Sign the executable
            execSync(`codesign --deep --force -vvvv --sign "${signingIdentity}" --entitlements "${entitlementsPath}" --timestamp --options runtime "${executable.path}"`, {
              stdio: 'inherit'
            });
            
            // Verify signature
            execSync(`codesign -vvv --verify "${executable.path}"`, { stdio: 'inherit' });
            console.log(`   ✅ ${executable.name} signed successfully`);
            
          } catch (signError) {
            console.log(`   ⚠️  Failed to sign ${executable.name}: ${signError.message}`);
            console.log(`   💡 You can manually sign later with: codesign --deep --force --sign "Developer ID Application: YourName" --timestamp --options runtime "${executable.path}"`);
          }
        } else {
          console.log(`   ⚠️  ${executable.name} not signed - no Developer ID certificate found`);
          console.log(`   💡 To enable automatic signing, install an Apple Developer ID certificate`);
        }
      } else {
        console.log(`   ⚠️  ${executable.name} not signed - not running on macOS`);
        console.log(`   💡 Cross-platform built macOS executables need to be signed on macOS`);
      }
      
      // Create a helper script for manual signing
      const signScriptPath = path.join(distDir, `sign-${path.basename(executable.path)}.sh`);
      const signScript = `#!/bin/bash
# Manual signing script for ${executable.name}
# Run this on macOS with a valid Developer ID certificate

set -e

EXECUTABLE_PATH="${executable.path}"
ENTITLEMENTS_PATH="${path.join(distDir, 'entitlements.plist')}"

echo "🔍 Checking for Developer ID certificate..."
SIGNING_IDENTITY=$(security find-identity -v -p codesigning | grep "Developer ID Application" | head -1 | cut -d'"' -f2)

if [ -z "$SIGNING_IDENTITY" ]; then
    echo "❌ No Developer ID certificate found"
    echo "   Please install a Developer ID certificate from Apple Developer Portal"
    exit 1
fi

echo "🔒 Signing with: $SIGNING_IDENTITY"
codesign --deep --force -vvvv --sign "$SIGNING_IDENTITY" --entitlements "$ENTITLEMENTS_PATH" --timestamp --options runtime "$EXECUTABLE_PATH"

echo "✅ Verifying signature..."
codesign -vvv --verify "$EXECUTABLE_PATH"

echo "🎉 ${executable.name} signed successfully!"
echo "💡 You may now distribute this executable to macOS users"
`;
      
      fs.writeFileSync(signScriptPath, signScript);
      fs.chmodSync(signScriptPath, '755');
      
    } catch (error) {
      console.log(`   ❌ Failed to process ${executable.name}: ${error.message}`);
    }
  }
}

console.log('\n🎉 Build completed!');
console.log('\n📦 Generated files:');
execSync('ls -lh dist/', { stdio: 'inherit' });

console.log('\n✨ Usage:');
console.log('  Linux:   ./dist/sii-cli-linux');
console.log('  macOS:   ./dist/sii-cli-macos (may need signing on macOS)');
console.log('  Windows: ./dist/sii-windows.exe');

console.log('\n⚠️  macOS Executable Notes:');
console.log('  • Cross-compiled macOS executables may show "file damaged" error');
console.log('  • This is due to missing code signature required by macOS Gatekeeper');
console.log('  • Run the generated sign-*.sh scripts on macOS to fix this');
console.log('  • Or use the manual workaround below for testing');

console.log('\n🔧 macOS Manual Workaround (for testing only):');
console.log('  1. Right-click the executable → "Open With" → "Terminal"');
console.log('  2. Or run: xattr -d com.apple.quarantine ./dist/sii-cli-macos*');
console.log('  3. Or go to System Preferences → Security → Allow anyway');

console.log('\n💡 These executables include the Bun runtime and work without Node.js!');
console.log('\n🚀 Next step: Run "npm run build:release" for complete distribution packages');
