# sii-cli
A command-line AI workflow tool that accelerates your workflows for doing anything.

# Init commands

```
git clone https://github.com/GAIR-NLP/sii-cli.git

cd sii-cli

# 添加 gemini-cli 作为远程仓库
git remote add gemini-source https://github.com/google-gemini/gemini-cli.git

# 拉取 gemini-cli 的所有代码
git fetch gemini-source

# 添加 qwen-code 作为远程仓库
git remote add qwen-source https://github.com/QwenLM/qwen-code.git

# 拉取 qwen-code 的所有代码
git fetch qwen-source

# 查看远程分支
git branch -r

# 切换到 main 分支（如果不在的话）
git checkout main

# 将 gemini-cli 的 main 分支合并到仓库
# 使用 --allow-unrelated-histories 因为这是两个不相关的 Git 历史
git merge gemini-source/main --allow-unrelated-histories

```

同步命令：
```
# 拉取 gemini-cli 的最新更改
git fetch gemini-source

# 合并最新更改
git merge gemini-source/main

# 解决冲突（如果有）
# 重新运行品牌化替换
# 提交更改
```