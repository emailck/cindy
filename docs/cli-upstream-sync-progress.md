# CLI 官方更新同步进度（2026-11-13）

依据 [本次独立计划](cli-upstream-sync-plan.md)，不继承历史 CLI 台账。

## 当前状态（2026-12-18，第九轮）

本节是总览，每轮细节见下方按时间排列的各节；以后每轮结束时更新本节。

- **分支**：`feature/cli-provider-host`，推送到 fork `origin` 的同名分支。官方对照点：`upstream/main`
  `0f45b77120`。本分支的 cindy-host 只用于远程分享；发布物为 `apps/cindy-host`、`apps/cindy-cli`。
- **部署**：2026-12-18 用户要求按 `apps/cindy-host/DOCKER.zh-CN.md`「多台服务器的构建与发布」发布第六至九轮，结果见末节「第九轮发布」：线上实例已全部换到 `6eca9e1a45`（第六至九轮）。
  此前线上镜像构建自 `8da8e218c6`（2026-12-09，首轮至第五轮）。发布只切换管理工具的镜像别名；运行中的实例要在管理工具里停止再启动才换新镜像，
  重启会打断正在进行的一轮，须选可中断的时间。
- **已完成的移植**：

| 轮次 | 官方对照点 | 主要内容 | 部署 |
| --- | --- | --- | --- |
| 首轮（11-13） | 计划内指定 | 共享宿主生命周期、额度与 Session、Claude 2.1.321 | 已部署 |
| 第二轮（11-22） | `3b41f81e8c` | 与 CLI 分享直接相关的修复和优化 | 已部署 |
| 第三、四轮（12-01） | `v0.1.153` | 分享相关两项；满额重连收回空闲实例、用量账本退出前写盘 | 已部署 |
| 第五轮（12-02） | 指定提交 | A 批分享宿主五项修复；B 批终端客户端工作流程；C 批分享计量 `7c48fd129a` | 已部署 |
| 第六轮（12-10） | `9c23701a66` | 受邀者 Claude 读溢出文件、退出时通知对端重启、Codex 适配器健壮性、Claude 2.1.337 / Codex 0.174.0 pin | 已部署（12-19） |
| 第七轮（12-10） | `9c23701a66` | Claude 计量只按最终回执、Stop 时插话判定、Codex 目录读取确认不超时 | 已部署（12-19） |
| 第八轮（12-10） | `d761e870e3` | device-link：重复 link-open 原样应答、弱网队头保护与估速、慢 pong 重连与自适应心跳（两端接线）；受邀者 Claude 的搜索回退提示词（已确认的 system prompt 改动） | 已部署（12-19） |
| 第九轮（12-18） | `0f45b77120` | 直加分享的链接查看/撤销与加入通知、名单 429 冷却上限；Codex 分帧与 Unicode 防护、托管 RPC 60 秒；Claude 2.1.351 与登录身份不符拒绝；工作区归属提示词（已确认）；续跑不并发原生进程 | 已部署（12-19） |

- **已核实无需移植**：`83810800ac`（后台子代理用量），线上实测分享账本已覆盖前台与后台子代理（见第七轮「实测」）；
  `346a89ccc2`（停滞链路有界重开），官方恢复不覆盖 scoped 的分享对端（见第八轮）。
- **候选（未做，动手前逐条复核）**：名单瞬态故障宽限（参照 `a8167f3b80`、`9aae46c520` 重写；CLI 现为任何失败只撑 65 秒）；
  `23e7d0e1d6` 空闲驻留上限与低内存回收；`d22f1e661b` 账本增量写盘；`bffeda4994` 上下文窗口随执行端线路；Codex translator
  `29718d762d`、`a95c06512b`、`4cadc7e5a1`、`5a654d2734`、`9a11e26140`。需用户决定：`5be6b2aec1`（1M 默认 400K）、`9ee9bf8be4`（改提示词）。
- **第九轮留待以后**：`894644d796`（Codex 启动中关闭的收尾顺序）、`c4422171f7` 宿主部分（随 Codex 升级）、`71a873951f`/`0c5ae7fa07`；
  用户未选：`1138d1d2a4`（成员 30 天 token 上限）、Codex package 0.178.0。
- **尚未验证**：Claude Code 2.1.351 与 SDK 0.3.292 的真实配对；直加服务端合同的实机联调；真实 Codex 0.174.0 原生审批与 `fs/walk` 确认；真实弱网 / 高 RTT
  下的慢 pong 重连；与新版 Desktop、Mobile 控制端及自建中转的实机互通（自建中转 `interop` 本地互通已通过）；部署后的线上回归。
- **既有失败（非本分支近期改动引入）**：cindy-host `runtime.integration.test.ts` 2 项（跨账号发现、POSIX 本地分享管理，Windows）、
  `share-quota.test.ts` 2 项；cindy-cli `App.test.tsx` 3 项、`remote.integration.test.ts` 1 项（逐凭证操作复核提示次数 3≠2）；
  maker-core Codex「frozen-clock」计量 1 项。
- **工作约定**：只关心 cindy-host（验证限 cindy-host、cindy-cli 及其共享包，不跑 Desktop / Mobile 检查）；官方 `d1f5498f47`
  删除全仓注释后只能手工移植；每轮先与本机 Codex 只读讨论方案，再由 Codex 实现、主 Agent 对照官方 diff 审核并独立复跑后
  签署提交；删除文件只按完整路径逐个删除，不用递归参数；本分支文本文件在仓库内为 CRLF，编辑后保持一致。

## 重新规划时的快照

用户确认继续后，按本次独立计划恢复实现；重新规划时保留的草稿重新审查。
未操作运行实例、部署配置、镜像、已安装 CLI 或真实账号。

| 编号 | 状态 | 当前证据 / 待完成事项 |
| --- | --- | --- |
| SYNC-01 | 已完成 | 已核对生产调用链与当前 diff；按最小接口迁移生命周期，排除上游多账号、iMessage 和其它无关增量 |
| SYNC-02 | 已完成 | 原生请求15秒 / 刷新8秒；12例通过，真实内存transport虚拟时钟验证；CLI额度回归通过 |
| SYNC-03 | 已完成 | 上下文身份与消费时复核、拒绝后编号复用隔离、Claude自动开轮；Session 85例通过，单文件3.03s；maker-core类型检查通过 |
| SYNC-04 | 已完成 | 共享宿主与代理生产回归322例通过；新增proxy单文件47例、墙钟3.41s；共享宿主最终类型检查通过。Desktop类型检查按用户要求停止，未完成 |
| SYNC-05 | 已完成 | CLI manifest精确同步2.1.321，SDK保留0.3.292；默认禁遥测不变；环境/探针74例、Desktop认证额度47例通过；Linux资产校验和隔离help通过 |
| SYNC-06 | 已完成 | 按用户最终限定只验收CLI：最终105通过、5项原有跳过；CLI此前类型检查通过，未重复重型检查。Desktop类型检查未完成，不作通过声明 |

子任务汇报仅为待验收证据，不代表主 Agent 确认通过。后续先审查必要接口与 Claude 默认隐私
行为，再按新计划继续实现；保留与当前任务无关的已有内容，不整体覆盖文件。

## 继续实施

- lifecycle 负责共享宿主、Desktop 代理及生产入口回归；quota 负责额度与 Session 接口。
- claude 负责版本 manifest 和启动/探针/额度兼容核对；本轮保留现有遥测默认值，
  不将上游隐私行为变更混入版本更新，模型目录的未验证限制单独记录。
- 主 Agent 负责 CLI 集成回归、类型检查、整体 diff 审查和文档验收。

## 集成中发现与修正

- CLI 全部现有测试：`pnpm --dir apps/cindy-host exec vitest run --maxWorkers=1`，
  105 通过、5 跳过，42.03s。跳过的是依赖显式 `CINDY_CODEX_TEST_BINARY` 的原生进程用例，
  未为本轮关闭任何测试。最终跨包改动完成后按新增影响复核。
- Session 发送被拒后会回退数字 generation：已复现旧 context 随编号复用冒领新轮。
  在 WeakMap 内保留发送上下文有效性，消费排队终态时重新验证；不新增 wire 字段。
- 独立审查发现代理传入 AbortSignal 而共享 runClient 尚未实现该参数，正在补齐取消契约。
- 生产入口回归发现 Claude provider-initiated status 自动开轮判据缺失，正在补齐 Session 依赖。
- 同时类型检查导致本机内存压力，已停止本轮 maker-core/host/Desktop 类型检查和一次卫生检查，
  后续改为串行。此处停止仅针对本轮启动的验证进程，不涉及服务实例；被停止的检查不记通过。

## 当前验收证据

- `pnpm --dir packages/maker-core exec vitest run src/session.origin.test.ts --maxWorkers=1`：
  最终85通过，单文件3.03s；新增身份回归先红后绿。新用例未加入真实长等待。
- Desktop `groupRelay.test.ts`、`roundtrip.test.ts`、`proxyHandleClose.test.ts` 串行合跑：
  322通过（197/78/47），墙钟109.60s，收集86.30s。此前一次内存压力造成roundtrip收集超时，
  已在减少并发后完整通过，没有放宽timeout。proxy发现的真实失败由Session缺失自动开轮依赖修复。
- 新proxy文件单独47通过，墙钟3.41s、Vitest2.35s；fixture映射包导出到真实生产模块，
  避免初始化无关harness，使用1ms断言轮询；没有替换生命周期实现或重载模块。
- maker-core环境/模型探针74通过（1.98s）；Desktop Claude认证/额度/OAuth环境47通过
  （11.68s，其中既有大依赖收集10.32s）；CLI quota9通过（4.67s）。
