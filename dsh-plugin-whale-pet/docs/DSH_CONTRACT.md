# DSH 插件契约

## 0.3.0-rc.4 回归验证

2026-12-19 在 Windows 使用 [DSH 0.3.0-rc.4](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4) 桌面版附带的命令行运行独立 Web 配置。加载本地构建后，目录返回 16 个动作。Edge 首次打开仅请求待机、点击和拖拽图集。依次试播待审批、待回复和成功动作，收到各自首帧回报，试播结束后恢复待机。

- `tests/dsh-rc4.spec.ts` 使用模拟的宿主服务和真实插件入口，覆盖审批与跳转编号失效、后台作业、子代理、定时任务静默完成、动作目录和首帧确认。
- `tests/overlay.spec.tsx` 覆盖客户端插槽、宿主请求通道、长轮询超时、断线重连、卸载取消及独立窗口接管。
- `tests/player.spec.tsx` 覆盖按需加载、页面隐藏与恢复、失效图片回调和试播失败回退。

另在隔离环境通过右键菜单打开动作工坊，选择测试技能，导入 [CodingPet 的 xiaobao 图集](https://github.com/leesta24/coding-pet/tree/main/Sources/CodingPet/Resources/Pets/xiaobao)。确认待机行预览为 6 帧、每轮 0.75 秒，上传后生成候选动画并收到试播首帧确认。测试没有替换已绑定动画。

事件测试使用构造的消息，不调用线上模型或执行真实审批。此轮未在 macOS 真机运行。

## 0.2 信箱、跳转与原生窗口

本次在 DSH 0.3.0-rc.1 的隔离 Web profile 验证了插件加载、右键操作和会话导航。下面的早期勘测记录保留了旧版本的兼容背景。

| 来源 | 在插件中的使用 |
|---|---|
| [DSH Host 插件文档](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/preset/agent-preset/skills/dsh-doc/references/host-plugin.md) 与 [官方客户端示例](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/preset/agent-preset/skills/dsh-doc/templates/decoration/client.js) | 延续 Host effect、Owner Fetch 路由和客户端 slot 注册。 |
| [Workspace 服务](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-workspace/README.zh.md) 与 [Subagent 客户端源码](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/client/ui-subagent/src/client/index.ts) | 注入 uiWorkspace，在 DSH 客户端用 openSession 选择已知会话。没有注册或改写系统协议。 |
| [CodingPet](https://github.com/leesta24/coding-pet)、[nudoo/codex-pets](https://github.com/nudoo/codex-pets)、[DSH 大肥鱼](https://github.com/PC2005-cloud/dsh-pet) | 参考多会话返回、边缘收纳、分级休息交互，沿用本项目原有宿主通信和绘制方式。 |

同一请求由会话、类型和调用标识去重。独立窗口只接收随机请求编号、会话代号、类型、时间和显示状态。原始会话 ID 只在 Host 内短暂保留，用于 Owner 客户端按请求编号即时解析。处理后旧编号失效，最近结果仅保留五项。桌宠不接收审批内容，不代替用户作决定。

Windows 从随包程序复制到版本缓存后运行，以免占用本地构建目标。原生侧通过管道发送导航请求，Host 生成一次性令牌，连接中的 DSH 客户端在 15 秒内认领并定位。网页内点击可直接解析。窗口能否抢到前台由系统决定，纯 CLI 没有可切换的 UI。

**macOS 仅代码审计。** 检查了 AppKit 菜单到 WKWebView 的映射、拖放完成消息、可用屏幕坐标、令牌路径、SSE 帧、透明命中区和全屏避让。未编译或启动 macOS 窗口。真机仍需检查不同缩放的副屏拖放、Spaces、菜单弹出时的窗口焦点和 VoiceOver。没有以 Windows 结果替代这些验证。

**验证边界。** 两个隔离测试会话通过模拟审批事件填充，点击第二项再点击第一项时，DSH 分别请求了匹配的会话 ID。未调用线上模型或执行真实审批。Windows 使用隔离桌面运行 WindowsMenuSmoke，验证菜单轮次、大小、信箱第二项、贴边与休息。多屏热拔插和独占全屏切换仍需真实设备验证。

勘测版本为本地只读参考仓库 HEAD `841f76d3c51966375ebed9b25512ebce4ac02079`，包版本 `0.2.3-alpha.3`。稀疏检出缺少的文件使用该提交的完整源代码包复核。以下路径均相对此提交。

|能力|源码与符号|插件接法|
|---|---|---|
|双端加载|packages/preset/agent-preset/skills/dsh-doc/templates/decoration/{package.json,cordis.patch.yml,client.js}，window.__ModuleLoader__.load|包的 dsh.bundle.patch 插入 Host 行，exports["./client"] 指向以包名注册的工厂，通过 require("react") 使用宿主 React。|
|生命周期|packages/experimental/inspector/src/host/plugin.ts，apply；packages/experimental/deepseek-chat-import/src/index.ts，apply|ctx.on、ctx.effect 管理订阅、异步初始化和销毁。connection.fetch.register 注册精确路径、方法与请求处理函数。面向 Owner 的操作检查请求身份。|
|工具和回合|packages/core/tools/src/events.ts，tools/execute、tools/result；packages/core/agent-loop/src/agent.ts，session.append；packages/core/session/src/index.ts，session/event|execute 包住 next()，result 读 isError；turn/start、turn/end 读取 session.id 与结束原因。原始 arguments 和结果只在 Host 内分类。|
|扩展发现|packages/boot/plugin-manager/src/index.ts，listBundles、listPlugins；packages/core/tools/src/index.ts，ToolsService.getAll、get；packages/mcp/mcp-manager/src/index.ts，list；packages/mcp/mcp-client/src/tools.ts，模型名 mcp__…；packages/interaction/commands/src/index.ts，list(agent)|过滤 official 和本包。工具定义没有通用 owner 字段，不能从 toolName 推断任意插件。对可见注册表名称建立索引，MCP 用服务器命名空间匹配，第三方由明确的绑定声明和用户确认的候选工具名关联；歧义保留未绑定。|
|Skill|packages/skill/skill/src/index.ts，register、list({cwd})；packages/skill/skill-filesystem/src/index.ts，Filesystem provider；packages/skill/tool-skill/src/index.ts，skill 工具 name 参数|运行时注册随包 SKILL.md 的正文。文件系统 provider 发现项目 .dsh/skills、.agents/skills 和用户目录，扫描返回胜出的 Skill。|
|悬浮层与设置|packages/client/ui-open-in-app/src/client/index.ts，apply；packages/client/ui-settings-models/src/client/index.ts，apply|ctx.slots.inject 后 register 到 shell.overlay 与 settings.section；设置条目使用 id、order、label，组件由 React 渲染。|
|包资源|packages/client/modules/src/assets.ts，packageAssetReference、PACKAGE_ASSET_EXPORT_TARGET；packages/client/modules/src/index.ts，PACKAGE_ASSET_PATH|导出 ./assets/* 到 ./lib/assets/*，files 包含 lib/assets；URL 为 plugins/<包名>/assets/<编码后的路径>。构建输出内容版本名。用户目录热更新图片经受保护的插件接口提供。|
|桌面|apps/desktop/src/{main,preload-app,preload-windows,ipc}.ts；website/docs.ts；docs/user/guide/desktop-uninstall-cleanup.zh.md|上述宿主没有给外部 Client 插件注册任意透明置顶窗的契约。macOS 使用独立 AppKit 面板与系统 WebKit 播放器，通过 127.0.0.1 事件流和启动令牌连接宿主。|
|命名|BRAND_GUIDELINES.zh.md、README.zh.md|社区第三方项目，名称使用 DSH。项目自有代码、角色设定图和自有动画素材按 MIT 许可证发布。|


## 真机版本差异与数据范围

- 本机 DSH CLI 为 `0.2.2-rc.1`。从随应用的 `dsh-tools/lib/index.js` 核对了 `schemas(scope)`。适配器优先使用勘测提交的 `getAll(scope)`，在这个旧版本使用 `schemas(scope)`。文件入口解析优先来自 `packages/boot/app-boot/src/profile-context.ts` 的 `ProfileContext.dir`，再尝试 Loader 行的基地址。
- 可选服务通过 `vendor/cordis/src/reflect.ts` 的 `get(name)` 取用。隔离预设通过 `packages/preset/agent-preset-registry/src/index.ts` 的 `serviceFor(agent, name)` 取得实际 Skill 服务，Agent 创建时注册工坊。用户主动调用 Skill 的来源在 `packages/skill/tool-skill/src/index.ts` 创建的 `skill-invocation`，从 `user/message` 的 `event.data.source` 读取。
- `packages/client/connection/src/rpc.ts` 的 `ConnectionFetchRoute` 明确将精确 Fetch 路由限定给 Owner。桌面伙伴走单独的本机令牌校验。Web 热重载用等待版本变化的请求，后台没有动画帧轮询。
- DSH 工具参数中 `packages/fs/tool-fs/src/apply-patch.ts` 使用 `input`，`write.ts`、`edit.ts` 使用 `file_path`；`packages/shell/tool-bash/src/index.ts` 的前台结果包含 `exitCode`。Host 仅使用这些字段做分类。

## 生图来源与会话确认

工坊默认通过当前 DSH 对话生成图片。`build_skill_sprite_pack` 导入会话工作目录内的 PNG 或已有 base64。备用服务使用独立的 `request_skill_sprite_api` 工具，调用 `ctx.userQuestions.ask({ agent, signal, questions })`。请求采用 DSH 的单问题 `approval` 类型，指定本次接收方、模型、素材及费用。宿主只接受本次问题的明确肯定选项。跳过、取消、客户端缺少答题能力或确认期间配置改变时均不发单。设置页的手动入口独立展示同样的发送范围。

会话可为单次请求传入 `provider`，确认和执行都读取同一厂商配置。`user_prompt` 保留本次创作原文，`generation_prompt` 用于记录会话工具实际收到的提示词；API 路径由适配器记录实际发送的文本。导入与生成返回候选编号。设置页通过 `versions` 读取比较对象，使用 `apply`、`discard` 或 `restore` 提交选择；替换和恢复核对用户预览时的当前版本。使用当前版和上一版的清单恢复播放规格及提示词。

## 生图配置的保护边界

|业务入口|宿主源码依据|插件行为与差异|
|---|---|---|
|设置读写与模型查询|`packages/client/connection/src/rpc-host.ts` 的精确路由分发|客户端使用宿主 transport；宿主在分发到插件前检查 Owner。本机安装包的分发代码也有这项检查。含配置预览的 GET 响应设置 `Cache-Control: no-store`。|
|持久保存与移除|`packages/credentials/credentials-local/src/index.ts` 的 `modifyRecord`|四家服务的配置保存在插件自有 grant 记录。保存、移除均在宿主的记录更新回调内合并，沿用文件锁、原子替换和 POSIX 权限保护。移除仅删除选中服务商的保存项，启动环境独立生效。默认本地提供方依靠操作系统权限，同一用户身份的程序可读取文件。|
|凭据刷新和显示|同一文件的 `readRecord`、`maskCredential`|在查询、确认前后读取宿主当前记录。宿主完成外部变更重载后，下一次业务操作会使用新配置。设置页按用户选定格式显示首尾各四个字符，同时至少隐藏八个 Unicode 码点。短密钥全部遮盖，环境变量仅显示来源。|
|可用模型|`packages/client/ui-settings-models/src/client/ModelListEditor.tsx` 与 `packages/llm/llm-pi-ai/src/discovery.ts`|沿用草稿查询、候选去重、主动选择及保存的交互。宿主聊天模型可以由内置目录回答，插件查询生图服务商目录；列表本身无法证明某个模型支持参考图。插件限制响应大小、超时和重定向。|
|付费生成与取消|`packages/interaction/user-questions/src/index.ts` 的 approval intent 校验|会话工具逐次请求确认，设置页由 Owner 手动确认。确认期间服务、模型或密钥变化会取消提交。运行时生成只发送一次生成请求；已生成图片的下载允许有限重试。维护者独立使用的 CLI 像素母版质检有自己的重试策略。|
|技能与提醒|`packages/skill/tool-skill/src/index.ts` 和 `packages/interaction/user-approval/src/types.ts`|技能列表携带会话工作目录和 Agent scope；审批按会话与请求 ID 配对。桌面伙伴提醒是整个 Host 的状态摘要，同宿主的独立桌面伙伴可看到活动类别。|
|原生伙伴|`apps/desktop/src`，以及插件的 `src/host/companion.ts`|独立进程使用回环监听、随机令牌、资源白名单和仅属主可读的启动文件。这个通道由插件维护，不承接生图配置或密钥。Windows 文件访问由本地账户和 ACL 决定。|

## 工作提醒气泡

审批使用会话事件 `approval/asked` 与 `approval/decided` 配对，选择或补充输入使用 `ask_user_question` 的工具执行和结果事件。工具错误显示「工具执行出错」。回合结束的 `completed`、`blocked` 和 `error` 分别提示工作完成、受阻和本轮执行遇到问题。普通工具成功、动作预览和互动保持安静。Host 统一决定当前气泡，优先级为待办、最新结果、工具进度。

- 待审批和待回复立即显示，按到达顺序逐条提示。工坊的付费生图确认也会显示审批提醒。限时提问如果仍可回答，就跨回合保留，收到回复后收起。其他待办在处理完或回合结束后收起。
- 完成提示保留 5 秒，工具错误保留 8 秒，回合失败或受阻保留 12 秒。时限从事件发生时算起，等待审批期间也会过期。点 × 可提前关闭；同一会话开始新工作或取消回合也会清除旧结果。
- 搜索网页、写文件和运行命令持续 1 秒后才有进度提示，此后最多显示 4 秒。调用提前结束就立即收起。并行时优先显示较早开始的调用，剩余可显示时间不足 1 秒的进度不再弹出。

网页与本机桌面伙伴共享关闭状态。

DSH 的 `assistant/message` 包含模型输出。同一回合也可能包含中间回复和工具调用。当前桌面伙伴订阅整个 Host 的状态，向客户端发送提醒标识与类别，完整结果在原会话中查看。如果要展示回复摘录，应先将桌面伙伴绑定到接收者选定的会话，再读取已完成回合的最终文本。

## 本次验收

| 门禁 | 实际检查 | 结果 |
|---|---|---|
| Gate 0 | 固定提交源码与本机已安装 CLI 对照；隔离 profile 执行 `dsh plugin --profile web add "link:$PWD"`、`dsh web --dump-config` | 成功解析插件行，Web 真机版本为 0.2.2-rc.1。 |
| Gate 1 | `pnpm forge slice`、`pnpm forge placeholder`、`pnpm test`；原图 SHA-256 与用户附件逐字节核对 | 三个朝向有效。程序化与 Codex 两套动作各 13 张、54 帧，均通过同一组尺寸、调色板、占比、色阶和重心检查。 |
| Gate 2 | `pnpm test` 中的时间、路由、白名单、损坏更新与本机令牌用例 | 通过。匿名会话区分并发调用，失败包保留上次有效内容，缺失令牌收到 HTTP 403。 |
| Gate 3 | `pnpm run typecheck`、`pnpm run lint`、`pnpm build`；真实 Web 设置页与 Electron 38 桌面伙伴 | 通过。双端 tsdown 包可加载，画布有非透明像素；Electron 窗口置顶，并接收“写代码”预览。独立离线图鉴显示 13 个可选动作。 |
| Gate 4 | 在独立 DSH Web profile 安装临时 code-review，调用真实 scan 和 build Host 工具；随后用工具执行管线调用 review_diff | 识别 review_diff、audit_pr。分镜编译后自动预览，回到待机后实际调用再次命中专属动作，结束后回退。新建 Agent 对应的 Skill registry 能读出工坊正文。 |
| Gate 5 | 全量 Vitest、类型检查、Oxlint、双端构建、`npm pack --dry-run` 与仓库文本检查 | 4 个测试文件、17 个用例全部通过。打包清单含宿主、浏览器端、13 张带内容版本的静态精灵图、桌面伙伴和工坊 Skill。 |

正式素材由 Codex 内置生图完成。兼容 API 代码使用模拟服务核对两张输入 PNG、请求参数和解码；本次没有发送付费 Images Edit 请求。网页与独立桌面伙伴在 macOS 实测。上表的外部 DSH 实测使用隔离 profile，没有修改用户日常使用的插件配置。

## 会话完成与试播

- 按会话处理首条 user/message 的 source.kind。schedule 的工作动作照常显示，隐藏进度和成功气泡。header.origin 为 subagent 或 delegationDepth 大于零时不记录单独的成功。审批、提问和最终失败不走延迟确认。
- 收到 completed 后等 1500 毫秒，再用 workspace/session-activity 查询 job 和 subagent。存在活动时放弃本次成功，等待新的回合结束。老版本宿主没有该接口或查询报错时只依据本地事件。只在宿主内使用会话原始标识。
- preview 与 trial-draft 每次分配独立标识。网页画布绘制或桌面窗口提交首帧后返回结果，3 秒内未收到确认则提示重试。回执仅确认首帧，不保证整段播完。候选动画仅在试播期加入内存图集，保留上传的逐帧时长。
