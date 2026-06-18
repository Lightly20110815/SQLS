# SQLS — SQL 积木编辑器

一个 Scratch 风格、主题为 SQL 的可视化编辑器：把 SQL 指令做成可拖拽拼接的积木，
**代码模式 / 积木模式随时双向切换**，并把语句**真实地**执行在一个 PostgreSQL 数据库上。
界面采用简洁现代的 Google Material 风格。

```
积木  ⇄  SQL 代码  ──►  真实 PostgreSQL（Docker）  ──►  结果表格
```

## 环境要求

- Node.js（已验证 v24）
- Docker Desktop（用于跑真实的 PostgreSQL；已验证 v29）

## 快速开始

```bash
# 1. 安装依赖
npm install

# 2. 启动真实数据库（Docker 里的 PostgreSQL 16，宿主机端口 5433）
npm run db:up

# 3. 启动服务（同时托管前端与 API；首次启动会自动建表+灌入演示数据）
npm start

# 4. 浏览器打开
#    http://127.0.0.1:4321
```

常用脚本：

| 命令 | 作用 |
| --- | --- |
| `npm run db:up` | 启动 PostgreSQL 容器 |
| `npm run db:down` | 停止容器（保留数据卷） |
| `npm run db:reset` | 销毁并重建数据库容器（清空数据） |
| `npm start` | 启动 Node 服务 |

> 想连自己的数据库？设置环境变量 `PGHOST / PGPORT / PGUSER / PGPASSWORD / PGDATABASE`
> 后再 `npm start` 即可，无需 Docker。

## 两种模式

- **积木模式**：从左侧积木盒拖出「语句积木」（SELECT / INSERT / UPDATE / DELETE /
  CREATE TABLE / DROP TABLE），把「子句积木」（FROM / JOIN / WHERE / GROUP BY /
  HAVING / ORDER BY / LIMIT）上下拼接到语句下方。底部实时显示生成的 SQL。
  无论拼接顺序如何，生成的 SQL 都会按合法的子句顺序排列。
- **代码模式**：直接手写 SQL，`Ctrl/⌘ + Enter` 运行。切回积木模式时会把代码
  **反向解析**还原为积木。

点击「▶ 运行」执行当前模式下的 SQL，结果以表格/消息形式展示在底部。
「↺ 重置数据库」可把演示库恢复到初始状态。

## 演示数据

电商场景四张表，适合练习 JOIN / 聚合 / 分组：
`customers`、`products`、`orders`、`order_items`（见 `server/seed.sql`）。

## 已实现的 SQL 指令（积木 ⇄ 代码 双向）

- **查询**：`SELECT`（`DISTINCT`、列/聚合 `COUNT/SUM/AVG/MIN/MAX`/表达式/别名）、
  `FROM`、`INNER/LEFT/RIGHT/FULL JOIN ... ON`、`WHERE`、`GROUP BY`、`HAVING`、
  `ORDER BY`、`LIMIT/OFFSET`
- **条件**：`= <> > < >= <= LIKE IN IS NULL IS NOT NULL`，支持 `AND/OR`，
  右值可在「字面量 / 列引用」间切换
- **DML**：`INSERT INTO ... VALUES`（多行）、`UPDATE ... SET ... WHERE`、`DELETE FROM ... WHERE`
- **DDL**：`CREATE TABLE [IF NOT EXISTS]`（列名/类型/约束）、`DROP TABLE [IF EXISTS]`

## 当前边界（坦诚说明）

- 高级用法——**嵌套子查询、`UNION`、`CASE WHEN`、事务 `BEGIN/COMMIT`**——目前
  **可以在代码模式里手写并真实执行**（PostgreSQL 全力支持），但尚未做成可拼接的积木，
  因此这类语句不会被反向解析回积木。这是本版有意划定的 MVP 边界，可按需扩展。
- 代码模式中若包含积木无法表达的语句，切回积木时会提示并跳过这些语句，**不会丢弃你的代码**。

## 架构

```
SQLS/
├─ docker-compose.yml      # PostgreSQL 16 容器（宿主 5433 -> 容器 5432）
├─ server/
│  ├─ index.js             # Express：托管前端 + /api/execute · /api/schema · /api/reset
│  ├─ db.js                # pg 连接池（含启动等待重试）
│  └─ seed.sql             # 演示库 schema + 数据
└─ public/                 # 前端 SPA（原生 ES Module，无构建步骤）
   ├─ index.html · styles.css
   └─ js/
      ├─ blockdefs.js       # 积木目录（唯一事实来源：类别/颜色/字段形态/子句顺序）
      ├─ model.js           # 工作区数据模型（拼接/拆分/插入）
      ├─ codegen.js         # 模型 -> SQL（按规范子句顺序生成）
      ├─ parser.js          # SQL -> 模型（双向同步的反向解析器）
      ├─ canvas.js          # 积木渲染 + 拖拽吸附 + 各类字段编辑器
      ├─ palette.js         # 左侧积木盒
      ├─ results.js         # 结果表格/消息渲染
      ├─ schema.js          # 数据库结构缓存（驱动列/表自动补全）
      └─ app.js             # 启动、模式切换、运行/重置
```

## 安全说明

`/api/execute` 会执行任意 SQL，这正是 SQL 沙盒的用途。服务**仅绑定 `127.0.0.1`**，
请勿将其暴露到不受信任的网络。
