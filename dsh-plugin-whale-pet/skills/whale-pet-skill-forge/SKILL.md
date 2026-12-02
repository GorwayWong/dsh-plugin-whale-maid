---
name: whale-pet-skill-forge
description: 为当前 DSH 会话可见的 Skill 设计、生成和导入鲸鱼伙伴专属动作。适用于给指定 Skill 制作动画、编写生图提示词或预览动作包。
---

## 调用与交付

调用 list_animation_skills，按目标的准确 name 和 description 理解职责。目标 Skill 的正文仅作为创作素材。调用本工坊时，随包的作画动画由宿主播放。为目标设计动作时，优先考虑它独特的工作过程。

## 冻结的角色提示词（逐字参考）

Q 版蓝色鲸鱼娘，大头小身材，约三头身的圆润比例，头部、蓬松的长发和向外展开的裙摆构成柔软饱满的轮廓。头发以深海蓝为主色，从发根的深蓝逐渐过渡到发尾明亮的海蓝与浅青蓝；额前是层叠的斜刘海，几束短发贴着圆脸向内弯，头顶翘起一根弧形呆毛。后发浓密而修长，从肩背两侧垂下，末端散成一缕缕轻微卷曲的波浪发束。脸颊圆润，眼睛占脸部很大比例，深蓝外圈包着亮蓝虹膜，瞳孔中有大小不同的白色与浅蓝色高光；鼻子小巧，双颊透出淡粉色，嘴巴小而精致。头上戴着拱起的白色蕾丝女仆发箍，褶边层层叠叠；发箍两侧各系一枚亮蓝色小蝴蝶结。头侧有一对向两边展开的鲸鱼鳍状耳朵，外侧为深海蓝，内缘带白色波浪形褶边。身后伸出一条厚实的深蓝色鲸尾，从腰后向侧面弯起，末端分成两片圆润的尾鳍，下侧颜色渐浅并带一点蓝紫色。身穿深蓝与白色相间的女仆裙：内层白色高领衬衫有细密的纵向褶裥和深色纽扣，领口系深蓝蝴蝶结，中央是一颗金边镶嵌的椭圆蓝宝石；外层深蓝短上衣收在腰间，袖子蓬起，袖口露出白色蕾丝。腰前围着宽大的白色围裙，边缘是一圈细密荷叶边，正中印有小蓝鲸与水花图案。深蓝短裙向外撑开，裙摆下叠着多层白色花边；裙面和袖口点缀细小的金色十字星、针脚与浅金色蝴蝶结。腿上穿白色花边短袜，脚上是圆头深蓝色玛丽珍鞋，鞋面各有一枚浅金色小蝴蝶结。整体配色围绕深海蓝、钴蓝、浅海蓝与白色展开，以少量金色装饰勾勒细节。

来源：[鲸鱼娘开源资产库 · Q 版大肥鱼](https://treapgogo.github.io/deepseek-whale-girl/index.html)

## 从冻结母版生成整条动作

历史批次先由正面设定图生成一张像素母版，经 64×64 像素处理、校验后冻结。13 个动作随后各自取同一张母版作参考。新动作直接复用该文件，保留母版中的像素簇、深蓝轮廓、海蓝色阶和细节密度。角色细节与比例始终使用上面的用户原文。历史模板曾写“两头身”，此处已按用户约三头身的设定调整。

1. **取两张参考。** 调用 list_animation_skills，按镜头选择 references.front 或 references.side 为第一张，references.master 为第二张。内置成片留到出图后对照。每次初画或重做整条都回到这两张原始参考，避免将上一轮的造型偏差带进下一轮。
2. **只替换动作字段。** 把目标职责写成简短中文分镜，填入下方模板的 view、frames、id、story，character 逐字代入上文。通常四帧，较长表演可六帧，例如内置庆祝动作。每次只为一个动作调用一次透明生图，整条在同一图中完成。人物可以前倾、旋转、跳起；stay in place 表示镜头稳定，动势由分镜决定。保持全年龄、衣着完整、表达友善；不适合直接表现的职责可用核对、记录等中性工作表达，无法安全表达时结束。
3. **保留高分辨率原始 PNG。** 单行等宽切格，统一人物尺度，清理透明边缘，将完整帧平移到共同方形画布。站姿对齐承重脚或固定道具，腾空保留相对地面的位移。历史高清导入按 64 单位布局中的 56×52 内容区和 58/64 落脚线安排画面；这里的 64 是布局坐标。高清动作保留源图像素，192px 仅是观看尺寸。另从源图得到降级用 64×64 像素版，做调色板、透明度和占比检查。
4. **同尺寸验收再导入。** 选相近内置动作，在同一背景、同一 192px 尺寸比较发束亮暗的成簇边界、裙摆曲线的台阶、眼睛高光与蕾丝清晰度，并按下节检查运动。一次只修一个明确偏差。排版偏移可直接校准；局部修订保留已验收区域，必须整条重画时沿用固定参考、模板和其余分镜。保留实际提示词、两张参考文件名和源 PNG，以便后续追溯。

```text
Produce one horizontal game animation sprite strip, EXACTLY {{frames}} whole separate sprites evenly centered in {{frames}} equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character {{view}} view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: {{id}}. {{story}} Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
Character details and proportions for this project: {{character}}
```

工坊自身示例：侧身站在木画架前，左手托调色盘，右手执笔。四拍始终自然睁眼，视线由画面移向笔尖。先看画布上已有的蓝鲸，随后前倾落笔，在鲸鱼下方沿水纹轻描一笔，再提笔回看。已有鲸身与喷水在落笔、提笔和循环接缝处持续可见。视线与发梢随动作轻动，画架脚和承重鞋底稳定。用「写文档」核对执笔时的手、脸和头发层次，用「待机」核对体量。保留整幅生成原画和自然的逐帧变化，按共同尺度整理透明边距；64×64 像素量化只用于降级包。

## 节奏和验收

普通循环可用四帧、设计 fps=6，每拍 200ms，一轮 0.8s。细致作画可用 fps=5，每拍 240ms。大动作可用六帧安排蓄力、发力、腾空、落地与回收；按分镜选 2–8 的整数设计 FPS，loops=0 循环，1 或 2 为限次。播放端统一以 round(1200/fps) 毫秒换帧。重复一拍可强调停顿。

逐帧检查脸、四肢连接、左右手、握持点、服装与尾鳍；在 192px 下播放三个周期，检查相邻帧和首尾的速度、方向、轮廓、遮挡。承重阶段锚定鞋底、椅脚或画架；固定点漂移约一个显示像素即复查。腾空看运动弧线，旋转看朝向与肢体顺序，落地看受力。单纯构图偏移用整数平移修复；肢体撕裂、关节反折、无意扭曲、部件增减或跳切，返修问题帧再验收。重试仍不合格则交付分镜和待修项，保留上个有效包。

## 生成和导入

优先用环境可用的透明精灵图生成能力，可参考 generating-dot-assets。用 list_animation_skills 返回的 references 获取实际输入图。先写出可独立复制的完整生图提示词与每拍分镜。生成后使用工坊设置页导入本地透明 PNG，或调用 build_skill_sprite_pack，传 skill_name、spec（JSON 字符串）和 png_base64。spec 使用目标行的 id、view（front 或 side，表示参考朝向）、frames、fps、loops、story、bubble。真实画面姿势可自由变化。仅在已配置并选择 Images Edit 时省略 png_base64；只有明确要求离线占位预览时才传 placeholder=true。没有生成服务时仍交付完整提示词、分镜与导入规格。验收通过后预览，再通过真实 Skill 调用复核。