- Claude Linux x64 2.1.321在临时空目录/隔离HOME验证资产大小、SHA256、版本和help参数，
  31.65s；资产已清理。没有进行真实登录、SDK模型调用或替换现有CLI。
- `pnpm --dir packages/maker-core exec tsc --noEmit`、`pnpm --dir apps/cindy-host typecheck`：通过。
- `pnpm check:test-hygiene`：PASS，356文件符合基线；`pnpm check:dev-docs`：10通过。
- 独立只读审查发现的callWithId参数遗漏已补，复核未确认新的P0/P1；本地取消只阻止尚未发出的
  部分，不撤回已发请求。`git diff --check`通过。

## 交付限制

本轮保留默认禁遥测，尚不能证明Claude feature flags中的新模型会全部出现在目录中。
只核验新CLI参数和现有适配契约，未实测SDK 0.3.292与新CLI的真实认证/推理配对。
macOS/Windows资产仅核对manifest；真实新旧双端、分享撤销、断线恢复仍待另行验收。
没有提交、部署、重启、替换镜像或修改当前运行实例。

## 用户最终约束与 CLI 最终验收

用户要求不运行 Desktop，随后明确只检查 CLI。已终止本轮 Desktop 类型检查，未启动过
Desktop 应用；后续没有执行 Desktop 或整仓检查，也没有操作任何运行实例。
本轮已完成的其它回归仅保留历史结果，不作为最终全端交付承诺。

最终仅在 apps/cindy-host 执行 Vitest：单 worker、文件串行、低CPU优先级、每个Node堆384MiB。
监控本轮进程组RSS：超过1GiB、系统可用内存低于768MiB或超过120秒即停止本轮检查。
实际105通过、5项原有原生二进制条件跳过，6文件全通过；墙钟10.71s，进程组峰值668MiB。
资源保护未触发。CLI类型检查沿用本轮最终生产改动后的通过结果，不再重复启动。
当前源码未提交、未部署。Desktop完整类型检查仍未完成。

## 后续明确授权后的实例替换

用户随后明确授权重建并替换当前 Claude CLI 实例，保留原虚拟机、凭证、配置与代理。
此前“不部署”的约束仅在该实例替换范围内被新授权覆盖；不运行 Desktop、不影响其它实例仍适用。

采用已有运行镜像作依赖基底，受限内存构建当前 CLI bundle，仅替换 bundle 和经大小/SHA256
核验的 Claude 2.1.321二进制。未重装全仓依赖；离线容器（无网络、384MiB内存）验证 CLI/Claude
版本及三个native依赖加载成功。构建过程已有image-resizer direct-eval警告，构建退出0。

旧实例正常SIGTERM退出，没有强杀；保留旧容器及旧镜像可回滚。新实例启动前逐项比较原数据卷、
完整环境（含代理）、主机标识一致，凭证未复制或输出。管理端所需原容器名与image tag继续有效。
新实例完成模型发现和relay握手；原生Claude auth status仍为loggedIn/claude.ai/Pro，
分享清单读取成功且原成员active；沿用代理的原生额度查询返回ready、两个窗口。
未发送模型消息，不把这些结果称为已完成外部客户端端到端生成验收。

部署标识与回滚容器名称只保存在仓库外本次部署记录，临时构建二进制副本已清理。
代码仍未提交；Desktop类型检查仍未完成。

## 第二轮移植（2026-11-22）

上游参照从 `8d65e21e52` 推进到 `3b41f81e8c`。不合并主干，只手工移植与 CLI 分享直接相关的修复和优化；
未提交、未部署、未构建 dist，未操作任何运行实例。

互通核对（读上游源码，未做真实双端联调）：新版 Desktop 作受邀者时只硬性要求 `caps.virtualWorkspace`
（外部应用另要 `localApplication`），CLI 提供端都已声明；`allocate` / `direct-locate` 返回 null 时仍走
在分享者电脑上运行的原路径；备用电脑、换机交接、共享生图、插件引擎都按 caps 协商，CLI 不声明就不会被调用。
受邀者打开「仅使用 Agent-Net」时旧版分享不可用，这一点本轮不处理。

| 上游提交 | 落点 | 内容 |
| --- | --- | --- |
| `09a3922134`（拒绝部分） | `remote-agent-host/src/wire.ts` | 解不出的权限来源回 `REMOTE_AGENT_INVALID`，不再丢掉确认策略后执行；iMessage 来源不支持 |
| `3511bb6eff` | `device-link/src/remoteAgent.ts`、`host/runHost.ts`、`controller/{poller,runClient}.ts` | `poll.maxBytes`；上传块同时在途、链路错误按块号重发 |
| `0831306107` | `host/runHost.ts` | 启动占用的名额保留到迟到的资源清理完成，迟到的隧道被关闭 |
| `165e0a24d0`、`f8f850aded` | `controller/runClient.ts` | 内联与分块按 64KiB 收口；取消后不再重试上传块 |
| `6802d0dedf`、`d863dc580b` | `controller/runClient.ts`、`apps/cindy-cli/src/link.ts` | 排在 Device Link 准入队列里的发送被 Stop 取消后不再发出（映射到本分支已有的 `preSend`） |
| `6f91b4403c`（投递部分） | `controller/deliveryPressure.ts`（新增）、`runClient.ts` | 对端 BACKPRESSURE 时同一对端只放一个探测，不再整批重发 |
| `3d790d3635`、`4e02b41f4f`（拉取部分） | `controller/poller.ts` | 本机熔断期间继续重拉；断线窗口结束时保留真实失败原因 |
| `50ddccd35b`、`3ed06e51ac` | `executor/workspace.ts` | POSIX 上拒绝未映射的 Windows 绝对路径，保留 POSIX 双斜杠路径 |
| `1423d9fd09`、`8f151bfc56`（shell 部分） | Desktop `remote-agent/executor/shell.ts` | cmd 包装脚本用显式相对路径；准备阶段被取消时不再启动子进程 |
| 分享目录脱敏 | `device-link/src/providerShareCatalog.ts` | 多剥离账号池别名与目标、账号 key、自定义图标、组织 logo |

核对后不移植：`92b89410ef`（本分支没有按执行端记忆供应商停用 MCP 的判据，问题不存在）、`ea8cc796e5`
（CLI 的 Codex 启动配置自己实现，不注入本机 MCP）、`4e02b41f4f` 的展示别名（需要界面文案配套）、
启动资料大小诊断、`aeb4e36341` 附件保全（依赖 Desktop maker-host）、备用电脑与供应商组相关的全部改动、
Agent-Net、共享生图、插件引擎、订阅账号池。Claude 遥测默认值与 SDK 0.3.292 保持上一轮的决定不变。

验证（单 worker 串行，Windows 本机）：

- 类型检查：`packages/remote-agent-host`、`packages/device-link`、`apps/cindy-host`、`apps/cindy-cli`、
  `apps/desktop` 全部通过；Desktop 完整类型检查上一轮未完成，本轮完成。
- Desktop `src/main/remote-agent` 全部非 e2e 用例：32 文件、996 通过、16 跳过，196.9s；
  `fork` / `sessionAgentSwitchHandler` / `fastPolicyRuntime` 298 通过。
- `packages/device-link` `remoteAgent.test.ts`、`providerShare.test.ts`：50 通过。
- 先红后绿：`hostLifecycle.test.ts` 的「closes a tunnel created after its run was already closed」与
  「poll size」在还原 `runHost.ts` 后失败，移植后通过。
- `apps/cindy-cli`：101 通过、3 失败；`apps/cindy-host`：99 通过、4 失败。这 7 项在移植前的 HEAD 上同样失败：
  `App.test.tsx` 3 项（终端焦点上报与渲染）、`share-quota.test.ts` 2 项、`runtime.integration.test.ts` 2 项
  （其中本地分享管理明确要求 POSIX）。未在 Linux 上复跑。
- `pnpm check:dev-docs` 10 通过。`pnpm check:test-hygiene` 报 29 项基线上调，移植前后完全相同，
  来自 `origin/main` 基线已更新到最新主干，本轮没有新增。
- 未跑 e2e、未用真实账号、未与新版 Desktop 真实联调。

## 第三轮移植（2026-12-01）

上游参照从 `3b41f81e8c` 推进到稳定版 `v0.1.153`（`ba930fa870`）。本轮只处理分享相关的两项，
其余候选留待后续轮次逐项核对；未提交、未部署、未操作任何运行实例。

| 上游提交 | 落点 | 结论 |
| --- | --- | --- |
| `02f12f2cc5` | `remote-agent-host/src/host/guestUsage.ts` | 已移植。SDK 累计回执给流式上报的模型名加了 `[1m]` 后缀时，受邀者的实时 token 被记两次；结算时同时认带与不带后缀的名字，SDK 两种写法都报时各自只抵自己的 |
| `fc33c8acda`（`wire.ts` 部分） | 无 | 核对后不移植：上游同一提交新增了 `readOnlyAttachmentPaths`，才需要在远程边界剥掉它。本分支的引用投影只保留附件计数和引用文字，`wire.ts` 解码与 maker-core 消费时都经过它，没有可被受邀者注入的本机路径。以后移植 IM 附件审阅那项功能时，必须连同这段远程边界的剥离一起移植 |

验证（Windows 本机，单 worker）：

- 先红后绿：`guestUsage.test.ts` 新增「settles live Claude tokens once across the [1m] alias」，修复前
  「只有带后缀的写法」一例失败（`m[1m]` 多记 10/5/80/5），修复后 10 例通过，单文件 534ms。
