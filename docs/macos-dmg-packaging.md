# macOS DMG 打包与分发指南

当你拿到一台 macOS 机器后，可按本文将本项目打包为 .dmg 供他人下载安装。

## 前置条件
- macOS 10.15+（Intel 或 Apple Silicon）
- Python 3.9+ 可用（系统自带或经 Homebrew 安装）
- 可选：Apple Developer ID 证书（用于签名与更佳的分发体验）

仓库已内置 `scripts/create-dmg.py`，使用 Python 库 dmgbuild 生成 DMG。

## 一次性依赖安装
```bash
npm run dmg:deps   # 安装 dmgbuild（python3 -m pip install --user dmgbuild）
```

## 构建与生成 DMG
- 方式 A：分别执行
```bash
npm run build:release  # 产出 dist/sii-cli-macos[(-arm64)].app
npm run dmg            # 基于 .app 生成 .dmg
```
- 方式 B：一条命令
```bash
npm run build:macos:dmg
```
生成文件位于 dist/：
- sii-cli-macos-x64-v<version>.dmg
- sii-cli-macos-arm64-v<version>.dmg

## 签名与公证（推荐）
为避免 Gatekeeper “文件已损坏/无法验证开发者”提示，建议：
```bash
npm run sign:macos   # 在 macOS 上对二进制签名
```
若需要更广泛分发，可使用 `xcrun notarytool` 公证并 staple。详见 `docs/macos-code-signing-guide.md`。

## 故障排查
- `npm run dmg` 报错：
  - 确认 `python3 --version` 正常
  - `python3 -m pip show dmgbuild` 能找到包
  - dist 下存在 `sii-cli-macos.app` 或 `sii-cli-macos-arm64.app`
- 仅自测时遇到“文件已损坏”：
```bash
xattr -d com.apple.quarantine "dist/sii-cli-macos*.app"
```

## 常见问答
- 能在 Linux 上直接生成 DMG 吗？不推荐。请在 macOS 上执行以获得稳定结果。
- Intel/ARM 需要分别打包？脚本会分别生成，文件名包含架构后缀。