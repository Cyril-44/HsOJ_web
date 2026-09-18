# 测试数据草稿工作区：后端实现提示词

请重构测试数据编辑 API，并更新 `api/openapi.yaml`。不需要兼容旧的测试数据修订、逐用例 CRUD 管理接口。前端已改用下列接口；未部署前新测试数据管理页不可用，请勿把旧接口的成功响应伪装成新接口。

## 产品与权限

页面只有「保存草稿」「恢复草稿」「发布」三个全局动作，另外有题型、Subtask 开关、分组和测试点编辑控件。草稿允许不完整；发布要求完整。所有草稿、历史和编辑预览必须要求登录和该题目编辑权限，下载策略修改仍需管理权限。不能因用户能看题目就允许读取草稿或管理预览。

读写使用标准 `{data, meta, error}` envelope。写请求保留 Bearer、v3 `problem_write`、Idempotency-Key 和现有 JSON 大小限制。文件上传仍为 `POST /files` category=testdata + problemSlug + v3 `file_write`，不改为匿名或 MinIO 直连。与题面展示样例完全分离。

## 草稿结构

`GET /problems/{slug}/testdata/draft` 返回当前工作草稿：

```json
{
  "data": {
    "version": 7,
    "typeCode": "traditional",
    "subtaskMode": false,
    "groups": [{
      "name": "default", "ordinal": 1, "scoringType": "sum", "scoreWeight": 100,
      "cases": [{"type": "traditional", "weight": 1,
        "input": {"fileId": "uuid"}, "expectedOutput": {"fileId": "uuid"}}]
    }],
    "reason": "手动保存测试数据草稿",
    "updatedAt": "2026-09-17T00:00:00Z",
    "updatedBy": "user-uuid"
  }
}
```

- version 是题目范围单调递增的整数。无草稿也返回 200：version=0，以当前发布数据为初始内容；没有发布数据时返回题目当前 typeCode、subtaskMode=false、一个名为 default 的空分组。只有首次写入才生成历史。
- typeCode 枚举 traditional/interactive/communication/output_only；页面统一题型，所有用例 type 必须一致。
- subtaskMode=false 时为一个默认 sum 组，各点独立计分；true 时各组是 Subtask，按数组顺序保存，有 name、scoreWeight、scoringType(sum/group_min)。不要用分组数量猜测模式。
- groups/cases 顺序就是用户顺序；id 等只读附加字段可以保留。写请求不携带前端 key。
- input/expectedOutput 仍是 `{fileId}`，也接受 `{text}` 二选一；只允许本题 testdata。响应不返回正文。新内容产生新 UUID，不覆盖文件。
- 发布时 typeCode 必须与评测执行配置保持一致；若需要创建新的题目元数据修订，则与测试数据发布一起原子完成，保留题面的全部语言、时间/内存限制及有效的题型配置。交互题等缺少必要执行配置时返回可读的 400 校验错误，不以 traditional 评测。

## 保存草稿

`PUT /problems/{slug}/testdata/draft`

```json
{
  "expectedVersion": 7,
  "typeCode": "traditional",
  "subtaskMode": false,
  "groups": [],
  "reason": "自动保存：离开测试数据编辑页面"
}
```

返回完整草稿快照，新 version。实际前端默认保留一组，上例空数组用于说明草稿允许未完成数据。

- reason 非空，最多 2048 字符；前端区分手动、编辑自动保存、离开自动保存、历史恢复前保存。
- 允许空组、空输入/输出、未完成分组名等编辑中状态；但始终检查字段类型、文件归属和权限。不因为暂时不能发布而拒绝保存。
- 乐观锁：expectedVersion 不等于当前版本时返回 409 `draft_conflict`，绝不覆盖。比较/写入/追加历史必须事务化。
- 每次成功保存追加不可变历史。相同 Idempotency-Key + 相同请求体返回第一次结果，不再追加；同 key 不同体返回冲突。幂等命中应在旧 expectedVersion 冲突前识别。

## 历史与恢复

`GET /problems/{slug}/testdata/draft/history` 返回 `{data:{items:[...]}}`，从新到旧；每项包含 version/typeCode/subtaskMode/reason/updatedAt/updatedBy，无需 groups。

