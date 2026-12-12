# 13 个内置动作的作画记录

本记录从 2026-12-02 的实际 image_gen 调用提取。原会话 01a23302-3dfa-7a43-afb5-82f1b7566e8e。第 270 行生成母版，第 306 行处理为冻结像素母版，第 311 行装载分镜，第 319 行逐动作生图，第 494 行另做翻书重试，第 533 行将重试图导入像素包。动作字段来自初版提交 6f3a43a 的 assets/actions.json。下表的 13 个生成文件均按当前 original/manifest.json 的 sourceSha256 匹配。

## 母版提示词原文

输入为 ref_front.png，启用透明背景。

用附件正面设定图做一张单独的鲸鱼女仆桌面伙伴像素母版。One centered whole-body standing chibi JRPG inventory sprite, authentic hand-placed chunky 16-bit pixel clusters on a logical 64x64 grid, cape-like ocean-blue curls with bright ice-blue tips, white maid headband, left-curved ahoge, horizontal whale-fin ears with sky blue bows, starry blue eyes rosy cheeks, navy gold-trim dress, cream apron with tiny blue whale, Mary Janes, distinct forked whale tail curling to the RIGHT. Two heads tall. Navy outlines, stable compact symmetric silhouette, flat palette, no blur, no shadow, no text, no extra object, transparent negative space. Match source exactly. Leave padding all sides.

## 动作条共用提示词原文

第一张输入为对应朝向的 ref_front.png 或 ref_side.png，第二张为处理后的 whale_pixel_master.png。每个动作单独调用，transparent_background=true。

Produce one horizontal game animation sprite strip, EXACTLY ${a.frames} whole separate sprites evenly centered in ${a.frames} equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character ${a.view} view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: ${a.id}. ${a.story} Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.

## 每次调用替入的原始字段

| id | view | frames | story | 原画对应生成文件 |
|---|---|---:|---|---|
| idle | front | 4 | 微呼吸、头顶弯曲呆毛轻颤、双侧鲸鳍微扇、背后大鲸尾左右慢摆、第 3 帧自然眨眼。 | `exec-d1d6051b-7ae9-415a-979e-5f99b4d4e9a0.png` |
| sleep | side | 4 | 蜷身趴在浅蓝鲸鱼抱枕上闭眼轻鼾，鲸尾轻轻搭在身侧，头顶循环飘起像素 `Zzz`。 | `exec-2330e6a9-7dee-488e-95be-9ac9be85a7c5.png` |
| thinking | front | 4 | 歪头右手托腮、大眼向上看，呆毛轻微打转，头顶浮现半透明像素气泡与小蓝鲸/省略号。 | `exec-eb2995d4-9963-4146-98e0-15fa6b43e236.png` |
| search_files | front | 4 | 双手捧着厚实的深蓝书本/档案夹快速翻页，飞起 1–2 片迷你白纸页，呆毛兴奋上翘。 | `exec-bc81402f-0bf6-4953-9a75-06fd98f640ba.png` |
| search_web | side | 4 | 身体前倾凑近迷你像素台式机显示器（蓝光屏），右手举起金框放大镜在屏幕前左右扫描，鲸尾专注轻晃。 | `exec-247e9c75-14db-41bc-af65-bbd0bf58dd2c.png` |
| write_code | side | 4 | 在原造型上临时戴一副迷你金框圆眼镜，端坐像素电脑桌前双手飞速敲机械键盘，屏幕映出滚动绿色/天蓝代码微光，双侧鲸鳍随节奏轻颤。 | `exec-035901af-17f6-4a82-bcec-8e58dc6be912.png` |
| write_docs | side | 4 | 伏案于摊开的像素笔记本前，右手持天蓝羽毛笔沙沙书写，笔尖泛起细碎金星微光。 | `exec-d4d82098-f353-444f-b07e-db16b5dbbeb5.png` |
| run_command | front | 4 | 面对悬浮的像素黑色终端窗与跳动绿色进度条，双手紧张抱住翘到身前的大鲸尾眨眼张望。 | `exec-9ea894ba-7040-4811-87d9-3b15e34387b1.png` |
| git_ops | side | 4 | 抱起绑着天蓝丝带的像素纸箱递给旁边游过的迷你蓝鲸邮差。 | `exec-4d34794e-b8eb-40f1-a15f-3fcc56aa0cc8.png` |
| success | front | 6 | 高举双手开心蹦跳、眼冒像素金星、双侧鲸鳍欢快拍动、空中飘落天蓝与金色小彩带。 | `exec-f63c7efe-548f-42f0-ab84-a7e457a2f6b0.png` |
| error | front | 4 | 惊慌双手抱头微向后仰、呆毛炸成闪电状、头顶亮起红叹号 `#E85D75`、身旁迷你显示器冒出像素小烟圈。 | `exec-6ab781fa-5d0d-496e-91b0-354c902b4b06.png` |
| interact_pet | front | 4 | 点击摸头时眯成弯弯笑眼、腮红加深、头顶冒粉色像素小爱心；鼠标拖拽时被拎住头顶弯曲呆毛或后领悬空、双脚玛丽珍鞋轻轻晃动、鲸尾一甩一甩。 | `exec-4c93300b-9a01-40ed-acb8-a3164c53c0b1.png` |
| interact_drag | front | 4 | 点击摸头时眯成弯弯笑眼、腮红加深、头顶冒粉色像素小爱心；鼠标拖拽时被拎住头顶弯曲呆毛或后领悬空、双脚玛丽珍鞋轻轻晃动、鲸尾一甩一甩。 | `exec-33d7d78c-cc1c-45e4-aab9-04a24f5d64a6.png` |

