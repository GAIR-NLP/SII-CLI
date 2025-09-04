# YouTube分析工具 (YoutubeAnalyseTool)

## 概述

YouTube分析工具是一个专门用于分析YouTube视频的工具，它可以提取视频转录脚本并生成认知分析结果。该工具仅在使用SII认证时可用。
YouTube分析工具是一个专门用于分析YouTube视频的工具，它可以提取视频转录脚本并生成认知分析结果。该工具仅在使用SII认证时可用。

## 功能特性

- **视频转录提取**: 自动提取YouTube视频的转录脚本
- **认知分析**: 基于视频内容生成结构化的认知分析结果
- **本地文件保存**: 将转录脚本保存为本地文件，便于后续查看和处理
- **用户确认机制**: 在保存文件前显示确认对话框，确保用户知情同意
- **多语言支持**: 支持中英文认知内容的提取和显示
- **会话追踪**: 提供Engineer和Conversation会话ID用于追踪分析过程
- **规范化文件管理**: 文件保存在 `.sii/youtube-transcripts/` 目录下，符合项目组织规范

## 使用要求

### 认证要求
- 必须使用SII认证类型
- 必须使用SII认证类型
- 需要设置以下环境变量：
  - `SII_USERNAME`: SII用户名
  - `SII_PASSWORD`: SII密码
  - `SII_BASE_URL`: SII服务基础URL（可选，默认为 https://www.opensii.ai/backend）

### 支持的URL格式
- `https://www.youtube.com/watch?v=VIDEO_ID`
- `https://youtu.be/VIDEO_ID`

### ApprovalMode设置

工具的确认行为受系统的ApprovalMode设置影响：

- **DEFAULT**: 每次操作都会显示确认对话框
- **AUTO_EDIT**: 自动执行，跳过确认对话框
- **YOLO**: 自动执行所有操作

## 使用方法

### 基本用法

```typescript
import { YoutubeAnalyseTool } from '@gair/sii-cli-core';

const tool = new YoutubeAnalyseTool(config);

const result = await tool.execute({
  video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
}, signal);
```

### 参数说明

| 参数名 | 类型 | 必需 | 描述 |
|--------|------|------|------|
| video_url | string | 是 | 要分析的YouTube视频URL |

## 输出结果

### 成功响应

工具执行成功时会返回包含以下信息的结果：

- **视频URL**: 分析的视频链接
- **分析状态**: 分析结果状态
- **转录长度**: 提取的转录文本字符数
- **认知数量**: 生成的认知条目数量
- **会话ID**: Engineer和Conversation会话标识符
- **转录文件信息**: 保存的本地文件路径和名称
- **认知内容预览**: 前2个认知条目的问答内容
- **转录内容预览**: 转录文本的前500字符

### 用户确认机制

在分析YouTube视频并保存转录文件之前，工具会显示确认对话框，包含以下信息：
- 视频URL
- 将要保存的文件名
- 文件保存路径

用户可以选择：
- **继续**: 执行分析并保存文件
- **取消**: 取消操作
- **总是允许**: 对此类操作总是允许（根据ApprovalMode设置）

### 文件保存

完整的分析报告（包含转录脚本和认知分析）会自动保存到项目的 `.sii/youtube-transcripts/` 文件夹中，文件命名格式为：
```
YouTube_Analysis_{VIDEO_ID}_{TIMESTAMP}.md
```

保存路径示例：
```
./.sii/youtube-transcripts/YouTube_Analysis_dQw4w9WgXcQ_2025-08-20T10-30-45.md
```

**文件格式**：Markdown格式，包含：
- 基本信息（视频URL、提取时间、统计数据）
- 完整的视频转录（保持YouTube API原始格式）
- 结构化的认知分析（Markdown格式化）

### 示例输出