`POST /problems/{slug}/testdata/draft/restore`

```json
{"version": 3, "expectedVersion": 7, "reason": "恢复测试数据草稿历史版本 #3"}
```

读取指定历史的完整类型、模式、分组顺序、权重和文件引用，生成新的当前草稿和新的 history version，返回完整草稿；不删除或修改旧记录、不发布。正常恢复前前端先保存未保存编辑；冲突时用户显式选择历史恢复后，前端重新读取最新版本再恢复，后端仍须原子校验 expectedVersion。

## 原子保存并发布

`POST /problems/{slug}/testdata/publish`，请求体与 PUT 草稿完全相同，reason 如「保存当前测试数据草稿并发布」。

一次事务完成：校验权限/版本/完整性 → 保存新的草稿历史 → 创建不可变评测版本 → 将该版本设为当前发布数据。返回：

```json
{"data":{"draft":{"version":8,"typeCode":"traditional","subtaskMode":false,"groups":[],"reason":"保存当前测试数据草稿并发布","updatedAt":"...","updatedBy":"..."},"publishedRevisionId":"uuid"}}
```

失败则全部回滚，不能出现保存成功却发布旧内容，或重复请求发布两次。已提交评测使用其绑定的不可变版本。完整性至少包括有用例、题型所需输入/答案、有效正权重、Subtask 分值与名称、必要的 checker/interactor 配置。返回可定位到组/用例的错误说明。

## 管理者小文件预览（新增，不能使用公开下载策略绕过）

`GET /problems/{slug}/testdata/files/{fileId}/preview`：Bearer + 独立 v3 `file_read`，必须对当前题目有编辑权限，文件必须是该题 testdata。先查权限、所属题目和文件大小，再读内容。响应头 `Cache-Control: no-store`。

- UTF-8 文本并且 **size < 1024 字节**：`{data:{fileId,size,contentType,editable:true,text:"原样正文"}}`。
- size >= 1024 或二进制/非有效 UTF-8：`{data:{fileId,size,contentType,editable:false}}`，**不提供 text、preview、base64 或任何大文件正文**。1024 恰好属于不可预览范围。
- `text` 保留所有空格、换行和末尾换行；空文件提供 text=""。
- 这个能力是管理编辑权限，独立于学生下载 allowed 策略；默认禁止下载的数据也应允许有编辑权限的人读取小文件。
- 绝不能顺带开启下载策略，不能给予普通查看者同等读取能力。原 raw/download-url/file_download 的策略不变。
- 401 会话过期，403 权限/验证码失败，404 文件或题目不存在，409 草稿冲突，503 CAPTCHA 服务不可用；不返回存储地址或私密密钥。

## 自动保存与浏览器边界

前端编辑后延迟 1.2 秒保存，正常站内离开会等待保存完成；保存失败时阻止离开并保留修改。所有自动保存都带明确 reason。上传未结束时不允许站内离开。

浏览器关闭/崩溃无法保证异步 CAPTCHA 和网络请求完成，后端不要要求在 unload 时调用特殊匿名写入。前端会在隐藏时尝试正常保存，并在当前账号+题目隔离的本地恢复副本中保留用户自己的未提交编辑；退出登录/账号变更立即清理，重新进入同题恢复。文件预览正文不缓存，只有用户主动修改后的草稿正文才作为草稿内容保留。版本冲突不自动覆盖他人的新草稿。

## 验收

1. 空草稿能保存，发布空草稿拒绝；每次保存/恢复历史不变。
2. typeCode 和 subtaskMode 保存、刷新、恢复一致；发布产生可评测的匹配题型版本。
3. 发布保存的是本次传入内容；失败原子回滚；幂等重试不重复创建。
4. 并发保存旧 expectedVersion 返回409，旧草稿不会覆盖新版本。
5. 0/1023 字节可编辑；1024/1025 字节不可预览；中文按UTF-8字节算；二进制不返回正文。
6. 无编辑权限、跨题文件、已删除文件严格拒绝；关闭学生下载不影响合法管理者的小文件编辑。
7. 编辑后站内跳转自动保存，刷新可恢复；上传期间不能离开；失败可重试或从历史恢复。
