# 🛠️ 跨平台构建环境配置指南

## 📋 完整的环境配置步骤

### 第一步：在有 sudo 权限的机器上安装依赖

```bash
# Ubuntu/Debian 系统
sudo apt update
sudo apt install -y imagemagick zip unzip p7zip-full wine64 winbind

# CentOS/RHEL/Rocky Linux 系统  
sudo yum install -y ImageMagick zip unzip p7zip wine
# 或者新版本使用
sudo dnf install -y ImageMagick zip unzip p7zip wine

# macOS 系统 (如果有 macOS 机器)
brew install imagemagick p7zip wine-crossover
```

### 第二步：验证工具安装

```bash
# 验证图像处理工具
convert --version
magick --version  # ImageMagick 7.x
identify --version

# 验证压缩工具  
zip --version
7z
unzip

# 验证 Wine (首次使用需要配置)
wine --version
winecfg  # 打开配置窗口，选择 Windows 版本
```

### 第三步：准备图标文件

在项目根目录运行：

```bash
# 生成所有格式的图标文件
node scripts/prepare-icons.js
```

这会创建：
- `assets/icons/icon.png` - 原始 PNG 格式
- `assets/icons/icon.ico` - Windows ICO 格式 
- `assets/icons/icon.icns` - macOS ICNS 格式

### 第四步：构建可执行文件

```bash
# 完整构建流程
npm run build:executables

# 或者分步骤
npm run build      # TypeScript 编译
npm run bundle     # esbuild 打包
node scripts/build-executables.js  # 生成可执行文件
```

### 第五步：后处理图标

```bash
# 为可执行文件添加图标
node scripts/post-build-icon-processing.js
```

### 第六步：创建分发包

```bash
# 创建最终用户分发包
npm run build:release
```

## 🔧 故障排除

### 问题 1: ImageMagick 转换失败

```bash
# 检查 ImageMagick 策略配置
sudo vim /etc/ImageMagick-6/policy.xml
# 或
sudo vim /etc/ImageMagick-7/policy.xml

# 确保 ICO 格式未被禁用，找到如下行并注释掉：
<!-- <policy domain="coder" rights="none" pattern="ICO" /> -->
```

### 问题 2: Wine 配置问题

```bash
# 初始化 Wine 环境
winecfg
# 在弹出的窗口中：
# 1. 选择 "Applications" 标签
# 2. Windows Version 选择 "Windows 10"
# 3. 点击 OK

# 测试 Wine 是否工作
wine notepad
```

### 问题 3: rcedit 权限问题

```bash
# 如果 rcedit 报权限错误
chmod +x ~/.nvm/versions/node/*/lib/node_modules/rcedit/bin/*.exe

# 或者重新安装 rcedit
npm uninstall -g rcedit
npm install -g rcedit
```

### 问题 4: ZIP 工具替代方案

如果没有 `zip` 命令，可以使用其他工具：

```bash
# 使用 7z 替代
7z a -tzip archive.zip folder/

# 使用 tar (虽然不是 ZIP 格式)
tar -czf archive.tar.gz folder/

# 使用 Node.js 脚本 (推荐)
npm install archiver
node -e "
const fs = require('fs');
const archiver = require('archiver');
const output = fs.createWriteStream('output.zip');
const archive = archiver('zip');
archive.pipe(output);
archive.directory('folder/', false);
archive.finalize();
"
```

## 📁 最终文件结构

构建完成后你会得到：

```
dist/
├── sii-cli-windows-v0.0.18.zip     # Windows 完整包
├── sii-cli-linux-v0.0.18.tar.gz    # Linux 完整包  
├── sii-cli-macos-v0.0.18.dmg       # macOS 完整包
├── sii-cli-linux                   # 原始可执行文件
├── sii-macos                       # 原始可执行文件
├── sii-macos-arm64                 # 原始可执行文件
├── sii-windows.exe                 # 原始可执行文件 (带图标)
├── sii-macos.app/                  # macOS 应用程序包
├── sii-cli-macos                   # 原始可执行文件（Intel）
├── sii-cli-macos-arm64             # 原始可执行文件（Apple Silicon）
├── sii-cli-macos.app/              # macOS 应用程序包（Intel）
└── release-info.json               # 构建信息

assets/icons/
├── icon.png                        # 原始 PNG
├── icon.ico                        # Windows ICO
├── icon.icns                       # macOS ICNS
└── README.md                       # 图标信息
```

## 🎯 小白用户最终体验

### Windows 用户
1. 下载 `sii-cli-windows-v0.0.18.zip`
2. 解压到任意文件夹
3. 双击 `sii-cli.bat` 运行（推荐）
4. 或双击 `sii-cli.exe` 直接运行
5. 程序图标显示为你的自定义图标

### macOS 用户
1. 下载 `sii-cli-macos-v0.0.18.dmg`
2. 双击挂载 DMG 文件
3. 将 SII CLI.app 拖拽到 Applications 文件夹
4. 在 Launchpad 中找到程序并运行

### Linux 用户  
1. 下载 `sii-cli-linux-v0.0.18.tar.gz`
2. 解压：`tar -xzf sii-cli-linux-v0.0.18.tar.gz`
3. 运行：`./sii-cli-linux --help`
4. 可选：安装桌面快捷方式

## 🚀 自动化构建 (GitHub Actions)

如果你想在 GitHub 上自动化这个过程，可以使用我们之前创建的 `.github/workflows/build-release.yml`：

```yaml
# 推送 tag 时自动构建所有平台
git tag v0.0.18
git push --tags

# GitHub Actions 会自动：
# 1. 在 Windows 上构建 Windows 版本 (带图标)
# 2. 在 macOS 上构建 macOS 版本 (带图标) 
# 3. 在 Linux 上构建 Linux 版本
# 4. 创建 GitHub Release
# 5. 上传所有分发包
```

这样用户就可以直接从 GitHub Releases 页面下载对应平台的完整安装包！
