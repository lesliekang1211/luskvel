# 07 · Go 远程 REST API 设计

首版合同设计供实现阶段生成 OpenAPI 3.1、实例和契约测试。路径、动词、错误码和对象字段为建议。站点与 API 同源，基础前缀 `/api/v1`。OAuth 路径与最小授权页另列。正文使用 UTF-8 JSON，资源使用字节流，时间为 RFC 3339 UTC，ID 为不透明字符串。未列出的写权限默认拒绝。

## 身份与路由

| 身份 | 允许的接口 | 明确限制 |
|---|---|---|
| 访客 | public、登录入口 | 无私人查询、目录推导与写入 |
| 本人浏览器 | 本人只读库、快速记录、本人会话与设备管理 | 不改已有文档、不发布、不运行 |
| 当前主机 | 同步、收件箱接收、资源、发布与清理 | 每次验证设备代次、范围及操作权限 |
| 运维 | 内网健康、离线初始化、备份与恢复 | 健康响应不泄露版本、路径和笔记 |

| 分组 | 请求 | 输入与结果 |
|---|---|---|
| 会话 | POST /auth/login、POST /auth/verify、GET /auth/session、POST /auth/logout | 密码只换短期 challenge，TOTP 或一次性恢复码验证后设置会话，注销使会话失效 |
| 设备 | GET /devices、POST /devices/{id}/revoke | 本人复核身份，撤销指定设备与刷新资格，重复请求幂等 |
| 私人阅读 | GET /me/manifest、GET /me/objects/{id}、GET /me/keys/envelopes | 分页返回不透明对象 ID、修订、密文及受保护的密钥材料。标题、正文与引用在客户端还原 |
| 私人检索 | GET /me/changes、GET /me/index/manifest、GET /me/index/parts/{id}、GET /me/objects/{id}/parts/{n} | SDK 取回加密清单及变化分片，查询、摘要与排序在浏览器执行，服务不接收私人关键词 |
| 可信浏览器 | GET /me/trusted-clients、POST /me/trusted-clients、POST /me/trusted-clients/{id}/revoke | 本人主动启用、查询和撤销浏览器信任。任何响应不得含明文解密凭据 |
| 索引提交 | POST /sync/index/commits | 仅主机，引用已上传并核验的密文分片，绑定内容版本与上一索引代次。冲突时重新取清单 |
| 快速记录 | POST /me/capture-uploads、POST /me/capture-uploads/{id}/parts/{n}/authorize、POST /me/capture-uploads/{id}/complete、POST /me/captures、GET /me/captures | 授权密文直传，API 只处理收件箱密文与必要元数据 |
| 公开阅读 | GET /public/articles、GET /public/articles/{publicId}、GET /public/search | 当前发布版、公开摘要和授权引用，已撤回及不可见目标统一 404 |
| 资源读取 | GET /public/articles/{publicId}/assets/{grant}、GET /me/assets/{grant}、GET /sync/assets/{grant} | 公开资源由网关逐次校验并流式返回或分段读取。私有资源只授予密文读取权限，端点解密 |
| 主机同步 | GET /sync/status、GET /sync/changes、GET /sync/objects/{id}、POST /sync/batches、GET /sync/operations/{opId} | 原子提交密文变更或删除指令，服务仅校验代次、归属、基础修订和消息外层 |
| 主机接收 | GET /sync/captures、POST /sync/captures/{id}/ack | 拉取未接收项，确认 captureId、docId 和已持久化的资源。重复确认返回原映射 |
| 主机资源 | POST /sync/uploads、GET /sync/uploads/{id}、POST /sync/uploads/{id}/parts/{n}/authorize、POST /sync/uploads/{id}/complete、DELETE /sync/uploads/{id} | 申请授权、查询缺片、直传密文、核验、取消。完成时再次校验权限 |
| 发布预检 | POST /publishing/previews | 本地完成访客预览。接口仅检查不透明版本标记和公开依赖授权，确认前禁止向云端发送待公开正文、敏感字段或私有快照原文 |
| 发布与撤回 | POST /publishing/articles、POST /publishing/articles/{id}/versions、POST /publishing/articles/{id}/withdraw、POST /publishing/snapshots/{id}/revoke | 首发、确认更新或重新公开、撤回、撤销独立授权。返回 publicId、版本和可见状态 |
| 运维 | GET /health/live、GET /health/ready | 检测部署和持久化依赖状态，避免泄露内部细节 |