## 0.2.1 提醒动作补充

沿用上方的共用提示词，使用正面设定、冻结像素母版和高清 idle 条带作为第三张风格参考。两次分别生成四格透明 PNG。人物鞋底固定，头身比例和发色对齐 idle，画面不含文字、标点、气泡或界面。提示文案由各端的信箱气泡负责。

| 动作 | 分镜 | 原始条带 | 播放规格 |
|---|---|---|---|
| 等待审批 | 双手握住金边文件板，腰前捧好、举至胸前、闭眼鞠躬递出、抬头等待。纸面空白，不盖章。 | assets/original/wait_approval.png | 648 px × 4，300 ms/帧 |
| 等待回复 | 双手捧着蓝边红蜡封的信封，低头看信、抬眼、闭眼歪头、睁眼捧信等待。 | assets/original/wait_reply.png | 684 px × 4，300 ms/帧 |

构建时由 scripts/mail-actions.ts 按原生分辨率切格、补透明留白并以鞋底中点对齐。在 192 px 画布下核对落脚线和气泡遮挡，勿将 64 px 预览图作为默认动作。

## 查文件的第二次生成

同样使用正面参考和冻结母版。当前默认高清原画的源哈希指向第一版；像素包另有导入第二版的实际记录。

Create exactly ONE horizontal 4-frame animated sprite strip of this full-body whale maid reading and flipping a DARK BLUE book. Four compact separate figures evenly centered in four equal cells, ONE row only. She is 2 heads tall, wide full voluminous navy-to-blue long hair, whale-fin ears, white lace headband, looped ahoge, navy gold maid dress and whale on white apron, forked blue tail up right, small shoes. Source 2 is the exact pixel master style. Bold compact real pixel art. Frame sequence: holding closed book against chest; opens it; turns a page; tiny page lifts just in front of shoulder. Keep all tiny papers and action marks WITHIN body height, feet to ahoge; no particle above head; full body fills 85% cell height and 77% width. No text or shadows, COMPLETELY transparent surroundings.

## 当前成片与原始调用的区别

后续高清导入从原始 RGBA 图裁切透明边距、清理半透明底色，按共同画布和落脚线装配。播放器还有搜索气泡、睡眠尾鳍和互动选帧等专门处理。部分工作动作后来校准过落脚点。原始提示词能复原创作输入，最终播放效果还包含这些步骤。

## 13 条完整调用提示词

