# 测试数据导入与各 OJ 数据包格式说明

在题目编辑页的 **文件管理 -> 批量识别导入** 流程中，HsOJ 会根据所选文件与题库空间中的配置文件自动识别常见 OI / ACM 数据包格式，生成分组（Subtask）、分值、计分方式、组级时空限制、子任务依赖及异常提示。

---

## 一、识别优先级与通用配对规则

1. **自动识别优先级**（自上而下命中即按对应格式解析）：
   1. `problem.json` —— **LOJ** 格式
   2. `problem.conf` —— **UOJ** 格式
   3. `config.yml` / `config.yaml` —— **洛谷 / Hydro** 格式（若同目录/工作区同时存在 `problem.yaml`，则识别为 Hydro 并合并顶层时空提示）
   4. `problem.yaml` —— **Hydro / SYZOJ** 格式（解析 `time` / `memory` 作为导入分组默认时空上限）
   5. **无配置文件 / 未识别配置** —— **通用配对模式**

2. **路径隔离与文件配对规则**：
   - 输入文件仅识别 `.in`，答案文件按 `.out` 优先于 `.ans` 配对。
   - **严格目录隔离**：仅匹配同一相对目录下（`dir` 相同且扩展名前主文件名 `stem` 相同）的 `.in` 与 `.out` / `.ans`。不同子目录中即使都存在 `1.in` / `1.ans` 也不会互相覆盖或跨目录错配。
   - 自然序排序：`2.in` 排在 `10.in` 之前，多目录时按相对路径字典序归组。
   - 若直接从文件栏**拖拽文件夹或文件到目标测试组**：同样遵循按 `(所在目录, 主文件名)` 隔离配对规则；当仅缺对侧文件或不同目录下存在同名文件时，分别生成独立用例，不会跨目录误配。

---

## 二、各 OJ 数据包支持格式详解

### 1. 洛谷 / Hydro（`config.yml` / `config.yaml`）

支持两种配置写法：

#### 方式 A：子任务列表（Hydro / 新版 `subtasks` 格式）
```yaml
time: 1s              # 或 timeLimit: 1000（默认 ms）/ 1.5s
memory: 256m          # 或 memoryLimit: 262144（默认 kb）/ 512mb
subtasks:
  - id: 1
    name: Subtask 1
    score: 40
    type: min         # 或 scoringType: min | group_min | sum
    time: 1s
    memory: 256m
    cases:
      - input: data/1.in
        output: data/1.out
      - data/2.in     # 省略 output 时自动查找同目录同主文件名 .out/.ans
  - id: 2
    score: 60
    type: min
    if: [1]           # 或 dependencies: [1]，支持按 id 或名称引用前置子任务
    cases:
      - data/3.in
```

- **计分方式（`type` / `scoringType`）**：`min` / `group_min` → 组内取最小值（`group_min`）；`sum` → 按测试点求和。暂不支持其余特殊计分模式（遇到时会回退为 `group_min` 并给出警告）。
- **依赖（`if` / `dependencies`）**：自动映射为 HsOJ 分组依赖，跳过无效或自引用并提示警告。

#### 方式 B：按文件名映射（经典洛谷逐点配置）
```yaml
timeLimit: 1000
memoryLimit: 131072
1.in:
  subtaskId: 1
  score: 40
  timeLimit: 1000
  memoryLimit: 262144
2.in:
  subtaskId: 1
  score: 60
  timeLimit: 1000
  memoryLimit: 262144
3.in:
  score: 30
  timeLimit: 2000
```

- **设置 `subtaskId`**：同 `subtaskId` 归入同一个 `group_min` 子任务，总分值为点分之和；若组内各点时空不一致，按 HsOJ 组级限制取最大值并提示警告。
- **未设置 `subtaskId`（或部分点未设置 `subtaskId`）**：按 `(score, timeLimitMs, memoryLimitKb)` 保真拆分为独立的 `sum` 计分组，不会把不同分值（如 10 / 30 分）误并后被后端均分，也不会丢失单点自定义时空限制。
- **`isPretest: true`**：HsOJ 测试点暂不区分 pretest，将保留用例并给出提示警告。

---

### 2. LOJ（`problem.json`）

```json
{
  "time": 1,
  "memory": 256,
  "subtasks": [
    { "score": 30, "cases": ["cases/1.in", "cases/2.in"] },
    { "score": 70, "cases": ["cases/3.in"] }
  ]
}
```

- **`time` / `memory`**：分别按秒（转为 `time * 1000` ms）与 MiB（转为 `memory * 1024` KB）解析。
- **`subtasks[].cases` 路径解析**：
  - 带目录路径（如 `cases/1.in`、`sub1/a`）严格匹配对应目录（含 `problem.json` 所在目录前缀），**不会**在路径缺失时静默拾取其他目录下的同名文件，找不到时会给出明确警告。
  - 不带目录名（如 `1.in`）优先查找 `problem.json` 同目录，否则仅在所有选中目录中唯一存在时匹配；多目录重名时跳过并提示警告。
  - 自动在匹配到的输入文件**同目录**内查找同名 `.out` / `.ans` 答案文件。
- **未列入 `subtasks` 的文件**：自动收集进末尾未设分的兜底分组，并完整保留其同目录下的 `.out` / `.ans` 答案配对。

---

### 3. UOJ（`problem.conf`）

```ini
n_tests = 3
n_subtasks = 2
subtask_score_1 = 30
subtask_score_2 = 70
in_subtask_1 = 1
in_subtask_2 = 1
in_subtask_3 = 2
```

- 按 `n_subtasks`、`subtask_score_{N}` 与 `in_subtask_{测试点编号}`（支持逗号或空格分隔）归组，自动按主文件名查找对应 `.in` 与 `.out` / `.ans`。

---

### 4. Hydro（`problem.yaml`）与 SYZOJ / 通用数据包

```yaml
time: 2s
memory: 512m
```

- 当仅有 `problem.yaml`（无 `config.yml`）或无任何元数据配置文件时，按路径隔离的 `(目录, 主文件名)` 将 `.in` 与 `.out` / `.ans` 自动配对。

---

## 三、时空限制与单位规范

| 字段 | 默认无单位 | 支持后缀 |
| --- | --- | --- |
| `time`（Hydro / LOJ / `problem.yaml`） | 秒（`s`） | `ms`、`s` |
| `timeLimit`（洛谷逐点 `config.yml`） | 毫秒（`ms`） | `ms`、`s` |
| `memory`（Hydro / LOJ / `problem.yaml`） | `MB`（MiB，`* 1024 KB`） | `b`、`k`/`kb`、`m`/`mb`、`g`/`gb` |
| `memoryLimit`（洛谷逐点 `config.yml`） | `KB` | `b`、`k`/`kb`、`m`/`mb`、`g`/`gb` |

- **顶层默认值如何落地到草稿**：若数据包顶层配置（`config.yml`、`problem.yaml`、`problem.json`）提供了全局时间或内存上限，导入时会自动写入所有未单独设置子任务级覆盖的测试组草稿中，避免沿用 HsOJ 题目原本默认的 `1000 ms / 256 MiB` 导致运行与原题包不一致；单独指定了限制的子任务/组保留其组级覆盖值。
- 题目「配置」页的默认时间/内存限制与「测试数据」组级覆盖相互独立，发布前仍建议核对题目默认时空配置与各组总分。
