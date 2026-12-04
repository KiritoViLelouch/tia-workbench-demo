<div align="center">

# TIA Workbench

**面向 TIA Portal 项目的工程分析与验证工作台。**

从 HMI 控件追踪到 PLC 变量和梯形逻辑，按预期核验程序，并依据原始资料复核硬件选型。公开版可离线运行，随附完整开发版在 V21 上的原生验证回执。

[![离线 CI](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml/badge.svg?branch=main)](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml)
[![Node.js 24.15+](https://img.shields.io/badge/Node.js-24.15%2B-0f766e)](#快速开始)
[![MIT 许可证](https://img.shields.io/badge/license-MIT-5b6877)](LICENSE)

[English](README.md) · **简体中文**<br />
[快速开始](#快速开始) · [工程流程](#工程流程) · [V21 原生验证](#v21-原生验证)

</div>

<img src="docs/images/workbench-project-overview.png" alt="Workbench 项目地图显示梯形逻辑、PID、HMI、硬件网络和数据块，并列出从 HMI 控件到 PLC 逻辑的信号关系" width="100%" />

<sub>完整开发版 Workbench 从合成 PLC/HMI 导出生成项目地图。信号路径区分资料中直接观察到的关系和基于资料推断的关系。</sub>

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

<img src="docs/images/workbench-project-graph.png" alt="真实 Workbench 项目地图显示 HMI 到 PLC 的已观察与推断关系，以及 ClassicRun 的证据抽屉" width="100%" />

<sub>完整开发版 Workbench 正在查看合成 PLC/HMI 案例。公开演示通过命令行输出对应的 JSON 证据。</sub>

| `demo/graph.mjs` 的结果 | 依据 |
| --- | --- |
| **OBSERVED（已观察）** · `VirtualDemo.LampCommand` | PLC 导出直接记录了这个线圈。 |
| **INFERRED（已推断）** · `ClassicRun → StartRequest` | 由 HMI 和 PLC 两侧匹配的记录推得。 |
| **UNKNOWN（待核实）** · `UnverifiedTrend` | 在提供的数据里找不到它引用的 PLC 符号。 |

[证据图实现](workbench/lib/tutor-project-graph.mjs) · [合成导出样本](workbench/fixtures/tutor-project/synthetic/)

### 找到梯形图反例并复核修正

比较器按输入位组合对齐两张完整的单输出真值表，支持 1–10 个命名输入。它会拒绝无效或重复的赋值，统计差异，并按固定顺序返回首个反例。

要复核下图的串联触点案例，选择 **AND 对 AND**，再点击 **载入示例** 和 **比较真值表**。修正后的逻辑在四种输入组合下均符合预期。

<img src="docs/images/truth-table-match.png" alt="离线逻辑检查显示串联触点案例的四种输入组合均符合预期" width="100%" />

<sub>离线比较器显示修正后的结果。<a href="demo/ladder.mjs">可用命令行复跑两个案例</a>。</sub>

### 发现桥接服务并检查工程证据

MCP 客户端只接受数字格式的本机回环 HTTP 地址，并拒绝重定向。它与临时合成服务交互，再对排序后的工具描述符计算哈希。

<img src="docs/images/mcp-discovery-output.png" alt="MCP 演示实际输出初始化、初始化通知、工具枚举和待核实的 Portal 绑定状态" width="100%" />

<sub>浏览器呈现的实际命令行输出，端点是临时本机测试服务。</sub>

客户端依次发送 `initialize`、`notifications/initialized` 和分页的 `tools/list`。发现过程不会调用工具。项目索引和编译判定分别读取传入的工程资料。索引按项目身份与精确路径解析对象。编译判定遇到阻断性诊断时给出失败，只有目标与诊断覆盖的证据充足时才可能通过。 [MCP 客户端](engineering-agent/adapters/tia/discovery.mjs) · [项目索引](engineering-agent/project-index/index.mjs) · [编译判定](engineering-agent/project-index/compile-diagnostics.mjs)

### 按证据核验 BOM

Selector 把 BOM 行关联到产品标识，同时保留原始工作表单元格。规则用已核验的证据判断产品属性，每条检查保留证据标识和仍需核实的输入，冲突声明也会保留。

<img src="docs/images/selector-bom-review.png" alt="真实 Selector 界面显示四行合成物料、来源工作表和行号，以及待核实的信号链需求" width="100%" />

<sub>完整开发版 Selector 导入公开演示生成的合成 XLSX 后的核查页面。画面保留了来源工作表、行号和复核状态。公开预览通过命令行运行规则和工作簿导出。</sub>

| 演示案例 | 结果 |
| --- | --- |
| 合成配置满足全部必检规则 | `PASS` |
| 需要六个点位，模块只有四个通道 | `FAIL` |
| 不同证据对通道数的记载互相冲突 | `UNKNOWN` |

演示会写入输入工作簿、SQLite 数据库和验证工作簿，随后重开数据库并回读导出的表格，核对原始单元格、数量、规则结果和证据标识。 [选型演示](selector/demo.mjs) · [工作簿输出指南](docs/getting-started.md#hardware-selection)

## V21 原生验证

2026-12-04，在本机安装的 TIA Portal V21 `2100.0.121.1` 上复验了开发版 Workbench。独立 QA 工作副本导入合成块后，软件编译为 **0 错误、0 警告**。保存并重开后导出两个程序块，具名和限定范围全量两种导出的 SHA-256 一致。另一轮隔离测试验证了两张 PLC 变量表的导出。两轮测试的源夹具都保持不变，实体操作均为 0。

<img src="docs/images/native-v21-verification.png" alt="Workbench 原生 QA 回执显示编译零错误零警告、两个程序块、两张变量表和零实体操作" width="100%" />

<sub>原生 QA 回执的字段截图。Openness 工作进程在无界面模式运行。公开演示无需原生桥接程序。</sub>

[复验范围](docs/validation.md#native-v21-re-run) · [脱敏 JSON 回执](docs/evidence/v21-offline-2026-12-04.json)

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
