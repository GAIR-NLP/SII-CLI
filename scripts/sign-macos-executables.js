#!/usr/bin/env node

/**
 * macOS Code Signing Helper Script
 * This script helps sign macOS executables to fix "file damaged" errors
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';

const distDir = 'dist';

console.log('🍎 macOS Code Signing Helper');
console.log('===============================');

// Check if we're on macOS
if (process.platform !== 'darwin') {
  console.log('❌ This script must be run on macOS');
  console.log('   Cross-compiled macOS executables can only be signed on macOS');
  process.exit(1);
}

// Find macOS executables
const macOSExecutables = [
  { path: path.join(distDir, 'sii-cli-macos'), name: 'macOS (x64)' },
  { path: path.join(distDir, 'sii-cli-macos-arm64'), name: 'macOS (ARM64)' }
];

const existingExecutables = macOSExecutables.filter(exec => fs.existsSync(exec.path));

if (existingExecutables.length === 0) {
  console.log('❌ No macOS executables found in dist/ directory');
  console.log('   Please run "npm run build:executables" first');
  process.exit(1);
}

// Check for signing identity
let signingIdentity = null;
try {
  console.log('🔍 Checking for Apple Developer ID certificate...');
  const identities = execSync('security find-identity -v -p codesigning', { encoding: 'utf8' });
  const developerIdMatch = identities.match(/Developer ID Application: ([^"]+)/);
  
  if (developerIdMatch) {
    signingIdentity = developerIdMatch[0];
    console.log(`✅ Found signing identity: ${signingIdentity}`);
  } else {
    console.log('❌ No Developer ID Application certificate found');
    console.log('');
    console.log('To get a certificate:');
    console.log('1. Join the Apple Developer Program');
    console.log('2. Create a Developer ID Application certificate');
    console.log('3. Download and install it in Keychain');
    console.log('');
    console.log('Alternatively, for testing only, you can remove quarantine:');
    existingExecutables.forEach(exec => {
      console.log(`   xattr -d com.apple.quarantine "${exec.path}"`);
    });
    process.exit(1);
  }
} catch (error) {
  console.log('❌ Error checking for certificates:', error.message);
  process.exit(1);
}

// Create entitlements file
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

console.log('📝 Creating entitlements file...');
fs.writeFileSync(entitlementsPath, entitlementsContent);

// Sign each executable
console.log('🔒 Signing executables...');
for (const executable of existingExecutables) {
  try {
    console.log(`   Signing ${executable.name}...`);
    
    // Make sure it's executable
    fs.chmodSync(executable.path, '755');
    
    // Sign with Developer ID
    execSync(`codesign --deep --force -vvvv --sign "${signingIdentity}" --entitlements "${entitlementsPath}" --timestamp --options runtime "${executable.path}"`, {
      stdio: 'inherit'
    });
    
    // Verify signature
    console.log(`   Verifying ${executable.name}...`);
    execSync(`codesign -vvv --verify "${executable.path}"`, { stdio: 'inherit' });
    
    // Check if it can run (basic test)
    try {
      execSync(`"${executable.path}" --version`, { timeout: 5000, stdio: 'pipe' });
      console.log(`   ✅ ${executable.name} signed and verified successfully`);
    } catch (runError) {
      console.log(`   ⚠️  ${executable.name} signed but may have runtime issues`);
    }
    
  } catch (signError) {
    console.log(`   ❌ Failed to sign ${executable.name}:`, signError.message);
  }
}

// Clean up
fs.unlinkSync(entitlementsPath);

console.log('');
console.log('🎉 Code signing completed!');
console.log('');
console.log('Your macOS executables should now work without "file damaged" errors.');
console.log('You can distribute them to other macOS users.');
console.log('');
console.log('📦 Next steps:');
console.log('1. Test the executables on your Mac');
console.log('2. Run "npm run build:release" to create distribution packages');
console.log('3. Consider notarizing for wider distribution (xcrun notarytool)');
