# 双 AI 情绪化连续对话 H5：TDD 实施计划

版本：0.1
方法：严格 Red → Green → Refactor。任何生产行为必须先有一个会失败的测试。

## 1. 技术基线

建议首版技术栈：

- TypeScript strict。
- Node.js 服务端。
- Vite + 原生 TypeScript H5，避免首版引入不必要 UI 框架。
- `ws` 管理应用和豆包 WebSocket。
- Vitest 执行单元、属性和集成测试。
- fast-check 执行领域模型属性测试。
- Playwright 执行浏览器端到端测试。
- AudioWorklet 执行 PCM 播放。
- JSON Schema 或 Zod 校验乐谱。

测试不得依赖真实 API 才能运行。真实豆包测试必须通过单独命令和环境变量显式开启。

## 2. 测试金字塔

```text
少量：真实豆包契约测试、听感测试
中量：浏览器 E2E、服务端集成、故障注入
大量：领域单元、属性测试、协议编解码、时间轴模拟
```

## 3. 测试目录约定

```text
src/
  domain/
  director/
  performance/
  buffer/
  audio/
  providers/doubao/
  server/
  web/
tests/
  unit/
  property/
  integration/
  contract/
  e2e/
  fixtures/
  audio-golden/
```

## 4. 测试替身

### 4.1 FakeDirector

- 按固定种子返回确定乐谱。
- 可注入格式错误、延迟、重复台词、非法情绪跳变和断批。

### 4.2 FakeTtsProvider

- 为每个 speaker 生成不同频率的确定性 PCM。
- PCM 中写入可检测的 segment 边界。
- 可注入首包延迟、抖动、断线、重复帧、乱序帧和错误帧。

### 4.3 VirtualClock

- 领域和缓冲测试禁止依赖真实时间。
- 所有定时器、低水位触发和重试使用可推进虚拟时钟。

### 4.4 FakeAudioSink

- 记录计划开始、实际开始、停止、重叠和裁切。
- 不需要扬声器即可验证时间轴。

## 5. TDD 执行纪律

每个功能遵守：

1. 写一个最小、清晰、当前失败的测试。
2. 运行并保存失败原因，确认失败与目标行为一致。
3. 写最少实现使测试通过。
4. 运行当前模块全部测试。
5. 重构，保持测试全绿。
6. 运行全套测试。
7. 提交小步变更。

禁止：

- 先写完整实现再补测试。
- 用跳过测试长期隐藏失败。
- 在单元测试中访问真实豆包。
- 使用不可控真实时间造成偶发失败。
- 仅断言“不抛异常”而不验证输出和状态。

## 6. 开发顺序

### 第 0 步：仓库与测试脚手架

先写失败测试：

- `smoke.test.ts` 导入尚不存在的核心模块并断言版本。

实现：

- TypeScript、Vitest、lint、coverage、开发/测试命令。
- CI 或本地一键验证脚本。

完成条件：

- 空实现测试全绿。
- `test`、`test:coverage`、`test:e2e`、`test:contract` 命令边界清楚。

### 第 1 步：表演乐谱 Schema

测试优先级：

1. 接受最小合法 batch。
2. 拒绝未知 speaker。
3. 拒绝越界情绪值。
4. 拒绝负停顿。
5. 拒绝无意义的长沉默。
6. 拒绝悬空 interrupt 引用。
7. 拒绝超过限制的重叠。
8. 属性测试：任意无效枚举不得通过。

实现：

- 领域类型。
- Schema parser。
- 结构化错误代码，不返回自由文本错误作为唯一依据。

### 第 2 步：情绪状态 reducer

先写测试：

- 小幅合法变化。
- 无触发的大幅变化被拒绝。
- 有合法重大触发的大幅变化通过。
- 信任和主导等数值永不越界。
- 同一事件重复应用应被幂等保护或明确拒绝。

实现：

- 纯函数 `reduceSceneState(state, beat)`。
- `majorTrigger` 规则。
- 可审计的 state delta。

### 第 3 步：语义分段与插话验证

先写测试：