## 浏览器绑定闭环

建议 Go 服务提供最小登录和授权页，以便独立测试。首次部署使用受控的一次性初始化流程创建唯一账户，关闭公开注册。账户恢复码仅恢复登录，解密凭据不经该接口传输。

- 主机发起系统浏览器 GET `/oauth/authorize`，携带 client_id、state、S256 challenge 和临时回环 redirect_uri。本人验证后查看设备名称和换机影响。取消不改变旧授权。
- 回调只在本机回环地址的临时端口上短期接收，匹配 state、路径及请求上下文，完成后立即关闭。通过 POST `/oauth/token` 交换一次性 code 和 verifier。更换主机在成功兑换时原子切换代次。刷新使用同一路径，POST `/oauth/revoke` 主动撤销。令牌不交给渲染进程。
- 不将浏览器回调端口复用为本地内核 API。依据 [原生应用授权规范](https://www.rfc-editor.org/rfc/rfc8252.html) 和 [OAuth 安全建议](https://www.rfc-editor.org/rfc/rfc9700.html)。

## Web SDK 交付边界

完整 TypeScript 客户端、类型、接入样例及版本兼容说明属于正式交付。独立主密码与恢复密钥仅供端点本地使用，服务器只保存受保护的密钥材料。具体方法及恢复行为见 [SDK 设计](13-web-sdk.md)。

## 合同样例与通用约束

本人提交快速记录，携带 Idempotency-Key。网页客户端本地校验节点、加密正文及附件，API 只校验会话、消息外层、配额与上传票据。下列占位符仅说明结构，实际密文由实现生成。

加密前的快速记录支持正文和标题、粗斜体与高亮、有序无序列表和待办、上传或粘贴图片、文件附件、链接、带语言标识的代码块、LaTeX 原文。桌面端解密、验证并转换，保留外部来源标记，严禁自动执行。

```json
{"format":1,"keyVersion":2,"ciphertext":"<encoded-capture>","assetTickets":["t3"]}
```

首次返回 201、captureId 和 createdAt。服务强制标记网页来源，重试复用相同提交键与密文字节，载荷改变则返回 409。桌面解密和保存成功后再确认。

同一移动的两侧均可同步时，由桌面执行关系维护和加密，远程将两份密文作为同一变更组提交。超限时先暂存密文分片，最后按引用提交。

```json
{"opId":"o7","deviceEpoch":3,"changes":[{"id":"d1","baseRev":5,"keyVersion":2,"ciphertext":"<sealed-change-1>"},{"id":"d2","baseRev":8,"keyVersion":2,"ciphertext":"<sealed-change-2>"}]}
```

```json
{"opId":"o7","status":"committed","revisions":{"d1":6,"d2":9},"cursor":"c18"}
```

上例只适用于两端均可同步。仅本地一侧必须移除其字段并改用单侧投影，详见[四种移动](08-sync-security.md)。

- 仅公开文档返回可读的 title、blocks、assets、公式源码与获准的结果。私人内容结构由解密客户端解释。对外文档提供端点互操作样例，覆盖版本、篡改、撤销、空值与恢复。
- 列表使用 cursor、limit，建议默认 30、最大 100，返回 items、nextCursor。仅公开搜索接受 q 和公开筛选字段。私人关键词不得进入 URL、日志、请求参数或第三方分析。游标失效重新拉取版本清单，不据此推断删除。
- 建议错误体为 error.code、message、traceId、retryable、currentRev（如有权）。400 格式，401 未登录，403 权限或设备撤销，404 不可见，409 修订或幂等冲突，410 过期游标，413 超限，422 内容无效，429 限流，503 暂不可用。错误体不回显原始代码、路径或凭据。
- 写接口要求明确身份与幂等规则，会话及 OAuth 流程使用一次性挑战与状态。校验过期预览、越权附件、空文章、重复提交、并发撤回、访客缓存和中断续传。实现期输出按角色分组的示例、MathLive 渲染示例及可直接跑的合同测试。
