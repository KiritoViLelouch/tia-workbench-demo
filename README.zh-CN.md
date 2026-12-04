<div align="center">

# TIA Workbench

**让每条 PLC 工程结论都能回到证据。**

读懂 PLC/HMI 导出，找到梯形图的首个逻辑反例，按原始资料核验物料清单。

[![离线 CI](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml/badge.svg?branch=main)](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml)
[![Node.js 24.15+](https://img.shields.io/badge/Node.js-24.15%2B-0f766e)](#快速开始)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-5b6877)](LICENSE)

[English](README.md) · **简体中文**<br />
[快速开始](#快速开始) · [工程流程](#工程流程) · [验证记录](#验证记录)

</div>

<img src="docs/images/truth-table-mismatch.png" alt="TIA Workbench 真值表比较器显示 AND 与 OR 的两处差异，首个反例为输入 01" width="100%" />

<sub>离线比较器正在检查一组合成输入。A=0、B=1 时，预期输出 0，候选实际输出 1。</sub>

## 快速开始

需要 Node.js 24.15 或更高版本。克隆后可以直接运行前三个演示，无需装依赖。

```sh
git clone https://github.com/KiritoViLelouch/tia-workbench-demo.git
cd tia-workbench-demo
node demo/graph.mjs
node demo/ladder.mjs
node demo/mcp.mjs
```

运行物料核验和完整测试前，安装 Selector 锁定的依赖。Windows PowerShell 如阻止 npm 脚本入口，可改用 `npm.cmd`。

```sh
npm ci --prefix selector --ignore-scripts --no-audit --no-fund
node selector/demo.mjs
npm test
```

也可以从本地克隆直接在浏览器打开 `workbench/standalone/tt-diff-01.html`。四个演示均使用合成数据，无需安装 TIA Portal、接入模型 API 或连接 PLC。 [完整上手指南](docs/getting-started.md)

## 工程流程

### 追溯 PLC/HMI 关系

证据图从已支持的导出结构中提取类型化节点、关系和待核实项。每条证据带有文件标识、源对象路径、结果定位键和内容 SHA-256。关系可追溯到支撑它的记录。图指纹标识整组输入，不受文件传入顺序影响。

| `demo/graph.mjs` 的结果 | 依据 |
| --- | --- |
| **OBSERVED（已观察）** · `VirtualDemo.LampCommand` | PLC 导出直接记录了这个线圈。 |
| **INFERRED（已推断）** · `ClassicRun → StartRequest` | 由 HMI 和 PLC 两侧匹配的记录推得。 |
| **UNKNOWN（待核实）** · `UnverifiedTrend` | 在提供的数据里找不到它引用的 PLC 符号。 |

[证据图实现](workbench/lib/tutor-project-graph.mjs) · [合成导出样本](workbench/fixtures/tutor-project/synthetic/)

### 找到梯形图反例并复核修正

比较器按输入位组合对齐两张完整的单输出真值表，支持 1–10 个命名输入。它会拒绝无效或重复的赋值，统计差异，并按固定顺序返回首个反例。

首页截图中的 OR 候选与 AND 预期有两行不一致。选择 **AND 对 AND**，点击 **载入示例** 和 **比较真值表**，即可复核修正为串联触点的案例。四行全部一致。

<img src="docs/images/truth-table-match.png" alt="同一真值表比较器在选用修正后的 AND 案例后显示四行全部匹配" width="100%" />

<sub>同一个离线比较器显示修正后的结果。<a href="demo/ladder.mjs">可用命令行复跑两个案例</a>。</sub>

### 发现桥接服务并检查工程证据

MCP 客户端只接受数字格式的本机回环 HTTP 地址，并拒绝重定向。它与临时合成服务执行以下交互，再对排序后的工具描述符计算哈希。

```text
initialize → notifications/initialized → tools/list
结果：catalogSha256，portalBinding = "unknown"
```

发现过程不会调用工具。项目索引和编译判定分别读取传入的工程资料。索引按项目身份与精确路径解析对象。编译判定遇到阻断性诊断时给出失败，只有目标与诊断覆盖的证据充足时才可能通过。 [MCP 客户端](engineering-agent/adapters/tia/discovery.mjs) · [项目索引](engineering-agent/project-index/index.mjs) · [编译判定](engineering-agent/project-index/compile-diagnostics.mjs)

### 按证据核验 BOM

Selector 把 BOM 行关联到产品标识，同时保留原始工作表单元格。规则用已核验的证据判断产品属性，每条检查保留证据标识和仍需核实的输入，冲突声明也会保留。

| 演示案例 | 结果 |
| --- | --- |
| 合成配置满足全部必检规则 | `PASS` |
| 需要六个点位，模块只有四个通道 | `FAIL` |
| 不同证据对通道数的记载互相冲突 | `UNKNOWN` |

演示会写入输入工作簿、SQLite 数据库和验证工作簿，随后重开数据库并回读导出的表格，核对原始单元格、数量、规则结果和证据标识。 [选型演示](selector/demo.mjs) · [工作簿输出指南](docs/getting-started.md#hardware-selection)

## 验证记录

| 范围 | 证据 |
| --- | --- |
| 公开离线预览 | 干净克隆启用可选 Chrome 检查后通过 123 项测试。GitHub CI 已在 Windows 和 Ubuntu 通过。 |
| 历史 TIA V21 原生验证 | 程序块和变量表批量导出各有回执。LAD 导入、编译和回读回执明确记录 `saved: false` 和 `downloaded: false`。 |
| 公开版执行边界 | 本预览提供离线工具和目录发现客户端。工程写入、仿真和实体 PLC 验证均不在本预览范围内。 |

[验证与回执范围](docs/validation.md) · [可选原生发现](docs/getting-started.md#optional-local-native-discovery) · [功能限制](docs/limitations.md)

## 项目资料

- [架构说明](docs/architecture.md) · [能力矩阵](docs/capabilities.md) · [路线图](docs/roadmap.md)
- [贡献说明](CONTRIBUTIONS.md) · [溯源说明](docs/provenance.md) · [逐文件源码对照](docs/source-map.json)
- [MIT 许可证](LICENSE) · [第三方声明](THIRD_PARTY_NOTICES.md)

本预览来自开发提交 `fad533b`。TIA Workbench 是独立研究项目，与 Siemens 无隶属关系，也未获其背书。
