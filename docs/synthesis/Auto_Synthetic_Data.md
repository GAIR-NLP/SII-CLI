## 原始的人工流程步骤

- 根据我们用脚本自动合成的 json 文件，可以指定文件路径某个特定json文件，或者指定一个文件夹路径下的所有符合格式的json文件自动挨个批量合成：
```json
{
  "test_query": "",
  "repo_id": "",
  "pr_id": "",
  "task_category": "",
  "modified_files": [
    "",
    ""
  ],
  "related_files": [
    "",
    ""
  ],
  "reasoning": "",
  "repo_url": "https://github.com/xxx-org/xxx-repo/pull/xxx",
  "patch": [
    {
      "path": "",
      "patch": ""
    },
    {
      "path": "",
      "patch": ""
    }
  ],
  "head_sha": "",
  "base_sha": ""
}
```

在我们指定的另一个 workspace 文件夹路径下，逐个执行：
- 根据  "repo_url" 克隆对应的仓库；
- 进入仓库，根据 "base_sha" 创建并切换到对应的分支；
- 运行 sii 启动 CLI 程序，输入 "test_query" ，让模型开始执行（采用 YOLO 模式，默认自动批准执行下去）；
- 等模型结束一轮修改后（nextSpeaker="user"），通过 `git diff > changes.diff` 获得文件变化
- 将这个 diff 文件应用到我们的 Judge 提示词（比如可以考虑调用 sub agent，或者另外新启一个全新的 Judge，不需要其他对话历史之类的信息，就是单纯调用来Judge，应该这里也用不到CLI的能力，只是普通的调用API对话得到结果就行）中：

````
# Code Model Judge Prompt

You are an expert code reviewer tasked with evaluating whether an AI-generated patch achieves the same functional effect as a reference GitHub PR patch. Your role is to identify errors, bugs, and deviations from requirements while recognizing that different implementations can be functionally equivalent.

## Input Format

You will receive the following inputs:

**Original GitHub PR patch:**
```
{ORIGINAL_PATCH} (原始json中的所有"patch")
```

**AI-generated patch:**
```
{AI_GENERATED_PATCH} (生成的最新"changes.diff")
```

**User query:**
```
{USER_QUERY} (原始json中的"test_query")
```

## Evaluation Criteria
……省略，之后由我具体填充

## Output Format

You must output your analysis in JSON format containing only the critical errors found. Use the following structure:

```json
{
  "critical_errors": [
    {
      "id": 1,
      "type": "Critical Runtime Bug | Requirement Violation | API Contract Issue",
      "title": "Brief error title",
      "description": "Clear explanation of what's wrong",
      "location": {
        "file": "path/to/file",
        "line": "line number or method name",
        "code_snippet": "relevant code that has the issue"
      },
      "impact": "How this affects functionality",
      "fix_suggestion": "Brief description of how to correct it"
    }
  ]
}
```

If no critical errors are found, return:
```json
{
  "critical_errors": []
}
```

## Example Output

```json
{
  "critical_errors": [
    {
      "id": 1,
      "type": "Critical Runtime Bug",
      "title": "Infinite Recursion in setattr Method",
      "description": "The setattr method calls itself with 'setattr(self, name, value)' which creates infinite recursion and will cause a stack overflow",
      "location": {
        "file": "pydantic/main.py",
        "line": "setattr method, line 85",
        "code_snippet": "setattr(self, name, value)"
      },
      "impact": "Application will crash with stack overflow when setattr method is called",
      "fix_suggestion": "Use 'object.__setattr__(self, name, value)' instead to avoid recursion"
    },
    {
      "id": 2,
      "type": "Requirement Violation",
      "title": "Incorrect Error Message Format",
      "description": "Error message format doesn't match the expected format specified in requirements",
      "location": {
        "file": "pydantic/main.py",
        "line": "setattr method error message",
        "code_snippet": "f'field \"{name}\" not permitted'"
      },
      "impact": "Tests expecting specific error message format will fail",
      "fix_suggestion": "Use f'\"{self.__class__.__name__}\" object has no field \"{name}\"' format"
    }
  ]
}
```

……省略
````

- 如果 critical_errors 为空，可以结束这一轮，然后给对应生成的轨迹记录log的 json 文件打上标记，比如用了几轮，是否成功；
- 如果 critical_errors 不为空，需要将 Judge 的 json 结果直接输入给 CLI 中，然后继续下一轮；
- 我们可以设置一个参数，比如 --max-turns 3 之类的，超出的就算作失败，记录到轨迹json文件中，方便筛选剔除；

这样我们旧能实现尽量批量的根据合成的 PR 数据来自动合成轨迹了。现在我们需要固定这套流程给 CLI ，比如通过某些 - 参数来启动和配置对应的，尽量可配置，比如运行模型和Judge模型分别用什么，指定SII的用户名和密码登录对应账号，读取路径，是否批量，等等，高度可调整定制，灵活自由