- `packages/remote-agent-host` 类型检查通过。
- Desktop `guestUsage`、`guestHost`、`groupRelay`、`providerShareUsageStore`、`providerShareManagement`：
  5 文件 368 通过，33.3s。
- `pnpm check:test-hygiene`：与上一轮相同的 29 项基线上调（来自 `origin/main` 基线），本轮新增用例不在其中。
- 未跑 `apps/cindy-host`、`apps/cindy-cli` 全量测试（本轮未改它们的代码），未用真实账号、未与新版 Desktop 联调。

## 第四轮移植（2026-12-01）

上游参照仍为 `v0.1.153`。按用户要求只做「满额时重连收回自己的空闲实例」与「用量账本退出前写盘」两项；
未部署、未操作任何运行实例。用户要求验证只限 CLI，不跑 Desktop 整套用例。

| 上游提交 | 落点 | 结论 |
| --- | --- | --- |
| `e8d33e3357`（`runHost.ts` 部分） | `remote-agent-host/src/host/runHost.ts` | 已移植。受邀者断线后以新 runId 重连同一任务时，若已满额会直接被 `[DEVICE_LIMIT]` 拒绝，旧的空闲实例要等闲置期限才收回。现在先核验权限与账号，再正常关闭自己那个空闲旧实例后准入；忙碌、启动或关闭中的实例、别的设备或 relay 的任务不动；下调上限后关了也腾不出名额时不关；旧实例关闭完成前仍占名额，关闭后再核验一次权限。开 run 时记下账号，账号已换时拒绝 |
| `e8d33e3357`（其余） | 无 | 不移植：`caps.runCapacityAvailable` 与 `guestRelay.ts` 只供供应商组中转选机，CLI 提供端没有供应商组 |
| `22506fe1ff` | 无 | 核对后不需要：CLI 的 `runtime/index.ts` 停止时已按「控制端 → `host.dispose()` → `provider.dispose()` → `ledger.flush()`」顺序写盘，`SIGTERM` 经 `lifecycle.ts` 走到这里；本分支账本延迟写盘仍是 1 秒 |
| `14004d7213`、`239cadb1ac` | 无 | 不移植：前者把延迟写盘拉长到 60 秒并缓存配置，会扩大退出前丢数据的窗口；后者合并的是供应商组主机配置核对，CLI 不涉及 |

故障半径：只作用于同一控制端的同一任务（同 `sessionId`、同 `relay`），不动 link、relay 与其它任务；
不新增 op、字段或能力位，旧控制端无需适配。协议说明已补在 `protocol-compatibility.md` 远程任务数量设置一节。

验证（Windows 本机，单 worker）：

- 先红后绿：`limits.test.ts` 新增「replaces its own idle session at capacity」（直连与 relay 两例）、
  「does not evict an ineligible instance」四例、「keeps the replacement reservation behind the old native close」，
  并在「lowering limits」一例补了下调上限后不关旧实例的断言。修复前 4 例失败（重连被 `[DEVICE_LIMIT]` 拒绝），
  修复后与 `guestHost.test.ts` 合跑 56 通过。`guestHost.test.ts` 的「account changed」一例按上游同提交改为先在有效账号下打开、
  再切换账号（打开时账号已失效现在会被拒绝）。这两个文件位于 Desktop 目录，但测的是本包的 `createRemoteAgentHost`。
- `packages/remote-agent-host`、`apps/cindy-host` 类型检查通过。
- `apps/cindy-host`：103 通过、9 跳过、4 失败，失败的是此前记录过的 Windows 既有失败（`share-quota.test.ts` 2 项、
  `runtime.integration.test.ts` 2 项），与本轮改动的路径无关；本轮未在改动前的代码上复跑对照。
- 曾启动 Desktop `src/main/remote-agent` 整目录用例，按用户要求中止，不计入结果。未用真实账号、未与新版 Desktop 联调。

## 第五轮移植（2026-12-02，A 批）

上游对照为本地 `upstream` 的指定提交，稳定版参照 `v0.1.153`。本轮只移植 CLI 分享宿主和相关共享包的五项修复。

| 上游提交 | 落点 | 结论 |
| --- | --- | --- |
| `222de29d17` | `device-link/src/{client,transportBacklog}.ts`、`cindy-host/src/runtime/index.ts` | `0538a3cbe4`。保留无已知期限的回包，队列停滞的处理只作用于该 peer；CLI 不在离线时尝试补发，失败不续期。 |
| `b64ff801e8` | `remote-agent-host/src/host/runHost.ts`、`cindy-host/src/{share-manager,runtime/index}.ts` | `556db2b450`。暂停和删除撤回准入、清掉旧回包；暂停保留历史。删除失败保留清理索引和成员代次门禁，清理成功后才能重新开放。 |
| `37847ba798`、`31a92f722d` | `maker-core/src/agents/codex/`、`cindy-host/src/runtime/codex.ts` | `c8cad2d886`。stdio 超时后可重试原进程，错误说明缺少退出确认；CLI 在确认前保留同一 guest 实例。 |
| `117ab32272`（短缓存部分） | `cindy-host/src/share-quota.ts` | `b214e94496`。`unavailable` 只缓存 3 秒；成功缓存、在途合并和权限复核继续生效。 |
| `994e9d540b`（借鉴名单限流） | `cindy-host/src/{share-manager,runtime/index}.ts` | `f981433075`。同一运行账号的名单刷新共享 429 冷却，支持两种 `Retry-After` 格式，范围 5 秒至 5 分钟，缺少有效头时 30 秒。旧名单仍在原期限后拒绝访问，写请求不自动重放。 |

协议没有新增 op、字段或能力位。旧端与新版 Desktop 沿用原有帧、ACK、撤销原因和 `insights:v1`。
故障范围分别是停滞的 peer、被撤销的分享成员、原 guest 进程、供应商额度缓存和当前账号的名单请求。
假 relay 覆盖了邻居在途请求及另一成员在清理期间的访问；自建中转转发格式不变，真实互通未验证。

验证（Windows，Vitest 单 worker）：

- 先红后绿：`client.test.ts` 两例曾丢掉分片回包，修复后全文件 349 通过；`runtime.integration.test.ts` 七例分别复现离线尝试及续期、暂停未关闭链路、删除吞掉 `EBUSY`、两种 Codex guest 关闭不重试，以及两种 `Retry-After` 下旧名单未按期失效，最后定向合跑 7 通过、31 未选中。暂停、删除恢复及邻居用例用假控制端和临时目录。
- `stdioTransport.test.ts` 超时后未重新发信号，修复后全文件 26 通过。`share-quota.test.ts` 两例从旧失败值转为可用，文件合计 10 通过、2 个已知 Windows 偏好文件重读失败。`share-manager.test.ts` 12 通过。
- `tsc --noEmit -p tsconfig.json`：`packages/device-link`、`packages/remote-agent-host`、`packages/maker-core`、`apps/cindy-host`、`apps/cindy-cli` 均通过。
- `cindy-host` 的 `auth/service`、`cli`、`share-manager`、`share-quota`、`storage/index` 五个单测文件合计 81 通过、4 跳过、2 失败；失败即上述额度偏好重读。未跑含本地服务或真实运行时的整套集成用例，已知的 `runtime.integration.test.ts` 两项未复跑。
- `cindy-cli` 的 `App.test.tsx` 14 通过、4 失败，记录基线为 3 失败。本次失败涉及焦点转义、Markdown 工具行符号、终端背景探测及粘贴图片路径；焦点转义单跑仍失败。该应用源码无本轮改动，未在起点提交上复跑，不能仅凭现有记录认定多出的一项是本轮回归。
- Device Link 既有大测试文件完整运行 19.71s；CLI 运行回归最终定向运行 5.80s，其中 5.42s 为模块装载、115ms 为用例执行。未验证真实 Codex 子进程、真实账号与服务端 429、Desktop 双端和自建中转；未部署。

按范围排除 `4bb4d9513a`／`24278c9ecb`（共享 socket 调度）、`7c48fd129a`（用量计量）、
`eb6e2dfc2e`（历史保留策略），以及上述提交中仅供官方 `apps/host`、Desktop 或供应商组的接线。

### A 批审核（2026-12-02）

A 批由本机 Codex CLI 实施，主 Agent 逐个提交对照官方 diff 审核。`0538a3cbe4` 核心逻辑与官方一致，本分支已有
未就绪链路的裸回包绕行，保留回包不会重新造成满队列死锁；`c8cad2d886` 的重试链路经 `retiringHosts` 保留失败实例，
第二次 `dispose` 确实重关同一进程；`b214e94496` 的在途缓存依赖底层读取的 15 秒超时，可接受。审核发现并修正两处：

| 问题 | 修正提交 |
| --- | --- |
| `556db2b450` 把清理改为严格后，名单刷新里「库外已删成员」与孤儿清理的删除失败会让整次刷新失败，65 秒后全部成员被拒 | `626ef5fe39`：这两处删除失败不再中断刷新，孤儿清理每次刷新重试；账本跟踪的严格清理与重新批准门禁不变 |
| `f981433075` 把 401 刷新令牌重试限成只对读请求，所有者批准、暂停、删除、生成链接在令牌刚过期时直接失败 | `ca5c006717`：401 对写请求也刷新并重试一次（401 表示服务端未执行）；429 冷却仍只针对名单读取，写请求在 429 或其它失败后仍不重放 |

两个修正均先红后绿；修正后 `apps/cindy-host` 114 通过、9 跳过、4 个已知 Windows 失败，`@cindy/host` 类型检查通过。
`c8cad2d886` 另在 `packages/maker-core/AGENTS.md` 加了两行 Codex 关闭重试说明，属移植之外的规则文件改动，保留待用户决定。

