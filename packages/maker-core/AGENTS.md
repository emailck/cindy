# maker-core：Agent 工作入口

本文件适用于 `packages/maker-core/`；[根 AGENTS](../../AGENTS.md) 的授权、system prompt、
Pi 原生能力、协议兼容与交付规则仍然适用。

- 修改 Agent 编排、prompt 组装、tool／MCP 暴露、translator、model 映射、usage 计量，
  或任何进入模型 system 段的提示词前，必须先读
  [maker-core 与 Agent 行为](../../docs/dev-rules/maker-core-and-agent-behavior.md)。
- Pi harness 的专用规则见[Pi harness](../../docs/dev-rules/pi-harness.md)；
  跨 package 依赖与宿主注入边界见[架构不变量](../../docs/dev-rules/architecture-invariants.md)。
  这些专题的触发条件和红线保留在根入口，不因调用方位于其他模块而失效。
- 宿主发送、权限切换与恢复入口，以及相应测试见
  [仓库地图的行为导航](../../docs/dev-rules/repo-map.md#按用户行为定位)；修改核心行为时一并定位调用方。
- Codex stdio 关闭以进程退出为准；超时后重试同一实例。需要确认退出才释放隔离资源的宿主使用
  `CodexAgent.dispose({ throwOnShutdownFailure: true })`，并保留未确认退出的实例供重试。
- Codex 累计用量按执行代次对账：首帧只记 `last`；缺帧差额和远程宿主的迟到回执只补累计计量，
  不作为独立请求定价，也不改前台上下文或新增轮次。
- Claude 子 Agent 的增量和完整回复按轮次、父工具和请求 ID 合并；子请求不更新主任务上下文。
  SDK 未发正式结果时，合成 `done` 带上尚未结算的请求用量和已有累计回执。