以下按历史调用模板和初版动作字段展开，保留英文、中文和标点。每条分别使用所列朝向图及同一张冻结母版，透明背景开启。

### idle · 陪你一会儿

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: idle. 微呼吸、头顶弯曲呆毛轻颤、双侧鲸鳍微扇、背后大鲸尾左右慢摆、第 3 帧自然眨眼。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### sleep · Zzz

参考图顺序为 `ref_side.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character side view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: sleep. 蜷身趴在浅蓝鲸鱼抱枕上闭眼轻鼾，鲸尾轻轻搭在身侧，头顶循环飘起像素 `Zzz`。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### thinking · 想一想…

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: thinking. 歪头右手托腮、大眼向上看，呆毛轻微打转，头顶浮现半透明像素气泡与小蓝鲸/省略号。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### search_files · 翻找中

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: search_files. 双手捧着厚实的深蓝书本/档案夹快速翻页，飞起 1–2 片迷你白纸页，呆毛兴奋上翘。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### search_web · 看看网页

参考图顺序为 `ref_side.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character side view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: search_web. 身体前倾凑近迷你像素台式机显示器（蓝光屏），右手举起金框放大镜在屏幕前左右扫描，鲸尾专注轻晃。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### write_code · 敲敲键盘

参考图顺序为 `ref_side.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character side view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: write_code. 在原造型上临时戴一副迷你金框圆眼镜，端坐像素电脑桌前双手飞速敲机械键盘，屏幕映出滚动绿色/天蓝代码微光，双侧鲸鳍随节奏轻颤。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### write_docs · 记下来了

参考图顺序为 `ref_side.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character side view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: write_docs. 伏案于摊开的像素笔记本前，右手持天蓝羽毛笔沙沙书写，笔尖泛起细碎金星微光。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### run_command · 运行中

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: run_command. 面对悬浮的像素黑色终端窗与跳动绿色进度条，双手紧张抱住翘到身前的大鲸尾眨眼张望。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### git_ops · 打包出发

参考图顺序为 `ref_side.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character side view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: git_ops. 抱起绑着天蓝丝带的像素纸箱递给旁边游过的迷你蓝鲸邮差。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### success · 完成啦！

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 6 whole separate sprites evenly centered in 6 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: success. 高举双手开心蹦跳、眼冒像素金星、双侧鲸鳍欢快拍动、空中飘落天蓝与金色小彩带。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### error · 遇到问题

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: error. 惊慌双手抱头微向后仰、呆毛炸成闪电状、头顶亮起红叹号 `#E85D75`、身旁迷你显示器冒出像素小烟圈。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### interact_pet · ♡

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: interact_pet. 点击摸头时眯成弯弯笑眼、腮红加深、头顶冒粉色像素小爱心；鼠标拖拽时被拎住头顶弯曲呆毛或后领悬空、双脚玛丽珍鞋轻轻晃动、鲸尾一甩一甩。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```

### interact_drag · 轻一点

参考图顺序为 `ref_front.png`、`whale_pixel_master.png`。

```text
Produce one horizontal game animation sprite strip, EXACTLY 4 whole separate sprites evenly centered in 4 equal-width cells arranged side-by-side in ONE ROW. Transparent background. No grid, labels, shadows or outlines of cells. Wide panoramic format. All cells equal scale; whole body with padding. Source 1 is character front view and exact costume, source 2 is the frozen pixel palette and sprite identity. Match its chunky pixel clusters and navy/sea blue ramp, chibi 2 heads tall, long blue hair, white maid lace, bent ahoge, bow fin ears, apron whale and right forked whale tail, Mary Janes. Original action of this strip: interact_drag. 点击摸头时眯成弯弯笑眼、腮红加深、头顶冒粉色像素小爱心；鼠标拖拽时被拎住头顶弯曲呆毛或后领悬空、双脚玛丽珍鞋轻轻晃动、鲸尾一甩一甩。 Frame-to-frame changes animate the action, stay in place, no duplicate identical poses or extra character. Keep figures large and occupy similar amounts of their respective cells. Color match frozen sprite; no black background.
```
