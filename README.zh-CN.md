# TIA Workbench

[English](README.md) · **简体中文**

**一套将 PLC 工程结论追溯到原始资料和可复现检查的本地工作台。** 给定 PLC/HMI 导出文件、逻辑预期或物料清单，工作台会说明观察到了什么、推断依据是什么，以及哪些结论还缺证据。

公开预览提供四个独立的合成数据演示。核心功能可用 Node.js 24.15+ 和浏览器运行，无需安装 TIA Portal、接入模型 API 或连接 PLC。

## 架构

```mermaid
flowchart LR
    XML["PLC 与 HMI 导出"] --> Graph["证据图"] --> Trace["类型化关系、源位置、证据缺口"]
    Logic["布尔逻辑预期与候选"] --> Compare["真值表比较器"] --> Diff["首个反例"]
    Book["XLSX、产品声明、需求"] --> Select["选型规则"] --> Audit["SQLite 与 XLSX 审计"]
    Bridge["本机回环 MCP 端点"] --> Discover["发现客户端"] --> Receipt["目录指纹"]
    DTO["项目快照与编译报告"] --> Evaluate["项目索引与编译判定"] --> Verdict["范围与诊断结果"]
```

每条链路有独立的输入约定和结果。MCP 演示采集工具目录，项目索引和编译判定处理单独提供的资料。 [架构说明](docs/architecture.md) · [能力矩阵](docs/capabilities.md)

## 检查如何实现

### 证据图

证据图读取受限的 PLC/HMI 导出文件，从已支持的结构提取类型化节点、关系和待核实项。证据记录包含制品标识、源对象路径、结果定位键和源内容的 SHA-256。关系可以沿证据记录追溯到原始文本。图指纹标识整组输入，不受文件传入顺序影响。

演示中，PLC 导出直接记录了 `VirtualDemo.LampCommand` 线圈，标为 **OBSERVED（已观察）**。`ClassicRun → StartRequest` 由 HMI 和 PLC 两侧记录推得，标为 **INFERRED（已推断）**。`UnverifiedTrend` 因找不到关联的 PLC 符号，保留 **UNKNOWN（待核实）**。 [证据图实现](workbench/lib/tutor-project-graph.mjs) · [合成导出样本](workbench/fixtures/tutor-project/synthetic/)

### 梯形图逻辑反例

比较器校验两张含 **1–10 个命名输入**、单一输出的完整布尔真值表。按输入位组合对齐各行，统计差异，并以确定顺序返回首个反例。发现无效或重复的输入赋值时，先报输入错误。

将 AND 预期与 OR 候选比较，首处差异是 `01`，预期输出 `0`，实际输出 `1`。改为串联触点后，四行全部匹配。 [命令行演示](demo/ladder.mjs) · [独立比较器](workbench/standalone/tt-diff-01.html)

![离线真值表比较器显示输入 01 的首个反例](docs/images/truth-table-mismatch.png)

### MCP 发现与工程证据

[MCP 客户端](engineering-agent/adapters/tia/discovery.mjs) 只接受数字格式的本机回环 HTTP 地址，并拒绝重定向。依次发送 `initialize`、`notifications/initialized` 和分页的 `tools/list`，再对排序后的工具描述符计算哈希。演示使用临时合成服务。发现过程将 Portal 绑定状态保留为 `unknown`，不会调用工具。

[项目索引](engineering-agent/project-index/index.mjs) 从传入的不可变快照中按项目身份和精确路径解析对象，并保留覆盖缺口和匹配歧义。[编译判定](engineering-agent/project-index/compile-diagnostics.mjs) 在给出通过结论前核验目标上下文和诊断覆盖。阻断性诊断会导致失败，证据不足时无法确认通过。

### 硬件选型

[Selector](selector/lib/engine.mjs) 将 BOM 行关联到产品标识，同时保留原始工作表单元格。规则使用已核验的证据判断产品属性，保留冲突及其证据标识，再汇总必检项。任一必检项失败即为 `FAIL`。没有失败但仍有必检项待核实则为 `UNKNOWN`。所有必检项通过时结果为 `PASS`。

演示覆盖三种情况：满足合成配置、六个点位超过模块的四个通道，以及通道数证据互相冲突。演示重开 SQLite 数据库并回读导出的 XLSX，核对原始单元格、数量、检查行和证据标识。 [选型演示](selector/demo.mjs) · [工作簿输出指南](docs/getting-started.md#hardware-selection)

## 本地运行

```sh
git clone https://github.com/KiritoViLelouch/tia-workbench-demo.git
cd tia-workbench-demo
node demo/graph.mjs
node demo/ladder.mjs
node demo/mcp.mjs
```

运行 Selector 和完整测试前，先安装锁定的依赖。Windows PowerShell 如阻止 npm 脚本入口，可改用 `npm.cmd`。

```sh
npm ci --prefix selector --ignore-scripts --no-audit --no-fund
node selector/demo.mjs
npm test
```

从本地克隆打开 `workbench/standalone/tt-diff-01.html`，即可在浏览器使用比较器。Selector 命令会打印输出目录，其中包括 `synthetic-input.xlsx`、`selector.sqlite3` 和 `selector-validation.xlsx`。 [完整上手指南](docs/getting-started.md)

## 验证与边界

- **公开预览。** 干净克隆启用可选 Chrome 检查后，通过了 123 项测试。GitHub 离线 CI 已在 Windows 和 Ubuntu 通过。 [验证记录](docs/validation.md) · [GitHub Actions](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml)
- **历史原生证据。** 验证记录分别列出 V21 程序块和变量表批量导出回执，以及一份 LAD 导入、编译与回读回执。该导入回执明确记录 `saved: false` 和 `downloaded: false`。 [回执范围](docs/validation.md#historical-native-observations)
- **执行范围。** 公开版本未包含原生桥接程序、工程写入路径、仿真或实体 PLC 验证流程。已有获授权本机桥接服务时，可进行可选的工具目录发现。 [原生发现前提](docs/getting-started.md#optional-local-native-discovery) · [功能限制](docs/limitations.md) · [路线图](docs/roadmap.md)

## 来源与许可证

公开预览来自 TIA Workbench 开发提交 `fad533b`。源码对照表记录文件来源和 SHA-256。项目自有代码、文档和合成样本采用 MIT 许可证，第三方材料沿用各自条款。 [溯源说明](docs/provenance.md) · [源码对照表](docs/source-map.json) · [贡献说明](CONTRIBUTIONS.md) · [MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

TIA Workbench 是独立研究项目，与 Siemens 无隶属关系，也未获其背书。
