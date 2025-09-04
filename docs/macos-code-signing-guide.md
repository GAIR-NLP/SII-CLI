# macOS 可执行文件 "文件损坏" 问题解决方案

## 问题原因

当你在非 macOS 系统（如 Linux 或 Windows）上使用 Bun 跨平台编译 macOS 可执行文件时，生成的文件缺少 Apple 要求的代码签名。macOS 的 Gatekeeper 安全系统会阻止运行未签名的可执行文件，显示"文件损坏"或"无法验证开发者"的错误。

这是 **正常的安全机制**，不是真的文件损坏。

## 解决方案

### 方案 1：自动签名（推荐）

如果你有 Apple Developer ID 证书：

```bash
# 在 macOS 上运行
npm run sign:macos
```

这个脚本会：
- 自动检测你的 Developer ID 证书
- 签名所有 macOS 可执行文件
- 添加必要的权限（JIT 支持等）
- 验证签名是否成功

### 方案 2：手动签名

如果有 Developer ID 证书，也可以手动签名：

```bash
# 创建权限文件
cat > entitlements.plist << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>com.apple.security.cs.allow-jit</key>
    <true/>
    <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
    <true/>
    <key>com.apple.security.cs.disable-executable-page-protection</key>
    <true/>
</dict>
</plist>
EOF

# 签名可执行文件
codesign --deep --force --sign "Developer ID Application: Your Name" \
  --entitlements entitlements.plist --timestamp --options runtime \
  ./dist/sii-macos-arm64

# 验证签名
codesign -vvv --verify ./dist/sii-macos-arm64
```

### 方案 3：移除隔离属性（仅用于测试）

如果没有 Developer ID 证书，可以临时移除隔离属性：

```bash
# 移除隔离属性
xattr -d com.apple.quarantine ./dist/sii-macos-arm64

# 或者让系统提示时在安全设置中点击"仍要打开"
```

**注意**: 这种方法只适合自己测试，不适合分发给其他用户。

### 方案 4：系统设置允许

1. 尝试运行可执行文件
2. 系统弹出安全警告
3. 打开 "系统偏好设置" → "安全性与隐私"
4. 在"通用"标签页点击"仍要打开"

## Apple Developer ID 证书获取

如果你需要分发给其他用户，建议获取 Apple Developer ID：

1. **注册 Apple Developer Program**
   - 访问 https://developer.apple.com/programs/
   - 年费 $99 USD

2. **创建 Developer ID Application 证书**
   - 登录 Apple Developer 网站
   - 进入 "Certificates, Identifiers & Profiles"
   - 创建新证书，选择 "Developer ID Application"

3. **下载并安装证书**
   - 下载 .cer 文件
   - 双击安装到 macOS 钥匙串

4. **验证安装**
   ```bash
   security find-identity -v -p codesigning
   ```

## 构建流程建议

### 开发阶段
```bash
# 在任何平台构建
npm run build:executables

# 在 macOS 上签名（如果需要）
npm run sign:macos
```

### 生产发布
```bash
# 1. 在任何平台构建可执行文件
npm run build:executables

# 2. 在 macOS 上签名
npm run sign:macos

# 3. 创建分发包
npm run build:release
```

## 为什么会出现这个问题？

1. **macOS 安全机制**: 从 macOS Catalina 开始，Gatekeeper 要求所有可执行文件都必须签名
2. **跨平台编译限制**: Apple 的代码签名工具只能在 macOS 上运行
3. **Bun 跨平台编译**: 虽然 Bun 支持跨平台编译，但无法在非 macOS 系统上签名

## 常见错误信息

- "文件已损坏，无法打开"
- "无法验证开发者"
- "Apple 无法检查该应用是否包含恶意软件"
- "无法打开，因为来自身份不明的开发者"

这些都是缺少代码签名导致的，不是真的文件损坏。

## 最佳实践

1. **CI/CD 流程**: 在 Linux/Windows 上构建，在 macOS runner 上签名
2. **本地开发**: 可以使用移除隔离属性的方法快速测试
3. **用户分发**: 必须使用正确签名的版本
4. **公证 (Notarization)**: 对于更广泛的分发，考虑进行 Apple 公证

## 相关资源

- [Apple Developer Documentation - Code Signing](https://developer.apple.com/documentation/security/code_signing_services)
- [Bun Documentation - Cross-compilation](https://bun.sh/docs/bundler/executables#cross-compile-to-other-platforms)
- [macOS Gatekeeper](https://support.apple.com/en-us/102445)
