---
name: whale-pet-plugin-forge
description: 为当前 DSH 会话已安装的 Cordis 插件、Skill 或 MCP 工具设计鲸鱼娘四帧分镜、编译专属精灵图并即时预览。适用于“为代码审阅插件做一个桌面伙伴动作”等请求。
---

先调用 `scan_installed_extensions`，从返回的 extensions 定位目标。若只知道显示名，使用扫描结果的 id。tools 为空时，可让用户从 candidates 确认要绑定的工具；请勿根据名字猜归属。

沿用鲸鱼娘的同一套蓝发、女仆裙、白围裙和鲸尾。为工具职责选一个可在 64×64 看清的道具。展示四帧动作、朝向、气泡和触发名，用户可以一句话调整。代码审阅可选侧身戴红框眼镜，展开长卷、落笔勾选、点下巴、收笔。

分镜字段和取值见 [ActionSpec.schema.json](ActionSpec.schema.json)。确认方案后调用 `build_plugin_sprite_pack`。传入 JSON 字符串 spec 和 binding，以及布尔值 placeholder。正式动作需要配置 Images Edit 服务；用户要求离线验通时使用 placeholder。示例参数中的绑定名须与本次扫描结果核对。

```json
{
  "spec": "{\"id\":\"code-review\",\"view\":\"side\",\"frames\":4,\"fps\":6,\"loops\":0,\"bubble\":\"逐项审阅\",\"story\":\"戴红框眼镜，展开卷轴，红笔勾选，点下巴，收笔。\"}",
  "binding": "{\"pluginId\":\"code-review\",\"tools\":[\"review_diff\",\"audit_pr\"],\"skills\":[]}",
  "placeholder": true
}
```

Skill 绑定使用 skills 数组，MCP 绑定使用发现的完整工具名。工坊自动选朝向图并加载冻结母版；包通过校验后立即热重载，预览三秒。