```
**✅ YouTube视频分析完成**

**视频URL**: https://www.youtube.com/watch?v=dQw4w9WgXcQ
**分析状态**: success
**转录长度**: 1000 字符
**认知数量**: 3
**Engineer会话ID**: eng_sess_001
**Conversation会话ID**: conv_sess_001

**📄 分析报告已保存**
**文件名**: YouTube_Analysis_dQw4w9WgXcQ_2025-08-20T10-30-45.md
**保存路径**: /path/to/project/.sii/youtube-transcripts/YouTube_Analysis_dQw4w9WgXcQ_2025-08-20T10-30-45.md

**🧠 认知内容预览** (显示前2个):

**认知 1**:
**问题**: 这个视频的主要内容是什么？
**答案**: 这个视频介绍了机器学习的基本概念...

**认知 2**:
**问题**: 视频中提到了哪些关键技术？
**答案**: 视频中主要讨论了深度学习、神经网络...

**📝 转录内容预览** (前500字符):

Welcome to this tutorial on machine learning. In this video, we will explore the fundamental concepts...

分析完成！完整的分析报告已保存到本地文件。
```

### 保存文件格式示例

生成的Markdown文件结构如下：

```markdown
# YouTube视频分析报告

## 基本信息

- **视频URL**: https://www.youtube.com/watch?v=dQw4w9WgXcQ
- **提取时间**: 2025-08-20T10:30:45.123Z
- **转录长度**: 1000 字符
- **认知数量**: 3

## 视频转录

[YouTube API返回的原始Markdown格式转录内容]

## 认知分析

### 认知 1

**问题（中文）**: 这个视频的主要内容是什么？

**答案（中文）**: 这个视频介绍了机器学习的基本概念...

---

### 认知 2

**问题（英文）**: What are the key technologies mentioned?

**答案（英文）**: The video discusses deep learning, neural networks...

---
```

## 错误处理

### 常见错误

1. **无效的视频URL**
   ```
   Error: The 'video_url' must be a valid YouTube URL
   ```

2. **缺少SII认证**
2. **缺少SII认证**
   ```
   Error: SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.
   Error: SII credentials not found. Please set SII_USERNAME and SII_PASSWORD environment variables.
   ```

3. **API调用失败**
   ```
   Error: YouTube analyze API returned status 400: Bad Request
   ```

4. **分析失败**
   ```
   ❌ YouTube视频分析失败
   状态: error
   ```

## API端点

工具调用的SII API端点：
工具调用的SII API端点：
- **URL**: `POST /engineer/youtube/analyze`
- **认证**: Bearer Token
- **请求体**: `{ "video_url": "https://..." }`

## 开发和测试

### 运行测试

```bash
cd packages/core
npm test -- youtube-analyse.test.ts
```

### 测试覆盖

测试包括：
- 参数验证测试
- URL格式验证
- 认证检查
- API响应处理
- 错误场景处理
- 工具属性验证

## 注意事项

1. **网络要求**: 需要能够访问SII服务和YouTube
1. **网络要求**: 需要能够访问SII服务和YouTube
2. **文件权限**: 需要在当前目录创建文件的权限
3. **视频可用性**: 确保YouTube视频可以公开访问
4. **服务限制**: 受SII服务的速率限制和配额限制
4. **服务限制**: 受SII服务的速率限制和配额限制

## 相关工具

- [SII认知工具](./sii-cognitions.md)
- [SII深度研究工具](./sii-deep-research.md)
- [SII网页搜索工具](./sii-web-search.md)
- [SII认知工具](./sii-cognitions.md)
- [SII深度研究工具](./sii-deep-research.md)
- [SII网页搜索工具](./sii-web-search.md)

## 更新日志

- **v1.1.0**:
  - 🔧 修复重复文件保存问题，现在只生成一个完整的分析文件
  - 📄 文件格式改为Markdown (.md)，提升可读性
  - 🎨 优化认知分析的Markdown格式化
  - 📁 文件命名从 `YouTube_Transcript_` 改为 `YouTube_Analysis_`
  - ✅ 确保转录脚本和认知分析在同一文件中
- **v1.0.0**: 初始版本，支持基本的YouTube视频分析功能