- 长句在标点和语义锚点分段。
- 不允许空 segment。
- Cut 只能引用目标事件已有 segment。
- 被裁掉内容不会进入可听上下文。
- resume 只能恢复 `resumable` 事件。

实现：

- `segmentUtterance`。
- `validateInterruptionGraph`。
- 已听/未听上下文投影。

### 第 4 步：表演编译器

对每个目标情绪先写快照和性质测试：

- 参数范围。
- 文本不得包含情绪标签或控制指令。
- 相同输入和种子确定性。
- 沉默转时间轴事件。
- 插话转重叠与 Cut。
- 过长片段必须拆分。

实现：

- 情绪到 style/pace/volume 的映射表。
- 文本表演规则。
- Provider 无关的 `SynthesisJob`。
- `TimelineInstruction`。

映射表修改必须先更新测试用例和版本号。

### 第 5 步：时间轴调度器

使用 VirtualClock 和 FakeAudioSink。

先写测试：

- 普通顺序播放。
- 有意沉默。
- 负 gap 产生有限重叠。
- Cut 在 segment 边界发生。
- 暂停后不继续消费。
- 恢复保持剩余相对时间。
- stop 取消未来全部事件。
- 音频返回乱序不改变播放顺序。

实现：

- 单一单调时钟。
- 计划和实际时间记录。
- 事件生命周期：planned → synthesizing → ready → scheduled → playing → played/cut/skipped。

### 第 6 步：滚动缓冲控制器

先写状态机测试：

- 库存不足 8 秒不启动。
- 低于 18 秒触发且只触发一次下一批。
- 恢复到高水位后允许下一次低水位触发。
- 危险水位启用桥接。
- 正常情况绝不使用桥接。
- 达到 60 秒停止继续预生成。
- 计划沉默不计为库存耗尽。
- 失败重试不会生成重复 batchId。

再写 30 分钟属性测试：随机生成延迟序列，验证无非法迁移、无乱序和无死锁。

### 第 7 步：导演输入、输出和修复

先写测试：

- Prompt 包含角色卡、最近事件、当前状态、未解决问题和禁止重复项。
- Prompt 不包含未播放且已被 Cut 的文本作为既成事实。
- 合法 JSON 一次解析。
- Markdown fence 中 JSON 可提取。
- 非法输出触发一次修复。
- 修复后仍非法则返回确定错误，不得生成半有效乐谱。
- 完全重复和规范化重复被拒绝。

实现：

- Prompt builder。
- Parser/repair pipeline。
- Batch continuity validator。
- Director provider 接口。

### 第 8 步：豆包二进制协议 Codec

先依据官方示例建立 golden fixtures，再写测试：

- 编码 StartConnection。
- 编码 StartSession。
- 编码双向 TTS TaskRequest 文本流和 FinishSession。
- 解码 TTSResponse。
- 解码 TTSEnded 和错误帧。
- 对截断、未知类型、非法长度、错误压缩标志给出结构化错误。
- 任意随机字节不得导致进程崩溃。

实现：

- 纯函数 codec，与 WebSocket 分离。
- 帧长度和 payload 上限。

### 第 9 步：豆包 Actor Session

先用假 WebSocket 写集成测试：

- 完整连接生命周期。
- 等待 SessionStarted 后才发合成。
- 单 Session 串行作业。
- 两个 Session 并行且事件不串线。
- TTSEnded 后提交下一作业。
- 中途断线仅重试未完成作业。
- stop 正确发送结束事件。
- 请求和日志不暴露凭证。

实现：

- `DoubaoActorSession`。
- A/B Session manager。
- 连接与作业重试策略。

### 第 10 步：应用 WebSocket 协议

先写契约测试：

- client start/pause/resume/stop。
- server performance-event/audio-chunk/metrics/error。
- 所有消息有 `runId`、`eventId` 和版本。
- 重复消息幂等。
- 音频块有严格顺序号。

实现：

- 服务端路由。
- 二进制音频通道和 JSON 控制通道。
- 背压和最大消息限制。

### 第 11 步：H5 AudioWorklet

先写可测试的纯逻辑环形缓冲，再写浏览器测试：

