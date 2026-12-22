# 05 · 本地 SQLite 与远程托管数据设计

本地使用 SQLite。远程建议托管 PostgreSQL 与私有对象存储，各自独立迁移，永不整库同步。以下本地逻辑模型在设备上可读，远程只存私人密文、最少的控制信息以及另行授权的公开数据。

## 约定与关系

本地 UUIDv7 用 TEXT，UTC 毫秒 INTEGER，布尔值约束为 0/1，内容 JSON 带 schemaVersion。实体 id 为主键，组合关联列唯一。除允许墓碑的关系外启用外键。建议本地 WAL、单写入队列与短读事务。远端使用不透明标识、单调版本和密文字节或对象指针。

```mermaid
erDiagram
  NOTEBOOK ||--o{ DOCUMENT : contains
  DOCUMENT ||--o{ BLOCK : owns
  BLOCK ||--o{ EDGE : refers
  DOCUMENT ||--o{ REVISION : archives
  DOCUMENT ||--o{ RUN : executes
  BLOCK ||--o{ RUN : placement
  DOCUMENT ||--o{ COLLECTION : owns
  COLLECTION ||--o{ RECORD : contains
  COLLECTION ||--o{ VIEW : displays
  RECORD ||--o{ VALUE : has
  RESOURCE ||--o{ RESOURCE_LINK : used_by
```

## 本地权威表

| 表 | 关键字段 | 约束与索引 |
|---|---|---|
| notebooks | id, title, default_policy, sort_key | 默认 sync 或 local |
| documents | id, notebook_id, parent_id?, title, sort_key, policy, rev, deleted_at? | policy 还允许 inherit，索引 notebook_id,parent_id,sort_key，禁止循环和跨本父链 |
| blocks | id, doc_id, parent_block_id?, kind, sort_key, content_json, rev, deleted_at? | 同文档父块，doc_id,parent_block_id,sort_key,id 排序。标签、位置和软删除分开 |
| edges | src_block_id, slot, kind, target_id, target_kind, label? | 唯一 (src_block_id,slot)，索引 target_id,kind，引用与嵌入可指向已删除目标 |
| tombstones | entity_id, kind, last_rev, deleted_seq, reason | 清除后仅留防复活与失效提示所需元数据 |
| trash | id, root_id, parent_before, sort_before, tree_json, purge_after | 按到期时间清理，父文档提升保留有效策略 |
| revisions | id, doc_id, parent_rev_id?, kind, name?, created_at, expires_at?, manifest_id | doc_id,created_at，命名版无到期时间 |
| revision_items | revision_id, block_id, operation, payload_ref, placement_json | 唯一 (revision_id,block_id)，检查点加增量，清理前重建幸存基线 |
| resources | hash, size, mime, relative_path, verified_at, state | SHA-256 主键，文件按内容寻址，不以用户文件名拼路径 |
| resource_links | owner_kind, owner_id, slot, hash, display_name, policy | 唯一 (owner_kind,owner_id,slot)，索引 hash，覆盖正文、历史、运行、收藏、快照 |
| tags / tag_links | id,parent_id,name，tag_id,target_kind,target_id | 标签树无环，关系去重，双向索引 |
| bookmarks / templates / preferences | target_id,anchor,kind，template_id,body，scope,key,value_json | 收藏与位置分开。日记按目标笔记本和本地日期去重。设备密钥只留系统引用 |

块内 JSON 只描述该块的排版、行内节点及类型属性，子块独立存储。独立公式以 rawLatex 作为原始值，行内公式放在段落内。嵌入块自身 ID 即展示位置，目标 ID 由关系边引用。保留可稳定重建 edges 的槽位。禁止直接保存 DOM、运行时编辑器对象或绝对资源路径。

## 集合、Python 与检索

| 表 | 字段与规则 |
|---|---|
| collections / collection_views | id,owner_doc_id,name，id,collection_id,kind,visible_fields,filter_json,sort_json,group_field,order_json |
| fields / records | id,collection_id,type,config_json,position，id,collection_id,detail_root?,seq,rev,deleted_at。集合内自动编号唯一，删除不重排 |
| record_values / relations | (record_id,field_id),typed_json,number_key?,time_key?,text_key?，(record_id,field_id,target_kind,target_id)。字段与记录必须同集合，按 field_id 和类型键筛选 |
| environments / document_env | id,kind,executable_ref,display_name,dependency_manifest，doc_id,env_id。路径为本机设置，迁移后重新匹配 |
| runs | id,execution_doc_id,placement_id,source_id,source_rev,code_snapshot,env_summary,session_id,ordinal,state,started_at,duration_ms,starred,scope_at_start。索引 execution_doc_id,placement_id,started_at |
| outputs / run_heads | (run_id,ordinal),mime,inline_data?,resource_hash?,state，(execution_doc_id,placement_id),display_run?,latest_success?,cleared。单独保护最近成功记录 |
| trust_grants | device_id,execution_doc_id,placement_id,source_id,code_version,origin,mode。绑定版本及位置，禁止同步 |
| search_rows / search_fts / short_terms | rowid,entity_id,doc_id,kind,plain_text,rev，FTS5 trigram，(term,rowid)。按 Unicode 规范化的单字及双字筛选后复核原文，与原始偏移映射 |

