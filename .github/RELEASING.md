# 发布鲸鱼娘桌面伙伴

1. 将插件源码、测试和 `dsh-plugin-whale-pet/package.json` 中的新版本合入 `main`。从同一个源码提交创建 `release/whale-pet-X.Y.Z` 分支。保留根目录角色卡的独立版本。
2. 在该发布分支手动运行 `Build Whale Pet for Windows and macOS`。等 Windows 和 macOS 两个任务成功后，从运行页面 URL 复制数字编号。
3. 在 `main` 上运行 `Publish Whale Pet and update DSH index`，填入上一步的编号。这个操作会公开发布。工作流核对仓库、分支、提交、版本与制品校验值，把已构建的 `lib` 提交到发布分支，创建 `vX.Y.Z` GitHub Release，核对附件后更新主线索引与 README。索引保留旧版本。相同制品可重复运行，已有标签或发布提交不匹配时会停止。
4. 到 DSH「发现」刷新自有索引，核对安装来源是发布提交下的 `dsh-plugin-whale-pet`。检查 README 的首个安装章节只有一条指向 GitHub Release 的 `dsh plugin` 命令。

[DSH Market](https://github.com/2BingLing/dsh-market) 定期抓取 README。Git 子目录参数容易在提取注释时被截断，命令使用带版本号的双平台包。请勿让同名 npm 包或根目录角色卡替代桌宠。

[DSH Open](https://github.com/polang233/dsh-plugin-index/blob/main/.github/CONTRIBUTING.md) 对固定 Git 提交要求重新审查。此流程不会新建工单、回复原帖或向其他仓库推送。
