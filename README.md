# 鲸鱼娘桌面伙伴

**想让鲸鱼娘跟着任务工作？** 安装 [动态桌宠插件](dsh-plugin-whale-pet/README.md)，选择含有 `dsh-plugin-whale-pet/package.json` 的子目录。仓库根目录只提供静态角色卡。两个插件可以单独使用。

![鲸鱼娘作画](dsh-plugin-whale-pet/docs/skill-paint.gif)

在克隆后的仓库根目录运行以下命令。建议使用 Node.js 24 和 pnpm。

```sh
cd dsh-plugin-whale-pet
pnpm install --frozen-lockfile
pnpm build
```

在 DSH 桌面端的「插件 → 添加插件 → 本地目录」选择刚构建的子目录。右键鲸鱼娘打开鲸鱼信箱。没有看到角色时，在「设置 → 鲸鱼娘桌面伙伴 → 桌面伙伴外观」点击「显示并移回主屏」。内置动作无需生图账户。

## 只查看角色设定

DeepSeek Harness（DSH）的桌面伙伴角色卡插件。当前版本提供一张角色卡。在 DSH 的「插件 → 已安装插件」中打开「鲸鱼娘桌面伙伴角色卡」，即可查看角色三视图和服饰细节。

![桌面伙伴角色设定图](docs/whale-maid.png)

## 本地安装

需要已安装的 DeepSeek Harness。插件本身使用原生 JavaScript，无需构建或安装依赖。

```sh
git clone https://github.com/GorwayWong/dsh-plugin-whale-maid.git
cd dsh-plugin-whale-maid
```

在 DSH 插件页选择「添加插件」的本地目录安装方式，选中含有 `package.json` 的仓库根目录。使用 Web CLI 时，也可以在仓库根目录运行以下命令。第一行把当前目录链接到 Web profile（这套 DSH 配置使用的插件集合），第二行启动 Web 界面。

```sh
dsh plugin --profile web add "link:$PWD"
dsh web
```

## 从哪里继续开发

| 文件 | 作用 |
| --- | --- |
| `package.json` | 声明 DSH bundle，导出宿主入口、语言文件和图标。 |
| `cordis.patch.yml` | 将 `whale-maid` 注册到当前 profile，指向本包。 |
| `index.js` | DSH 加载插件时调用 `apply`。当前角色卡由包元数据提供，后续宿主行为从此处接入。 |
| `locale/zh.json`、`locale/en.json` | 提供插件管理器展示的名称、说明和详情文档路径。 |
| `docs/` | 两种语言的详情文档共用一张角色设定原图。 |

修改后，可运行 `npm pack --dry-run` 检查会随包分发的文件，再运行 `dsh web --dump-config` 确认配置中包含 `id: whale-maid`。本地安装流程已在 DSH `0.2.2-rc.1` 的独立 Web profile 验证。

## 开发参考

- 宿主入口、插件补丁和展示资源遵循[官方 Host 插件开发说明](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/preset/agent-preset/skills/dsh-doc/references/host-plugin.md)。
- 如需让角色进入对话界面，可从官方示例的 `./client` 入口和 `conversation.composer.dock` 插槽开始。[官方装饰插件示例](https://github.com/deepseek-ai/deepseek-harness/tree/841f76d3c51966375ebed9b25512ebce4ac02079/packages/preset/agent-preset/skills/dsh-doc/templates/decoration)
- 更多第三方插件可在 [dsh-plugin 主题页](https://github.com/topics/dsh-plugin)浏览。[DSH Desktop](https://github.com/anywhere-labs/dsh-desktop/tree/HEAD/dsh-plugin-desktop) 展示了同一个包分别导出宿主与客户端入口的做法。