三字以上常规子串检索走 FTS5 trigram，短词查补充表并校验，正则优先提取可用字面量，否则在授权集内分批扫描，设取消和预算。中文一二字索引先以样本测体积，必要时缩小到候选字段。索引可从内容重建。查找替换经编辑器事务提交，不能直接替换序列化 JSON。

## 同步与独立远程库

| 位置 | 表及核心列 | 一致性要求 |
|---|---|---|
| 本地 | operations(op_id,payload_hash,result,committed_at)、change_log(seq,tx_id,entity_id,rev,kind) | 同一 op_id 同一载荷返回原结果，跨文档事务共用 tx_id |
| 本地 | outbox(op_id,group_id,device_epoch,policy_epoch,base_rev,state,payload_ref,attempts,next_at)、sync_base(entity_id,remote_rev,local_rev,base_hash)、transfers(upload_id,hash,confirmed_parts) | 索引 state,next_at，持久化租约过期可重领，发送后不可原地改载荷 |
| 本地 | capture_map(capture_id,doc_id,received_at,ack_state)、publication_receipts(doc_id,public_id,pub_rev,state) | capture_id 唯一，已整理仍去重，公开状态取服务回执 |
| 远程身份 | owner、recovery_codes、sessions、oauth_codes、devices、refresh_grants | 单账户、凭据摘要、到期/吊销、设备代次、一次性使用标记。TOTP 种子密封，主密钥在库外 |
| 远程私有 | vault_objects(opaque_id,rev,key_version,format,ciphertext,updated_at)、vault_assets(object_id,size_cipher,state)、vault_key_envelopes(key_version,wrapped_data) | 标题、正文、属性、运行结果、资源清单均在密文内。服务端无法单独解封 |
| 加密索引 | index_manifests(generation,format,key_version,sealed_manifest)、index_parts(opaque_id,object_ref,cipher_size) | 清单与分片加密。仅在分片齐全后发布新代次。无私人明文词项、摘要或文档映射 |
| 浏览器信任 | trusted_clients(id,owner_id,epoch,expires_at,revoked_at) | 信任记录与主机写权限分开。服务器不存可独立解密的设备秘密，撤销阻止新读取 |
| 远程写入 | receipts(device_epoch,op_id,digest,result)、events(seq,entity_id,rev,kind)、tombstones、uploads、upload_parts | 唯一 (device_epoch,op_id)，分片唯一 (upload_id,part_no)，按 seq 拉取 |
| 远程收件箱 | captures(id,client_key,ciphertext,key_version,created_at,accepted_doc_id?,acked_at?) | 本人范围 client_key 唯一。桌面解密并校验后确认，服务端标记外部来源 |
| 远程发布 | articles(public_id,current_version?,state)、published_versions(id,public_id,body,approved_at)、snapshot_grants、public_edges、public_assets | 只保存已确认的公开内容和公开对象关系。私人来源映射留在客户端密文中。服务端仅建公开全文索引 |
| 远程恢复 | revocation_log(seq,subject_id,kind,epoch,changed_at)、backup_manifests | 外部保留独立最新撤权记录，缺失时恢复库不能直接上线 |

## 写入与恢复事务

1. 校验 rev 和 op_id。归属变化先计算所有受影响文档、引用和策略。按稳定顺序处理多文档。写入实体、关系、索引、历史变更、outbox 和本地回执后提交。任何一步失败全体回滚。停笔触发不等于提交成功。
2. 资源先写同卷临时文件、核对内容、原子改名，再事务挂接。崩溃可能留下无主文件，延迟清理前检查所有引用、活跃上传和备份锁。库中有记录但资源缺失时提示修复，禁止标成完整备份。
3. 删除和恢复同样写操作序列。过期增量历史先合并检查点并校验，再回收依赖。大对象分批维护，前台事务不等待网络。
4. 双库各自用 Goose 迁移，记录版本、校验和与可读版本区间。迁移前创建可恢复副本并检查空余空间。失败回滚事务或恢复整套匹配版本，旧程序不得写新格式。执行完整性检查、外键检查、随机资源校验和核心业务回放。

详见[保存与传输边界](08-sync-security.md)、[恢复演练](11-release.md)。