### B 批：终端客户端工作流程（2026-12-02）

B 批沿用本地 `upstream` 提交和稳定版 `v0.1.153` 对照，在 `feature/cli-provider-host` 逐项签署提交。A 批未改。

| 官方提交 | 落点 | 结论 / 本分支提交 |
| --- | --- | --- |
| `402091b0c1` | 共享 `controller/runClient.ts` | `a4f0faaa9c`：回执丢失时只用原 `callId` 查结果，不重发；确定未写出立即返回，保留原错误。 |
| `ca2dc0221a`、`8f65023b53`、`6f15410b18`、`1d2732dd3d`、`6ef47d41d8`、`efabd6b027`，及 `fceffd8219` 的单条结算 | CLI `chat` 和共享远程代理 | `b48a8cd052`：未发送的队首可取回、重试、移除；送达待确认不重试；插话失败不结束当前回复。待发输入不写盘。 |
| `6972f9d369` | Claude 适配器、CLI `chat/controller.ts` | `25b6fd5200`：Stop 先关闭有缓冲插话的旧 Query；按官方可选回执归还指定插话，旧宿主无回执不补发。 |
| `42dd03d6f3`、`a5a45d2758`、`6a8ee107e6`、`190b32f3fe` | CLI 确认入口、复用的 Desktop 执行器 | `8d0faf687f`：本机按原操作补问一次，改权限、取消、关闭使迟到回答失效；分享凭证仍独立授权。 |
| `26eae3bb0b` 的启动与归属部分 | Claude 适配器、共享代理、CLI 控制器 | `be25afcf19`：过滤恢复启动空回包和上一轮迟到终态；真正空成功及斜杠命令照常收口。 |
| `e78e8b30e5`、`01091fdeaa`、`f8a99d738d`、`a5d5a1a766` | 共享拉取器及启动代理、CLI `shares.ts` | `b5eb960473`：首次暂不可用沿原两分钟窗口继续，暂停、撤销、停用单独分类并终止；重启只提供原线程续接，不重放。 |
| `0ad02bfec4`、`43dc054a69` 的启动清理部分 | CLI `chat`、启动代理、共享 `runClient.ts` | `00f3aabb31`：连接中可按 Esc；迟到 `open` 只补偿关闭原 run，本机取消不代表远端退出。 |
| `a3bf522c53`、`f9bbbe8962` | 共享代理与启动、CLI 权限命令 | `e5ac704eb4`：闲置回收后清除旧忙碌快照，按新方法表恢复设置和调用，缺方法明确提示。 |
| `fca5ea2306` 的 Device Link 部分 | `device-link`、共享拉取器、CLI `link` 与 `session` | `9a367e81eb`：同一实际 peer 的新业务分片可延长拉取等待，最长五分钟；其他 peer 和共享 relay 不受影响。 |
| `90be368784`、`dbcb5d8f1f`、`43a5942596` 的普通任务设置部分 | CLI `chat`、`store.ts` | `4dda64c18f`：运行中排期推理强度，下一轮发送前应用；拒绝不虚报。记录已生效的模型及推理强度，不移植智能路由。 |