- PCM 写入/读取。
- 欠载计数。
- 暂停、恢复、清空。
- 两轨按计划重叠。
- 8～15ms 淡入淡出无采样跃变。
- Cut 后未播放采样不可闻。

浏览器 E2E 使用合成频率音验证：

- A、B 频率顺序正确。
- 计划沉默长度正确。
- 重叠窗口正确。
- 页面隐藏/恢复不会静默破坏状态。

### 第 12 步：H5 UI

先写 E2E：

- 缺少设置时开始按钮不可用。
- 开始后状态依次变化。
- 暂停和继续可观察。
- 停止后不再有音频事件。
- 调试模式显示未来乐谱，体验模式隐藏。
- intentional silence 与 underrun 显示不同。
- 运行报告可导出且不含凭证。

实现只满足测试，不做额外视觉范围。

### 第 13 步：真实豆包契约测试

这些测试用 `RUN_DOUBAO_CONTRACT_TESTS=1` 显式开启。

先写测试并预期因无凭证跳过而非失败，然后在配置凭证后执行：

- 单 Actor 单句。
- 两 Actor 并行。
- 使用 `context_texts`、语速和音量参数合成。
- 50 片段延迟采样。
- Session 复用。
- 正常关闭。

真实音频和指标保存为测试 artifact，凭证必须脱敏。

### 第 14 步：情绪能力实验

测试驱动实验生成器：

- 固定台词、情绪、策略和重复次数的笛卡尔积完整。
- 每个样本参数、音频和匿名 ID 一一对应。
- 随机化盲听包不泄露标签。
- 缺样本时报告失败。

实验结果决定：

- 保留 Realtime Provider；或
- 实现显式 emotion TTS Provider，并复用同一 Provider 契约测试。

### 第 15 步：连续运行与故障注入

先使用 Fake Provider 跑自动化 soak，再运行真实 API：

- 10 分钟正常场景。
- 生成抖动。
- TTS 抖动。
- 导演一次非法输出。
- 一个 Actor Session 一次断开。

测试自动计算：

- 生产倍率。
- 库存最低值。
- underrun。
- 时间轴误差。
- 接缝位置。
- 重试和桥接。

任何指标缺失本身即测试失败。

## 7. 覆盖率门槛

- 情绪 reducer：分支 100%。
- 乐谱校验器：分支 100%。
- 缓冲状态机：分支 100%。
- 时间轴调度核心：分支 ≥98%。
- 豆包 codec：分支 ≥95%，并有 fuzz/property 测试。
- 全部服务端领域代码：行 ≥95%，分支 ≥90%。
- UI 展示代码不以覆盖率代替关键 E2E。

覆盖率下降必须使验证命令失败。

## 8. 测试命名规范

测试名称写出条件、行为和结果，例如：

```text
rejects a 1200ms silence when no dramatic meaning is provided
schedules B 180ms before A ends when the beat is an interruption
does not expose a cut segment to the next director batch
starts a new batch exactly once when playable inventory crosses below 18s
retries only unfinished synthesis jobs after actor B reconnects
```

禁止名称：`works`、`test audio`、`handles error`。

## 9. 缺陷回归规则

任何发现的缺陷：

1. 先新增能稳定重现缺陷的失败测试。
2. 保存最小乐谱、音频或协议 fixture。
3. 修复。
4. 全套测试通过。
5. 缺陷测试永久保留。

听感缺陷也必须转化为可保存样本；无法完全自动化时，至少将相关时间轴、参数和音频加入盲听回归集。

## 10. 每阶段交付证据

每个阶段必须留下：

- 通过的测试列表。
- 覆盖率报告。
- 失败测试转绿的提交或日志。
- 必要的 golden fixture。
- 未解决风险。
- 与验收标准的映射。

## 11. TDD 完成条件

TDD 过程完成不是“有测试文件”，而是：

- 核心生产行为均可指向先行测试。
- 默认测试完全离线、确定、可重复。
- 真实 API 测试明确隔离且能生成证据。
- 故障路径与成功路径同等被测试。
- 验收报告可由测试和运行日志自动生成大部分指标。
- Gate A～E 无需开发者凭主观判断即可得出 PASS/FAIL。
