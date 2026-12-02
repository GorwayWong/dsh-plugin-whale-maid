# DSH 鲸鱼娘桌宠

鲸鱼娘会跟随 DSH 会话翻书、写代码、查网页和打包 Git 邮件。插件自带 Codex 根据角色三视图绘制的像素母版，以及 12 组正式动作。点击反馈和移动桌宠各有一张动作条，合计 13 张、54 帧。使用现有素材无需生图账户。

内置动作默认播放透明原画。播放器按原图分辨率取帧，显示时沿用现有桌宠大小，默认画布占 192 × 192 个屏幕逻辑像素。64 × 64 像素动作包也可以继续播放。「搜索网页」以原画 6 FPS 播放握镜动作与逐点气泡，「休息」保留 2 FPS 的四个睡姿，只调整尾鳍末端。原画位于 `assets/original/`，与对应像素包的版本配对。

![离线动作图鉴](docs/gallery.png)

## 安装与预览

在本仓库根目录使用 Node.js 22.18+ 或 Node.js 24、pnpm。完成构建后，可以直接在浏览器打开 `lib/preview.html`。点击动作卡片切换场景，选择 2×、3× 或 4× 查看逻辑像素。

```sh
pnpm install --frozen-lockfile
pnpm build
dsh plugin --profile web add "link:$PWD"
dsh web
```

在桌面应用的插件页选择本地目录，指向这个独立仓库，即可加载同一套悬浮桌宠。网页中从账号菜单进入「设置 → 鲸鱼娘桌宠」。点击人物会微笑后回到待机，拖动期间手套保持可见，松手即放下。会话正在工作时，互动结束后继续显示工作动作。气泡只在需要审批、选择或回复，以及本轮完成或出错时出现。审批和选择保留到处理结束，完成或出错提醒可点 × 关闭。多条提醒优先显示待处理事项，结果按到达顺序逐条查看。完整回复在会话内查看。右键可以切换工作气泡和音效。坐标与显示偏好保存在该浏览器中。设置页提供母版预览、动作图鉴和扩展工坊。

## 两种生图方式

**Codex 生图。** 已交付的正式素材使用这个流程。项目级社区 Skill `generating-dot-assets` 提供透明精灵图的构图、孤立轮廓和检查指引。打开本项目后可在下一轮对话调用它。指定内置 `image_gen`，先只附 `assets/anchors/ref_front.png` 生成母版。之后每个动作分别附上 `ref_front.png` 或 `ref_side.png` 和冻结的 `whale_pixel_master.png`，要求生成单行动作条，每格完整显示一个人物。导入 Codex 生成的动作条时执行：

```sh
pnpm forge import-strip search_files /absolute/path/to/search-files.png
pnpm build
```

**OpenAI 兼容 Images Edit。** 适合在终端批量重做动作。以下命令使用 zsh，输入的密钥不回显。正式生图可能计费。已有三视图时可直接从 `forge-master` 开始。

```sh
read -rs 'OPENAI_API_KEY?Images API Key: '
export OPENAI_API_KEY
export OPENAI_BASE_URL='https://api.openai.com/v1'
export OPENAI_IMAGE_MODEL='gpt-image-1.5'
pnpm forge forge-master
# 查看 assets/anchors/whale_pixel_master.png，确认造型后执行
pnpm forge forge-builtin && pnpm build
```

每次动作编辑上传两张 PNG，以母版固定蓝发和深裙色阶。工坊抠除色键背景与小块噪点，使用二值 Alpha，等分切帧、对齐底部，以最近邻采样到 64×64，再无抖动量化至项目 24 色。每帧主体占比须为 22%–78%，蓝色阶直方图相似度至少 0.85，相邻帧重心偏移最多 7 个像素。第一次失败后最多再试 3 次，诊断保存在 `.forge-diagnostics/`。设置页可配置当前 Host 的服务地址、模型与密钥，并重新生成像素母版。更换母版后应重新编译整套正式动作。

## 离线工坊

```sh
pnpm forge slice
pnpm forge placeholder
pnpm test
```

`slice` 自动检测原图中三视图与下方细节的分隔，按连通主体分别抠白底。`placeholder` 使用 TypeScript 画出全部动作和独立占位母版，默认写入 `assets/placeholder/`。若要用占位素材做发布模拟，可在临时检出中执行 `pnpm forge placeholder assets/builtin` 后构建。真实 Codex 动作位于 `assets/builtin/`。

## 为第三方插件制作动作