协议仅新增官方已有的可选 `discardedSteerMessageUuids` 事件数据，见
[跨端协议兼容](dev-rules/protocol-compatibility.md#远程-agentagent-在另一台电脑运行)。无新 op、能力位或中转帧。
`effort` 是 CLI 本机记录的可选字段；旧记录以目录默认值续接。归属和恢复的修改限定在原调用、原 run 或原目标的拉取器，
不重建共享 relay。涉及自建中转的已有 payload 转发未改。

验证（Windows，Vitest 单 worker）：

- 红绿：`runClientReply.test.ts` 的回执核对 5 红、修复后 32 通过；迟到打开补偿 1 红、修复后 33 通过。
  `controller.test.ts` 的失败队首、Stop 插话回执、启动取消、下一轮推理强度分别为 4、3、1、3 红，修复后最终 39 通过。
  `abort-stops-background-tasks.test.ts` 2 红后 100 通过；`executor.test.ts` 4 红后 64 通过、10 条件跳过。
- `auto-continued-turn-in-flight.test.ts` 1 红后 5 通过；`proxyHandleClose.test.ts` 轮次归属 1 红后 48 通过，
  方法表 2 红后 50 通过。`connectionPool.test.ts` 仅运行设置恢复和原线程续接三项，3 通过、83 未选中。
- `poll.test.ts` 分享错误 4 红后 27 通过，慢分片 1 红后 28 通过。`received.test.ts` 2 红后 9 通过；
  `client.test.ts` 只跑分片进展一项，先红后绿，其余 348 项未选中。既有长文件的全文件耗时超过 5 秒，
  新用例没有增加长等待。
- `pnpm --dir <绝对包路径> exec tsc --noEmit -p tsconfig.json`：`remote-agent-host`、`device-link`、
  `maker-core`、`cindy-cli`、`cindy-host` 通过。`maker-shared` 源码未改，未单独检查。
- CLI 最终单测（排除 `remote.integration.test.ts`、`proxy.test.ts`）：105 通过、2 跳过、4 失败。
  App 失败为焦点转义、Markdown 符号、背景探测和粘贴图片路径，和 A 批末尾记录的四项一致；
  用户给出的初始基线是三项，本轮未在起点提交重跑。最后一轮新增的插话旧断言已改为核对原队列 ID，复跑通过。
- 宿主单测（排除 `runtime.integration.test.ts`）：82 通过、4 跳过、2 个已知 `share-quota.test.ts` 偏好重读失败。
  用户列出的两个 `runtime.integration.test.ts` 失败未复跑。上述排除文件包含启动宿主或本地监听的用例。

未验证真实终端的 Light / Dark 目检、真实 Claude 进程、旧宿主与官方新版 Desktop 的实机互通、自建中转实机互通或完整 CI。
按用户范围排除 `/fork`、附件失败找回、`/quota`、目录离线来源和后台调度、`4bb4d9513a` / `24278c9ecb`、`7c48fd129a`、
`eb6e2dfc2e`、智能路由、官方 `apps/host` 与 Desktop renderer。未联网、启动应用或服务、修改运行实例、部署或推送。

### B 批审核（2026-12-02）

主 Agent 逐个提交对照官方 diff 审核，10 项均与官方语义一致，未发现需要返工的问题。要点：

- 改到 Desktop 共用控制端的部分：`b48a8cd052`、`be25afcf19` 的新行为都受 `trackInputDelivery` 开关保护，只有 CLI
  （`apps/cindy-cli/src/session.ts`）打开；`00f3aabb31`、`e5ac704eb4` 的非开关改动与官方 `0ad02bfec4`、`a3bf522c53`、
  `f9bbbe8962` 做法一致（官方同样直接在 handle 上增删可选方法）。
- `b5eb960473` 的 `ACCESS_REVOKED` 宽限只给带 `recoverAuthorization` 的任务；`startRemote.ts` 对每个远程任务都设置它，实际与官方等价。
- `8d0faf687f` 没有官方的 `pathAccess`，但本分支一次性批准按 `oneShotAction === action` 对象身份匹配，比官方更严，不会把读批准用到写。
- `25b6fd5200` 省掉的 `stopRetiringQueries` 在官方是提前 `return` 之后的不可达分支；本分支没有 bash 续跑，`clearPendingBashContinuations` 不适用。
  **已知影响**：官方同提交在 Desktop `agent-input-coordinator` 把 `discardedSteerMessageUuids` 退回暂停队列，本分支未移植该 Desktop 部分。
  CLI 客户端与官方新版 Desktop 受邀者都会处理退回；但用本分支自建的 Desktop 跑本地任务时，Stop 后未消费的插话不再执行，也不会退回队列。
- `9a367e81eb` 只在新到的业务分片上记录对端进度，未排除直连信令推送；信令推送不走分片路径，影响可忽略。
- `App.test.tsx` 单独复跑为 3 失败（焦点上报 1、渲染 2），与第二轮记录一致；B 批合跑多出的「终端背景探测」单跑通过，属时序偶发。

## 第五轮移植（2026-12-02，C 批）

本批仅移植本地官方提交 `7c48fd129a` 中的两段分享计量修复，沿用 CLI 宿主与共享账本。

| 官方提交 | 落点 | 结论 / 本分支提交 |
| --- | --- | --- |
| `7c48fd129a`（Codex） | `maker-core` 的 Codex 适配器与用量 tracker；`remote-agent-host` 的事件泵 | `c9382eb7a1`：按原生线程与执行代次核对累计量，首帧只记 `last`。缺帧差额和迟到回执只补累计计量；乱序和重放不重复记，差额不参与逐请求定价，也不改变前台上下文或轮次。 |
| `7c48fd129a`（Claude） | `maker-core` 的 Claude translator、事件循环与用量 tracker | `8d995897c5`：同一子请求的流式与完整回执合并；SDK 未给正式结果时用既有 `done` 字段结算。主任务上下文不被子请求覆盖，保留 `15dd9962fa` 的 `[1m]` 抵扣。 |

协议沿用 `status` / `done`、已有请求累计回执和 `insights:v1`。Codex 迟到回执由宿主本地消费，
不进入远程事件流。无新增 op、字段、能力位或中转改动；旧端与官方新版 Desktop 无需新解析逻辑，
实机互通未验证。故障范围为原生线程或当前 Claude 任务的计量，不重试、不重连、不改变其他任务。

验证（Windows，Vitest 单 worker）：

- `guestHost.test.ts`：假原生通知经真实适配器、`createRemoteAgentHost()` 和临时账本。有缺帧／乱序／重放、
  恢复基线／迟到回执两条 Codex 回归，以及完整回复、流式加完整回复、SDK `[1m]` 别名三条 Claude 回归。
  两部分分别 2 红和 3 红；最终 5 通过、41 未选中，串行复跑 Vitest 4.75 秒，其中用例执行 666 毫秒。
- `maker-core` 定向验证：Codex `index.test.ts` 的 `usage|token speed` 14 通过；
  Claude `translator-subagent-model.test.ts` 39 通过，`forward-loop-crash-teardown.test.ts` 3 通过。
  共享宿主 `guestUsage.test.ts` 10 通过，含原有 `[1m]` 用例。
- `tsc --noEmit -p tsconfig.json`：`maker-core`、`remote-agent-host`、`cindy-host`、`cindy-cli` 均通过。
- 宿主单测排除 `runtime.integration.test.ts`：82 通过、4 跳过、2 个已知 `share-quota.test.ts` Windows 偏好重读失败。
  `runtime.integration.test.ts` 含本地监听和原生进程用例，记录中的 2 个既有失败未复跑。
- CLI 单测排除 `remote.integration.test.ts` 与 `proxy.test.ts`：105 通过、2 跳过、4 失败，均在 `App.test.tsx`；
  该文件单跑 14 通过、4 失败。焦点转义、Markdown 工具行符号、粘贴图片路径三项与已知失败一致；
  背景探测在测试进程继承 `TERM=dumb` 时直接退出，单独给该进程设 `TERM=xterm-256color` 后定向复跑通过。
- 计量验证覆盖了本地请求分段、缓存 token、推理输出和主任务上下文。未验证真实上游缓存命中率、模型输出与响应延时，
  未运行含真实进程或监听端口的集成、Desktop 整套测试、e2e 和完整 CI。

范围外：不移植同一官方提交中的 Pi、ACP、官方 `apps/host`、Desktop 专用计量或 Codex 其它独立结算路径，
也不移植网关拆段和请求 ID 复用（`e627ad3d99`、`0e04903796`、`6e64d756c1`）；两项指定修复均落地。

### C 批审核（2026-12-02）

主 Agent 对照官方 `7c48fd129a` 审核，两项均通过，未发现多记：

- `c9382eb7a1`：与官方同一思路——首帧只记 `last`；正常帧累计差额等于 `last`，余量为 0；缺帧时只把「差额减 `last`」的余量
  以 `ingestRequestMeteringOnly` 记入请求计量，不参与逐请求定价；`last` 与差额不一致时只记差额。CLI 宿主对已结束轮次的迟到回执
  （`turnScope: 'background'` 的 `status`）只进分享账本。
- `8d995897c5`：子请求的流式与完整回执按「父工具调用 + 请求 ID」共用计量段，`upsertApiCallUsage` 逐字段取较大值并只把差额
  写入请求计量，同一请求只记一次；子请求不再改写主任务上下文读数。SDK 无 `ResultMessage` 退出时的合成 `done` 带上本轮
  `usageSegments` 与累计 `requestUsage`，与正常结束同形，账本按同一累计基线去重。
- `packages/maker-core` 的计量也被本分支 Desktop 本地任务使用：行为变化只是补上原本漏记的部分。`packages/maker-core/AGENTS.md`
  在 A、C 批共新增三条说明（Codex 关闭重试、Codex 累计对账、Claude 子请求合并），属移植之外的规则文件改动，待用户决定是否保留。

## 第六轮移植（2026-12-10）

上游对照从 `5ff87731c8` 推进到 `upstream/main` `9c23701a66`（2026-12-10）。区间内 1552 个非合并提交，按 CLI 实际调用链
（`apps/cindy-host`、`apps/cindy-cli` 及其依赖的 `remote-agent-host`、`device-link`、`maker-core`）筛选后，本轮只做三项高优先级。
实现由本机 Codex CLI（`gpt-6.2-sol`）完成，主 Agent 逐项对照官方 diff 审核、独立复跑验证后签署提交。Codex 沙箱中 `.git`
只读，因此改动由主 Agent 提交。注意：官方 `d1f5498f47` 删除了全仓普通注释，之后的提交无法直接 cherry-pick，只能手工移植。

| 官方提交 | 本分支提交 | 内容 |
| --- | --- | --- |
| `b84cfa1e02`（tool-results 部分） | `f42c321630` | 受邀者的 Claude 读取分享电脑上的工具结果溢出文件时，此前被转到受邀者电脑，必然 ENOENT。现在由分享电脑在本机只读回答：只处理 `/mcp/cindy_exec` 的 `tools/call Read`，路径必须落在本任务影子项目键与**当前**原生会话下（比官方多核对会话），realpath 归属、拒绝链接/junction/硬链接逃逸、`O_NOFOLLOW` 打开后复核描述符，读前、读中、回包前复核授权；Bash 引用溢出路径时只返回改用 Read 的指引，不在分享电脑执行。读取在 `remote-agent-host` 内用纯 Node 实现，不依赖 Desktop `executor/files`。 |
| 参照 `9bf023e347` 自行适配 | `714eede8ff` | 新版客户端收到 `link-close`（`reason: 'shutdown'`）会静默等待并自动恢复。CLI 宿主正常退出（SIGTERM/SIGINT/正常停止）时向已接纳且仍获授权的对端发送，与官方 Desktop 同用 `closeLink(peer, reason, 'inbound')`；最多等 1 秒刷出 relay socket 缓冲，不等对端确认。账号失效、设备移除、握手失败、运行失败以 `failure` 停止，不发重启通知。 |
| `52c7ef43e5`、`b133dde435` | `d4bfed3c43` | Codex app-server 跳过非对象 JSON；解析文本与 JSON 结构化 stderr，响应计时行不落日志，已知无害的清理噪声降为 debug，ERROR/WARN 保留级别。 |
| `3402ec1c2b`、`d0465c5cb8`（maker-core 部分） | `8736c45823` | 识别 Codex 0.167+ `server_overloaded`；当前回合的可重试容量错误把重连看门狗收紧到 30 秒并归类 `upstream-overload`（按回合 ID 与代次限定，迟到完成优先，不重放输入）；精确的 Codex 提前闭流与流内终态失败文案归类 `upstream-stream-interrupted`。 |
| `4a25108929` | `49b1066d53` | `tools/claude/latest.json` 升到 2.1.337，与官方逐字节一致。默认禁遥测不变，Claude Agent SDK 保持 0.3.292（官方已升 0.3.321，本轮不升依赖、不动 lock）。 |
| `4a25108929`、`2ed20a01b3` | `f17cefa56a` | `tools/codex`、`tools/codex-package` 升到 0.174.0，与官方逐字节一致；原生自动审阅策略识别 0.174.0，沿用 0.153.4 租户策略（与官方相同）。 |

协议没有新增 op、字段或能力位。`link-close` 与 `shutdown` 原因为已有定义，自建中转原样转发，未做实机互通验证。
故障范围：tool-results 限单次请求及所属 run；重启通知限当前退出的宿主及其已接纳链路，单个对端失败不影响其它对端；
Codex 看门狗限当前原生回合。`maker-core` 的改动同样作用于本分支 Desktop 本地任务，本轮未验证 Desktop。

验证（Windows，Vitest 单 worker；按用户要求只验证 cindy-host、cindy-cli 及其共享包，不跑 Desktop 类型检查和 Desktop 测试）：

- 先红后绿：共享宿主 `guestHost.test.ts`（测 `createRemoteAgentHost`，文件位于 Desktop 目录）tool-results 用例修复前转发得到 404，
  修复后全文件 47 通过；maker-core `device-hosted-guest.test.ts` 2 红后 11 通过；cindy-host `runtime.integration.test.ts` 重启通知
  用例修复前不发任何关闭帧，`cli.test.ts` 失败清理未传停止原因，修复后分别 35 通过、22 通过；T3a 新增 12 例先红后绿；
  `native-auto-review-policy.test.ts` 0.174.0 先红后绿。
- 主 Agent 独立复跑：maker-core Codex 四个测试文件 1191 通过、1 失败。失败项「recovers frozen-clock samples without changing
  billing」在暂时撤下本轮改动的 HEAD 上同样失败，断言相同，为既有失败。`native-auto-review-policy` 与 `env-builder` 97 通过。
- 类型检查：`packages/maker-core`、`packages/remote-agent-host`、`apps/cindy-host` 通过；`pnpm check:dev-docs` 通过。
- 既有失败未变化：`runtime.integration.test.ts` 2 项（跨账号发现、POSIX 本地分享管理）、`share-quota.test.ts` 2 项、
  `apps/cindy-cli` `App.test.tsx` 3 项（`TERM=dumb` 时另有终端背景探测 1 项，设 `TERM=xterm-256color` 后通过）。
- Linux 资产核对（主 Agent 在沙箱外流式下载计算大小与 SHA256，不落盘）：Claude 2.1.337、Codex 0.174.0、Codex package 0.174.0
  的 linux-x64 与 linux-arm64 共 6 个资产，大小与 SHA256 全部与 manifest 一致（6/6）。Codex 沙箱内网络不通，未能下载。
  Windows 资产只随 manifest 与官方逐字节一致，未单独下载。
- 未验证：Linux 上执行新版 Claude/Codex 的 `--version`（本机 WSL 无权限）、Claude 2.1.337 与 SDK 0.3.292 的真实配对、
  真实 Codex 0.174.0 原生审批、新版 Desktop 与自建中转的实机互通、真实账号。未部署，未操作任何运行实例，未推送。

候选但本轮未做（第一轮筛查结论，动手前需逐条复核）：

- 中高：Claude 计量 `b7e3282bad`、`0a07332f5a`、`b8a3ae81d8`、`83810800ac`（影响受邀者记账，接续第五轮 C 批）；Stop 时插话消费判定
  `eaae2d9e8a`（接续 B 批 `6972f9d369`）；Codex 远程回合等待目录读取确认 `14eda1caaf`（poll 新增可选 `walkApproval`）。
- 可考虑：名单瞬态故障宽限（参照 `a8167f3b80`、`9aae46c520` 重写，CLI 目前任何失败只撑 65 秒，官方为 120 秒且硬拒绝立即撤权）；
  device-link `client.ts` 传输修复 `3ce4d6461d`、`2a2451a9c5`、`527bb8e14a`、`346a89ccc2`、`7999f8ef3c`（后者需 CLI 传
  `pongTimeoutMs`）；`23e7d0e1d6` 空闲驻留上限与低内存回收；`d22f1e661b` 账本增量写盘；`bffeda4994` 上下文窗口随执行端线路；
  `29718d762d`、`a95c06512b`、`4cadc7e5a1`、`5a654d2734`、`9a11e26140`（Codex translator 部分）。
- 不需要：`d248dca58a`（CLI 名单用固定 5 秒 `setInterval`，无饿死问题）；`2916348a61`、`db0bacfe6f`、`89d52f55de`（CLI 不用
  `eventProjection`）；受邀端可用性与界面类修复；Agent-Net、供应商组、插件引擎/ACP、Orca、共享任务、草稿同步、记忆、语音、
  远程桌面/终端/WOL、手机端、官方 `apps/host` 阶段 4 迁移。`5be6b2aec1`（1M 默认 400K）与 `9ee9bf8be4`（改提示词）需用户决定。

## 第七轮移植（2026-12-10）

上游对照仍为 `upstream/main` `9c23701a66`。本轮处理第六轮候选清单里的「中高」三项。做法同第六轮：本机 Codex CLI
（`gpt-6.2-sol`）实现，主 Agent 对照官方 diff 审核、独立复跑后签署提交；只验证 cindy-host、cindy-cli 及其共享包。

| 官方提交 | 本分支提交 | 内容 |
| --- | --- | --- |
| `b7e3282bad`、`0a07332f5a`、`b8a3ae81d8` | `e9c8be263d` | Claude 计量。三者改同一组 translator / usage-tracker 代码，合为一个提交。多请求轮保留主请求上下文；只有能证明是同一主请求时才补齐迟报的缓存；流式最终缓存拆分替换临时提示词估算，只有确认后的提示词计数进入请求计量，同一请求只记一次。保留 `8d995897c5` 子请求合并与 `15dd9962fa` `[1m]` 抵扣。共享宿主账本回归：临时报 250、最终 25 的未缓存输入只记 25。 |
| `eaae2d9e8a`（maker-core 部分） | `c886ecdcc4` | Stop 时只有原生回执能证实被消费的插话才算已消费（`requesting` 状态列出的 UUID 随后有响应，或帧内 `user_message_uuid(s)`）；网关复用 response ID 时流式 `message_start` 仍可确认，迟到的旧完整回复不能。与官方相同，「Query 接收过插话」标记改为只在 Stop 或替换 Query 时清除。`25b6fd5200` 的回收链路不变。 |
| `14eda1caaf`（直连宿主部分） | `837dd82548` | poll 每个 run 可带可选 `walkApproval { connId, requestId }`。宿主只对已授权的直连 Codex run、同一隧道连接上仍未答复的 `fs/walk` 记录确认时间；Codex `turn/start` 把新近确认视为 30 秒续期，可越过 5 分钟进展上限，过期确认不续期。按控制端 + runId 隔离；字段不授予读取权限。旧控制端不发、旧宿主忽略，中转原样转发。 |

不移植：

- `83810800ac`（补计 Claude 后台子代理请求）。官方由 Desktop 宿主代理桥经 `getSubagentTaskUsage(taskId, sdkSessionId)?.billing` 领取回执，
  CLI 宿主没有这座桥；单移植 maker-core 部分补不了分享账本，还可能与现有累计回执重复计费。
  2026-12-10 实测确认 cindy-host 无需此项（见下方「`83810800ac` 实测」）。
- `eaae2d9e8a` 的 Desktop coordinator / renderer 部分。本分支 Desktop 本地任务 Stop 后未消费插话仍不会退回队列（第五轮 B 批已记录）。
- `14eda1caaf` 的控制端发送与供应商组中转部分。cindy-cli 只开放 Claude Code，`createRemoteTaskFactory` 不提供 `codexPath`，
  不会创建本机 Codex exec-server，走不到 `fs/walk` 确认。

验证（Windows，Vitest 单 worker）：

- 先红后绿：T4 translator 两组 2 + 3 例、generation-timing / usage-tracker 若干例、共享宿主账本例（修复前记 250）；T5
  `abort-stops-background-tasks.test.ts` 7 例；T6 device-link 解析 2 例、maker-core 截止判定 1 例、cindy-host 运行时续期归属 1 例。
- 主 Agent 独立复跑：maker-core Claude 计量 11 个文件 202 通过；`abort-stops-background-tasks` 与 `auto-continued-turn-in-flight`
  116 通过；Codex `client.test.ts` 24 通过；device-link `remoteAgent.test.ts` 22 通过；共享宿主 `guestHost.test.ts` 48 通过；
  cindy-cli `controller.test.ts` 39 通过；cindy-host `runtime.integration.test.ts` 35 通过、2 个既有 Windows 失败、5 跳过。
- 类型检查：`packages/device-link`、`packages/maker-core`、`packages/remote-agent-host`、`apps/cindy-host`、`apps/cindy-cli` 通过；
  `pnpm check:dev-docs` 通过。
- 未验证：真实 Claude SDK 与新 CLI 的计量、真实 Codex 0.174.0 的 `fs/walk` 确认、新版 Desktop 与自建中转实机互通、Desktop 本地任务的
  计量展示与插话回收。未部署，未操作任何运行实例，未推送。

### `83810800ac` 实测（2026-12-10）

官方修复针对的是 Claude Code 把子代理 `task_notification` 用量报成 0。cindy-host 的受邀者账本不依赖这份通知：
`packages/remote-agent-host/src/host/guestUsage.ts` 在每轮 `done` 时用 SDK 进程累计的 `modelUsage` 求增量，
补记流里没出现过的子模型。在线上 cindy-host 实例（当前部署版本，未含第六、七轮提交）只读对账，真值取 Claude Code
自己写的会话与 `subagents/*.jsonl` 记录（按消息 ID 去重，取每条最后一行的 `usage`），与 `provider-share-usage.json`
同成员、同日、同模型的增量比较：

- 历史数据：唯一一次子代理（`fork` 类型、前台、Claude Code 2.1.321，14 个请求）所在当天，账本输出 token 比记录多 0.3%，
  没有少记；其余三个成员日的输出 token 完全相等或账本略多。
- 后台子代理实测：受邀者任务中由 Opus 主任务启动 Haiku 后台子代理，主回合先于子代理结束。子代理刚结束时账本只记到
  1026 输出 token（实时回执），子代理结束后自动续跑的那一轮 `done` 结算后为 3644，与 4 个请求的记录之和一致；
  输入 / 缓存读 / 缓存写也完全一致。同期 Opus 主任务四项增量与记录逐项相等。

结论：cindy-host 分享账本已覆盖前台与后台子代理，不移植 `83810800ac`。未验证：Claude Code 2.1.337 与新部署版本；
后台子代理跑完后会话不再有下一轮 `done` 时（例如任务被直接关闭）的结算。

第六轮候选清单中剩余「可考虑」各项仍待逐条复核后再决定。

## 第八轮移植（2026-12-10）

上游对照推进到 `upstream/main` `d761e870e3`。`9c23701a66` 之后的 66 个提交按 CLI 调用链筛查，只有 `117b5d1690`
（借用模型时转发 Bash 的 `rg` 回退说明）与 cindy-host 有关。它改的是进入模型 system 段的提示词，已经用户（本分支维护者）
确认后移植，见本节表格末行。
本轮处理第六轮「可考虑」里的 device-link 传输修复。方案先与本机 Codex（`gpt-6-astra`，high）只读讨论定稿，再由 Codex
分批实现，主 Agent 对照官方 diff 审核、独立复跑后签署提交。用户原则：只关心 cindy-host。

本分支 device-link 与官方分叉于 `2c380c9ac8`（2026-11-04），之后官方有 293 个提交改动 `packages/device-link/src`，五个提交均无法
直接套用，按故障机制手工裁剪移植。

| 官方提交 | 本分支提交 | 内容 |
| --- | --- | --- |
| `3ce4d6461d`（被控端部分）、`2a2451a9c5` | `758c1e7d46` | 同 requestId 的重复 link-open（如自建中转挑战更新后 `relayLinkRetry` 原 id 重送）原样重发当前入站链路已发的 accept，不推进代次、不抬高 `transportBaseSeq`、不重新等确认；`sendLinkAccept` 返回是否为重复应答，`routedClient` 同步。非 scoped 对端的瞬时 `transport-timeout` 与待确认握手交错时保留原确认、原期限与已存 accept，只有匹配确认能恢复。 |
| `527bb8e14a`（有序 relay 与估速部分） | `3f52c6cf34` | 大队头在有序 relay 上仍处于字节节奏冷却期时，不提前重传其后已发出的 relay 尾帧；队头到期/被 ACK、direct 路径、恢复重放不变。经过重传的 ACK 只能保守降低交付估速（2 B/ms 下限、调和融合），不能提速。现有「冷却期小尾帧提前重传一次」预期按官方新契约改写。`directRuntimeSource.ts` 重新生成：运行时打包引用 `transport.ts`，内存对比确认仅压缩变量名变化。 |
| `7999f8ef3c`，含 `c7c779a59a` 计时基础与 `527bb8e14a` 自适应心跳 | `f7ffc928a4` | 新增无日志的 `relayHeartbeat.ts`（每个 relay socket 按发送顺序配对 ping/pong，有界 FIFO、溢出计数、未写出撤销）。设置 `pongTimeoutMs` 后，写出的 ping 超期未答即使仍有其他入站帧也经普通断线退避重连；连续慢 pong 重连需逐步拉长的在线时间（30 秒起翻倍，封顶 10 分钟），健康 10 分钟或重新 start 后清零。高 RTT 或近期 relay 重组时有界放宽未答次数与 pong 期限，已给某 ping 的期限不因重组结束收紧；poller 用的 `lastBusinessReceivedAt` 保持独立。cindy-host（`runtime/index.ts`）与 cindy-cli（`link.ts`）均设 `pingIntervalMs: 15_000, pongTimeoutMs: 30_000`，`pongMissLimit` 保持 3。 |
| `117b5d1690`（maker-core 提示词部分） | 与本条记录同一提交 | **system prompt 改动已确认**。`deviceHostedClaudeNote` 的「search files with Bash (rg, find)」换成官方三句搜索说明：内容用 `rg`、文件名用 `rg --files`；无 `rg` 时用 `grep -r` / `find`（cmd.exe 用 `findstr /s` / `dir /s /b`）；保留 stderr 与退出码，退出码 1 即无匹配，缺命令或读错误报告为搜索失败。固定文本，不含易变内容、不改拼接顺序与工具定义；部署后每个会话仅首个请求重建一次缓存前缀。分支无 `deviceHostedPluginEngineNote`，受邀者 Desktop 执行器的随包 `rg` 不在本分支范围。maker-core device-hosted 相关 12 个测试文件 1287 通过，唯一失败为第六轮已确认的既有「frozen-clock」用例。 |

不移植：

- `3ce4d6461d` 的 `LINK_OPEN_LOST` 与重发：通知只来自 Agent-Net portableSocket，两个 ws 工厂没有来源。
- `527bb8e14a` 的 `InvokeResultCache` 32→128（CLI 链路未注入 transfer codec）、`delayed`/紧凑 ACK 状态、Desktop Outbox 与
  `onPeerSendProgress`、Mobile 默认请求超时。`7999f8ef3c` 的诊断日志与系统挂起保持（本分支无该入口）。
- `346a89ccc2`（在线对端控制链路停滞时有界重开）。官方恢复只认同账号 presence，scoped 的供应商分享对端不受益；cindy-host
  上受邀者均为 scoped（`runtime/index.ts` 以 `isScopedPeer` 区分 guest/owner），用户自己使用时也是受邀者身份。要覆盖分享
  需另行设计基于分享授权的在线证据，超出移植范围。

协议与自建中转：不新增帧、字段、能力位或权限，全部为客户端本地行为，自建中转沿用现有透传，无需改动中转程序或 `RELAY_VERSION`。

故障半径：重复 accept 与交错确认限单个对端的单次入站握手，不重建 relay、不重放业务；尾帧抑制与估速限单个对端的可靠队列；
慢 pong 重连作用于整条 relay socket（影响该实例全部对端），这是有意的：pong 超期独立于其他入站流量触发，由在线时间下限、
自适应预算与普通退避限制重连频率，不额外重放已发写请求；`0538a3cbe4` 保留的回包与 `e2d398709d` 的幂等交付不变。

验证（Windows，Vitest 单 worker；只验证 cindy-host、cindy-cli 及其共享包）：

- 先红后绿：第 1 批 4 例（重复 accept 修复前 `transportBaseSeq` 1→2；交错确认 `confirmed` / `no-ack` 失败、`revoked` 为对照）；
  第 2 批修复前 6 失败 2 通过、修复后 8 通过；第 3 批新增 22 例，修复前慢 pong 未断链、缺 RTT 计时、关闭自适应时 7 例提前断链。
- 主 Agent 独立复跑：`packages/device-link` 全套 55 文件 1197 通过；`node scripts/direct-link-runtime.mjs --check`、
  `node scripts/file-peer-runtime.mjs --check` 通过；`packages/device-link`、`packages/remote-agent-host`、`apps/cindy-host`、
  `apps/cindy-cli` 类型检查通过；cindy-host `runtime.integration.test.ts` + `cli.test.ts` 57 通过、5 跳过、2 个既有 Windows 失败；
  `@cindy/device-link-relay` 测试 47 通过，`pnpm --filter @cindy/device-link-relay run interop` 通过（加入、签名通信、自动重连）。
- 既有失败：cindy-cli `remote.integration.test.ts`「rechecks per-share trust for each credential operation …」提示次数期望 2、
  实际 3，在只暂存本批改动的 HEAD 上同样失败。
- 未验证：真实高 RTT / 弱网与真实官方中转下的慢 pong 重连、与新版 Desktop 和 Mobile 控制端的实机互通。未部署，未操作任何运行实例，未推送。

## 第九轮移植（2026-12-18）

上游对照从 `d761e870e3` 推进到 `upstream/main` `0f45b77120`（2026-12-18）。区间内有 2296 个非合并提交，278 个落在 CLI 调用链上
（Desktop `device-link` / `providerShare*`、`remote-agent`、`packages/device-link`、中转、maker-core 的 Claude / Codex 与工具清单）。
用户要求只处理其中**与分享相关**的内容，第六轮遗留的「可考虑」候选本轮不处理；构建和验证只做 cindy-host、cindy-cli 及它们用到的共享包。

做法：三路只读筛选后定稿计划。原定由本机 Codex 先讨论再实现，但 Codex 唯一的上游 `aicoco.xyz` 持续返回 503，用户决定改由主 Agent 直接实现。
每项都对照官方 diff 手工移植并先红后绿，完成后另起独立子 Agent 对照上游复审，复审意见已修复（见表格末行）。

**协议与服务端合同**：没有新增 device-link 帧、字段、能力位或权限，自建中转不需要改。服务端合同 cindy-server#2313（上游 `f1398c6387`）
带来一个宿主无法拒绝的行为变化：受邀者用链接后直接加入（`approved`），链接有效期 24 小时，不再经过主人审批，旧的待审批流程只用来兼容旧服务端。
分支的解析器本来就接受 `approved`，也会忽略新增的 `links` 字段，所以不改代码也不会出错；本轮补的是主人的管理能力。

| 官方提交 | 本分支提交 | 内容 |
| --- | --- | --- |
| `f1398c6387`、`6f5865abe4` | `73ebf3e3d9` | device-link 解析可选的未使用链接列表并新增 `revokeLink`；cindy-host 的 `share list` 带出未使用链接，新增 `share revoke-link LINK_ID`；直加成员加入时通知主人（首次读名单只建基线；通知只含成员 ID、昵称和加入时间）；从未出现在名单里的成员第一次发帧时立即读一次名单；429 冷却封顶在名单有效期（65 秒）结束前 15 秒，最短 5 秒；cindy-cli 收到 `approved` 时不再打印占位配对码和「等待同意」，文案不再承诺「5 分钟」或「必须同意」。`PROVIDER_SHARE_LINK_TTL_MS` 仍为 5 分钟：分支里只有 Desktop 和 Mobile 读它，上游在同一提交里也一起改了这些读取方，单改常量会改变分支 Desktop 的行为。 |
| `f2c6a2cd1a`、`301dbe509e`、`c4422171f7`（maker-core 常量） | `b15cb7e68a`、`9a936e817d` | Codex app-server 的 stdout 只按 `\n` 分帧（readline 会在 U+2028/U+2029 处切开 JSON，导致恢复会话卡到超时）；非法帧只记录长度，因为在分享宿主上那是受邀者的对话内容。`turn/start`、`turn/steer` 含孤立代理项时，发送前就拒绝。宿主托管线程 RPC 的静默窗口从 30 秒改为 60 秒，5 分钟上限不变。孤立代理项的判断用 `/[\uD800-\uDFFF]/u`，不用 `String#isWellFormed`，因为 remote-agent-host 的 TS lib 没有声明它。 |
| `70bd3d3245`、`d922181c6b`、`c17f11cac8`（translator 部分）、`e63dd577ac` | `377e00d958` | `tools/claude/latest.json` 升到 2.1.351，与官方逐字节一致；Claude Agent SDK 仍为 0.3.292，不动 lock 文件（SDK 通过 `pathToClaudeCodeExecutable` 启动固定版本的二进制，没有 CLI 版本门槛；上游同样拿较旧的 SDK 0.3.321 配 2.1.351）。新版 Claude 拒绝续跑「用另一个登录身份开的会话」时，translator 改为发出固定的终态错误（reason `claude-session-login-mismatch`），不再透传原生提示里的 `/fork` 和账号信息。父进程继承的 `ANTHROPIC_SMALL_FAST_MODEL` 不再传给 Claude。 |
| `05d051b9b0` | `7e1c6e28fc` | **system prompt 改动已确认**（分支维护者，第九轮）。`deviceHostedClaudeNote` 末尾追加 6 行固定说明，与官方逐字一致：Claude Code 跑在模型电脑上，项目和转发的 `cindy_exec` 在任务电脑上，原生 Environment 和临时目录描述的是模型电脑。拼接顺序不变，也不含易变内容；部署后每个会话的首个请求会重建一次缓存前缀。 |
| `258b5e1b08`（宿主部分）、`978fad221c`（runHost 部分） | `2f06ef086b` | 新版控制端在休眠或断网后会带 `resumeSessionId` 续跑原会话。宿主现在也按原生会话匹配旧实例：旧实例还在启动就拒绝，正在关闭的等它结束；原生会话关闭失败时记下来，续跑前重试关闭一次（最多等 2 秒），失败就返回 `REMOTE_AGENT_BUSY`，不再让第二个 Claude 进程写同一份会话记录。另外，`withShadowLock` 跑完后删掉对应条目。分支没有 archive marker，那部分不移植。 |
| 复审跟进 | `65ddec0c30` | 受邀者能强制触发的名单读取，改成与上游一致的全局每 5 秒一次（原先是 1 秒），外加每个成员每分钟一次；`revoke-link` 不再先读名单，后续刷新失败也不再报失败（本地先移除，再在后台刷新）；429 测试补上下两个方向的边界，人为让宿主无视 Retry-After 时三个用例都会失败。 |

不移植：

- 用户决定不做：`1138d1d2a4`（按成员设 30 天 token 上限，不做也不会回退，新版受邀端在宿主不发相关字段时行为不变）；Codex package 0.178.0。
- `20a982d623`：修的是上游 `01b3aa540e` 的「超长行信封窥探」，本分支没有这套机制。
- `c4422171f7` 的宿主部分（`fs/getMetadataBatch` 只读批处理、本机捷径、批量进度计入链路活动）：分支里还没有这个方法。本地 Codex 二进制（0.166.0）也不发它，无法证明 0.174.0 会用到；等以后升级 Codex 时一起做。
- `894644d796`（Codex 分享的 run 在启动中被关闭时，先取消启动、等收尾后再关隧道）：只影响 Codex 分享，而且要在启动的几秒内取消才会触发。它需要改 maker-core 的启动信号和宿主收尾顺序，配套测试有 300 多行，留到下一轮。
- `71a873951f`、`0c5ae7fa07`（cindy-cli 作为受邀者时重发 link-open）：宿主侧已经能对重复请求重发 accept（`758c1e7d46`），不移植也安全，留作候选。
- 与分享无关的 cindy-cli 执行器修复：`182f493f7b`/`0ac52e05bd`、`36c4853ab4`、`f75f387b3b`/`6cffd94217`、`41c3fd5e4b`。
- 其余均为 Desktop、受邀端界面、Agent-Net、供应商组、插件引擎、共享任务等，不在 CLI 调用链上。
- 另见：Desktop 的 `get_session_quota` 对分享来源只支持 `xd` 余额，查不到 Claude / Codex 订阅额度。这是 Desktop 的问题，宿主侧额度通道正常（线上实例 `share quota` 显示 enabled、ready）。

验证（Windows，Vitest 单 worker；只验证 cindy-host、cindy-cli 及其共享包）：

- 先红后绿：device-link `providerShare.test.ts` 1 例；cindy-host `share-manager.test.ts` 新增 3 例（直加成员准入与通知、冷却上限、`revoke-link`）；
  `runtime.integration.test.ts` 改写 Retry-After 两例（按新合同，第 50 秒左右重读一次，名单不过期）；cindy-cli `received.test.ts` 1 例；
  maker-core `stdioTransport.test.ts` 3 例（旧代码上会话恢复卡到 5 秒超时）、`client.test.ts` 3 例、`device-hosted-guest.test.ts` 的静默窗口、
  `translator-error-result.test.ts` 6 个正例、`env-builder.test.ts` 的继承变量用例、`device-hosted.test.ts` 1 例；
  共享宿主 `hostLifecycle.test.ts` 的续跑竞态（「关闭失败」变体在旧代码上失败）。上游的「关闭超时」变体依赖 2 秒真实等待，没有纳入。
- 变异检查：人为让宿主无视 Retry-After（固定 5 秒冷却），三个 429 用例全部失败。
- 主 Agent 复跑：maker-core 相关 19 个测试文件 445 通过、11 跳过；共享宿主 `hostLifecycle` + `guestHost` 83 通过；
  cindy-host 全套 122 通过、9 跳过、4 失败；cindy-cli 全套 114 通过、2 跳过、4 失败（失败均为下列既有项）。
- 类型检查：`packages/device-link`、`packages/maker-core`、`packages/remote-agent-host`、`apps/cindy-host`、`apps/cindy-cli` 通过。
  `packages/maker-shared` 自身检查在未改动的 `botGroupProcess.ts` 上报 `findLastIndex` 缺 lib，为既有问题。
- 构建：`pnpm --filter @cindy/host build`、`pnpm --filter @cindy/cli build` 通过（esbuild 对未改动的 `image-resizer.ts` 的 direct-eval 提示为既有）。
- Linux 资产（流式下载计算大小与 SHA256，不落盘）：Claude 2.1.351 linux-x64、linux-arm64 共 2 个，全部与清单一致（2/2）。
- 既有失败未变化：cindy-host `runtime.integration.test.ts` 2 项（跨账号发现、POSIX 本地分享管理）、`share-quota.test.ts` 2 项（Windows 偏好重读）；
  cindy-cli `App.test.tsx` 3 项、`remote.integration.test.ts` 信任提示次数 1 项。
- 未验证：新服务端直加合同的实机联调（真实的 `links` 与 `revoke-link` 响应）、新版 Desktop 与宿主的实机互通、Claude 2.1.351 与 SDK 0.3.292 的真实配对、
  真实账号下的登录身份不符拒绝、Linux 上运行测试。未部署，未操作任何运行实例，未推送。

## 第九轮发布（2026-12-19）

用户要求按 `apps/cindy-host/DOCKER.zh-CN.md`「多台服务器的构建与发布」构建并发布。发布内容为 `6eca9e1a45`（第六至九轮全部提交），
分支已快进推送到 `origin`。

- **构建**：arm64 在 ARM 服务器上原生构建（从 GitHub 拉取该 commit），amd64 在本机用 `release.sh build --arch amd64` 构建（`git archive`）。
  两者合并为多架构标签 `ghcr.io/emailck/cindy-host:6eca9e1a4521`（linux/amd64 + linux/arm64）。构建参数与 `release.sh` 一致（`SOURCE_DATE_EPOCH=0`、
  `rewrite-timestamp`、`--provenance=false`）。
- **与脚本的偏差**：本机系统 `ssh` 没有配置这几台服务器，所以远程步骤通过 Cindy 的 SSH 工具执行与脚本相同的命令；服务器端发布用的是从
  `release.sh` 原样取出的 `REMOTE` 段（传输后核对 SHA256）。另外先试过在一台 x86 服务器上构建 amd64：那台机器没有 `git`，改用 GitHub 的提交归档
  （文件数与 `git archive` 一致，18568 个）构建成功，但它登录 ghcr 用的是只读 token，推送被拒（与文档「服务器用只读 token」一致）；临时文件已删除。
  之后启动本机 Docker Desktop，在本机构建 amd64。
- **发布**：3 台运行管理工具的服务器（1 台 arm64、2 台 amd64）都已拉取镜像，原镜像另存为 `<别名>-prev`，别名指向 `6eca9e1a4521`；
  脚本报告新镜像 ID `3d7ae649ea75`。回滚用 `release.sh rollback`。
- **冒烟（离线容器，`--network none`、384 MiB）**：两种架构下 `cindy-host version` 均为 0.1.0、Claude Code 2.1.351，`@napi-rs/keyring`、`better-sqlite3`、
  `sharp` 都能加载，镜像 revision 标签为 `6eca9e1a4521`。
- **实例**：按设计，发布不改动运行中的实例。各服务器上的现有实例仍跑旧镜像（含仍在首轮至第五轮镜像上的实例），要在管理工具里停止再启动才会用
  新镜像重建（数据卷保留）。本次**未重启任何实例**，重启时间由用户决定。
- **未验证**：新镜像在真实实例上的模型发现、relay 握手、分享成员与额度查询、受邀者端到端生成，都要等实例重启后再验证。
- **重启后验收（2026-12-19）**：用户重启了其中 1 个实例（arm64 服务器上的 Claude 分享实例），其余 6 个运行中的实例仍在旧镜像上。
  已重启实例：CLI 0.1.0、Claude Code 2.1.351；原生登录状态 loggedIn（claude.ai）；`share list` 读到 1 个分享、成员 active，返回里带
  `links` 字段（服务端已经是直加合同，新解析正常）；`share quota` 为 enabled、ready，两个窗口；`share usage` enabled。重启后，受邀者会话的原生 Claude
  进程由新实例拉起，并完成了端到端生成（当前任务就跑在这个实例上），说明 relay 握手、模型访问和续跑都正常。其余实例重启后需要逐个复查。
- **全部重启后验收（2026-12-19）**：用户随后重启了其余实例。3 台服务器上 7 个运行中的实例全部跑在新镜像上（另有 1 个从未启动的实例
  仍引用旧镜像，下次启动时会用新镜像重建）。逐个检查：CLI 0.1.0、Claude Code 2.1.351；原生登录均为 loggedIn（claude.ai）；serve 都在运行；
  `share quota` 全部 enabled、ready；有分享的 6 个实例 `share list` 成员均为 active，返回里都带 `links` 字段；另 1 个实例所在账号本来就没有分享。
  只读检查，没有发送模型消息；受邀者端到端生成只在当前任务所在的实例上实际走过。
