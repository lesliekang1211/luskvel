# 06 · Electron、Go 与 Python 通信设计

确定使用 preload 白名单桥、Electron IPC、两段 stdio JSON-RPC 2.0 和官方 Jupyter 客户端。下列帧格式、方法名和默认上限供 P0 固化为契约。

## 连接与封装

1. Electron 主进程持有 Go 子进程与系统权限。启用 contextIsolation、sandbox，关闭 nodeIntegration。只向可信本地页面暴露具名方法和可注销订阅。校验 sender、frame、来源、资源归属及请求结构。禁止透传 ipcRenderer、任意方法名、命令行或文件路径。参考 [Electron 安全建议](https://www.electronjs.org/docs/latest/tutorial/security)。
2. 主进程启动打包的内核，双方先完成 system.hello，交换协议主次版本、数据格式、功能和帧上限。主版本不兼容时不开放写入。Go 与每个活跃适配器使用独立管道及相同封装。进程间不使用本地 HTTP 业务端口。浏览器授权回调与 Jupyter 通道用途独立。
3. 帧为 4 字节无符号大端长度加 UTF-8 JSON，长度只计算正文。建议默认 8 MiB，超限或截断关闭损坏连接，分段读取、写端串行。stdout 只传协议，stderr 传脱敏日志。大文件由 Go 发放限用途资源句柄，分片读取，建议原始片 256 KiB，大文档按修订号分批取数。
4. 按 [JSON-RPC 2.0](https://www.jsonrpc.org/specification) 区分请求、响应及无 id 通知。id 标识一次调用，opId 标识跨重试写入，traceId 串联诊断。响应允许乱序。普通读取建议 10 秒超时，可取消，长任务返回 jobId，独立查进度。执行取消须显式中断。
5. 通知按对象携带事件序号。UI 可以合并进度和丢弃旧渲染帧，不丢弃正文事务、输出原始数据和终态。事件有缺口时按当前修订和任务 ID 补读。关闭视图清订阅，最后一个视图才触发文档释放。

## 方法目录

P5 已落地的具体调用见 [Python 验证记录](p5-evidence.md)。桌面主进程处理环境选择、依赖确认、代码复核与批量队列。Go 在发往独立适配器前再次验证执行文档、位置、块类型和源码，负责会话互斥、输出登记与恢复。其余方法名仍属规划。

| 调用方向 | 代表方法 | 关键约束 |
|---|---|---|
| 主进程 → Go | system.hello、system.status、system.shutdown、operation.get | 握手、排空、未决操作确认 |
| 主进程 → Go | tree.list、doc.open、doc.apply、block.move、block.copy、edge.backlinks、embed.detach | baseRev 控制并发，跨文档附两侧修订，复制返回 ID 映射 |
| 主进程 → Go | history.list、history.diff、history.restore、trash.restore、trash.purge | 高影响操作先预览，再带确认凭据 |
| 主进程 → Go | collection.query、record.patch、view.save、search.query、resource.read | 视图版本、分页游标、资源范围，慢搜索可取消 |
| 主进程 → Go | env.list、env.check、env.install、run.plan、run.start、run.interrupt、run.history、session.restart | 安装与运行各自授权，runId 唯一，确认变更后重新计划 |
| 主进程 → Go | sync.preview、sync.apply、sync.retry、inbox.receive、publish.preview、publish.commit、publish.withdraw | 预览绑定内容版本与策略，过时须重做 |
| 主进程 → Go | backup.create、backup.verify、backup.restore、job.get、job.cancel | 还原使用隔离目录，取消后保留旧数据 |
| Go → 主进程通知 | doc.changed、sync.changed、run.output、run.progress、run.finished、job.changed、system.fault | 仅订阅方按范围接收，完整状态可补查 |
| Go → Adapter | kernel.start、kernel.execute、kernel.interrupt、kernel.restart、kernel.shutdown | 一文档一队列，中断与关闭可越过执行队列 |
| Adapter → Go 通知 | kernel.ready、execution.output、execution.status、execution.done、kernel.lost | sessionId、runId、msgId、seq 共同关联，隔离过期会话 |

### 协议样例

以下三行各代表一个独立消息体，省略长度头。标识符为示例缩写。

```jsonl
{"jsonrpc":"2.0","id":"r41","method":"doc.apply","params":{"opId":"o17","docId":"d1","baseRev":8,"changes":[{"op":"setText","blockId":"b9","text":"损失函数"}]}}
{"jsonrpc":"2.0","id":"r41","result":{"opId":"o17","docId":"d1","rev":9,"changed":["b9"]}}
{"jsonrpc":"2.0","method":"doc.changed","params":{"seq":63,"docId":"d1","rev":9,"opId":"o17","changed":["b9"]}}
```

标准解析及参数错误沿用 JSON-RPC 错误。建议业务错误使用 -32001 版本冲突、-32002 未授权、-32003 环境缺失、-32004 资源不可用、-32005 保存失败、-32006 需要重新预览。error.data 带 code、retryable、traceId 和必要版本。状态不明先查 operation.get 或 job.get，绝不因 RPC 超时再次启动 Python。

## 一次运行的时序

```mermaid
sequenceDiagram
  participant V as 当前窗格
  participant G as Go 内核
  participant A as 文档适配器
  participant P as ipykernel
  V->>G: 保存并请求 run.plan
  G-->>V: 代码版本、来源、环境和需确认的变更
  V->>G: run.start(planId, runId)
  G->>G: 复核版本、信任并登记任务
  G->>A: kernel.execute
  A->>P: execute_request
  P-->>A: IOPub 消息及 shell 回执
  A-->>G: 归一化输出事件
  G-->>V: 合并进度通知
  A-->>G: execution.done
  G->>G: 持久化结果、历史和获准同步的任务
  G-->>V: run.finished
```

- 明确选择解释器路径，用同一环境检测 jupyter_client 和 ipykernel。建议随应用发布适配脚本，以选定解释器启动并验证内核实际解释器，不依赖全局默认 kernelspec。输出日志与控制流分开。
- 参考 [Jupyter 消息协议](https://jupyter-client.readthedocs.io/en/stable/messaging.html)。按 parent_header.msg_id 关联 stream、error、execute_result、display_data、update_display_data、clear_output。结合 shell 回复和对应 IOPub idle 结束，处理乱序和超时。延迟输出禁止串入下一次运行。首版建议禁交互式 stdin，给出可理解提示。
- 文本、日志、异常、最后表达式、静态图、PIL 图片、DataFrame 和数学展示按内容类型规范化。tqdm 和重复显示更新同一位置。使用结构化表格、受限图像或静态文本，禁执行 HTML/JS。大输出流式写文件，预览折叠。磁盘不足报不完整状态。
- 后台运行后重新打开相同文档，复用原任务。仅在结束时仍无视图才释放会话。适配器崩溃保留已写内容，并将变量状态标为已失效。执行线程与管道读取解耦，避免计算期间无法发中断。