在 DSH 对话中输入「用 whale-pet-plugin-forge 给 code-review 做一套审阅动作」。Skill 会扫描本会话的插件、Skill 和 MCP，展示视角、道具、四帧节奏、气泡及触发工具。可以回复「最后一帧红笔轻点下巴，先用占位图验证」。确认后，Host 构建并监听 `~/.dsh/whale-pet/custom-packs/code-review/`，预览三秒。随后调用匹配的 `review_diff` 或 `audit_pr` 时会播放专属动效。

Agent 运行时工具为 `scan_installed_extensions` 和 `build_plugin_sprite_pack`。工具参数以及分镜规范在 [工坊 Skill](skills/whale-pet-plugin-forge/SKILL.md) 和 [ActionSpec Schema](skills/whale-pet-plugin-forge/ActionSpec.schema.json)。也可通过命令行调用：

```sh
# 通过已运行的本机 Web Host 枚举扩展。端口取自 dsh web 的启动输出。
# 若启用身份验证，先在本机终端读入该 Host 的启动 token。
read -rs 'DSH_WEB_TOKEN?DSH Web token: '
export DSH_WEB_TOKEN
pnpm forge scan_installed_extensions http://127.0.0.1:3000
pnpm forge build_plugin_sprite_pack ./spec.json ./binding.json --placeholder
```

注册表可能只给出名称。工坊把已安装包入口可识别的工具声明与当前可见注册表求交集，结合已有绑定和 MCP 的服务器命名空间进行匹配。动态声明、歧义和当前预设不可见的名称需要在设置页或分镜中确认。开启自定义的 `DSH_HOME` 时，Host、工坊和伴侣应使用相同环境。

## 系统级伴侣

在设置中点击「启用本机伴侣事件流」。用于 CLI 时，在相应 profile 中安装本包，并给 `whale-pet` 行添加 `config: { companion: true }`。保持 DSH 运行，在本仓库启动 Electron 伴侣：

```sh
pnpm dlx electron@38 ./companion/main.mjs
# 若 PATH 中已有 electron，也可使用
node ./companion/start.mjs
```

使用独立透明置顶窗口，复用网页端 Canvas。事件流监听随机本机端口，绑定 `127.0.0.1`，启动令牌写入仅当前用户可读的文件，主进程通过 Bearer 请求连接。多个 Host 同时运行时可添加 `--host-pid=<PID>`。插件只在 Host 内判断工具类别、Git 子命令和文件后缀；会话 ID 使用进程密钥匿名化。窗口接收的是播放状态与公开的精灵图资源。

## 源码与检查

| 目录 | 内容 |
|---|---|
| `assets/anchors`、`assets/builtin`、`assets/placeholder` | 原图、三视图、像素母版和两套动效。角色设定、分镜和调色板在 `assets/`。 |
| `src/forge` | 三视图裁切、Images Edit、程序化绘图、量化、QA 和命令行。 |
| `src/core` | 事件白名单、路由、优先级、会话状态、坏包隔离和目录监听。 |
| `src/host`、`src/client`、`companion` | 两端适配器、悬浮层、设置页与本机窗口。 |
| `skills/whale-pet-plugin-forge` | 安装到 DSH 后对 Agent 可见的工坊。 |
| `.agents/skills/generating-dot-assets` | 项目级 Codex 社区 Skill，固定提交与授权见下文。 |
| `tests`、`docs` | 门禁测试、源码契约与图鉴截图。 |

```sh
pnpm run typecheck
pnpm run lint
pnpm test
pnpm build
npm pack --dry-run
```

DSH API 会随预发布版本变更。当前勘测基线、使用的接口和版本差异见 [DSH 契约](docs/DSH_CONTRACT.md)。

**排障。** 若桌宠未出现，先打开离线预览检查打包，再确认插件装在正在使用的 profile，并用 `dsh web --dump-config` 查找 `whale-pet`。若某个动作包未更新，检查三个文件的完整性和绑定名；损坏的新版本会被隔离，现有 Host 保留最后一次有效版本。若正式生图失败，检查服务是否接受 multipart `image[]` 并返回 `b64_json`，以及错误帧的诊断图。CLI 启动伴侣前需在同一 Host 启用事件流。

本项目是独立社区插件。角色设定图由项目方提供，公开分发前需核实美术素材的使用权。项目级美术 Skill 取自 MIT 许可的 [ABA Games 社区仓库](https://github.com/abagames/agentic-gamedev-skills/tree/212c4533c528dec29b65ace90fa27ed5d184f086/.agents/skills/generating-dot-assets)。本工坊使用 TypeScript 替代该 Skill 中的外部图像后处理命令。
