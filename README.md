<div align="center">

# TIA Workbench

**An engineering workbench for understanding and verifying TIA Portal projects.**

Trace signals from HMI controls to PLC logic, inspect project evidence and compiler diagnostics, and verify hardware selection against source records. The public preview runs offline and includes receipts from the development Workbench’s native V21 verification.

[![Offline CI](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml/badge.svg?branch=main)](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml)
[![Node.js 24.15+](https://img.shields.io/badge/Node.js-24.15%2B-0f766e)](#quick-start)
[![License: MIT](https://img.shields.io/badge/license-MIT-5b6877)](LICENSE)

**English** · [简体中文](README.zh-CN.md)<br />
[Quick start](#quick-start) · [Capability checklist](#capability-checklist) · [Engineering workflows](#engineering-workflows) · [V21 verification](#native-v21-verification)

</div>

<img src="docs/images/workbench-project-overview.png" alt="Workbench project overview showing ladder logic, PID, HMI, hardware and networks, and data blocks, with a signal trace from an HMI control to PLC logic" width="100%" />

<sub>The development Workbench maps program structures and signal relationships from a synthetic PLC/HMI export. Each link identifies what was observed or inferred from the source material.</sub>

## Quick start

Use Node.js 24.15 or newer. These three demos run after cloning, without installing any dependencies.

```sh
git clone https://github.com/KiritoViLelouch/tia-workbench-demo.git
cd tia-workbench-demo
node demo/graph.mjs
node demo/ladder.mjs
node demo/mcp.mjs
```

Install the locked Selector dependencies to run the BOM workflow and the test suite. In Windows PowerShell, use `npm.cmd` if the npm script shim is blocked.

```sh
npm ci --prefix selector --ignore-scripts --no-audit --no-fund
node selector/demo.mjs
npm test
```

You can also open `workbench/standalone/tt-diff-01.html` from the local checkout in a browser. All four demos use synthetic inputs and run without TIA Portal, model APIs, or PLC hardware. [Full walkthrough](docs/getting-started.md)

## Capability checklist

The **public preview** runs the following checks with synthetic inputs or supplied artifacts. **V21 re-run** refers to the isolated native QA runs documented below. **V21 sample** refers to earlier, narrowly scoped native checks in the development Workbench. **Development** identifies features of the full stack or the engineering prototype outside this download.

### Run from this repository

| Capability | What you can check |
| --- | --- |
| Project evidence graph | Parse supported PLC, HMI, LAD, and projected PID records. Trace HMI-to-PLC links, distinguish observed, inferred, and unresolved relationships, and inspect source pointers and SHA-256 fingerprints. |
| Ladder truth-table comparison | Compare complete Boolean truth tables with 1–10 inputs, count mismatches, and identify the first counterexample. CLI and standalone browser examples are included. |
| Local MCP catalog | Discover a bridge at a numeric loopback address, paginate its tool catalog, and fingerprint the tool descriptors. The demo uses a fixture and only reads the catalog. |
| Project indexing and diagnostic checks | Look up objects by project identity and exact path, trace calls and output writes in a supplied snapshot, and check supplied compiler diagnostics. Libraries are included for task-contract validation and bounded adapter diagnostics. |
| Hardware selection and BOM verification | Run the synthetic XLSX workflow, retain source cells, evaluate evidence as `PASS`, `FAIL`, or `UNKNOWN`, reopen the SQLite records, and export and verify an XLSX report. |

### Full development Workbench

| Capability | What the full stack covers | Evidence |
| --- | --- | --- |
| Engineering agent and sessions | Turn a natural-language request into tool calls, review parameters, outputs, and the execution timeline, use read/edit modes and confirmation for sensitive operations, search session history, and check uncertain outcomes before retrying. | Development |
| TIA version routing and project lifecycle | Separate V16, V20, and V21 backends. On V21 working copies, create, save, reopen, archive, and use Save As to a new destination. | V21 sample · save/reopen re-run |
| PLC code and compiler | Prepare, import, compile, and read back selected LAD blocks. Manage selected PLC blocks and groups, UDTs, tag tables, and SCL external sources, including backup and restore of selected blocks. Inspect compiler diagnostics, call chains, and cross-references. | V21 sample · LAD import and software compile re-run |
| Batch exports | Export named or bounded sets of program blocks and PLC tag tables as XML, with inventory and file hash checks. | V21 re-run |
| Station configuration and inspection | Inventory PLCs and devices, insert a selected device from a template by exact part number, exchange selected stations through CAx/AutomationML, and inspect hardware properties and HSC configuration. Round-trip offline watch-table definitions. | V21 sample |
| Reuse and localization | Save and instantiate selected PLC master copies from a project library, create and reopen a global library for inspection, and round-trip selected project text through a bilingual workbook. | V21 sample |
| Local knowledge and source review | Search selected reference material with sharing controls, apply report templates and programming preferences, and inspect or patch supported exported file copies with diffs and hashes. | Development |
| PLC Tutor | Work through C00–C03 foundations, predict and rebuild logic, practice Boolean logic and scan sequences with hidden answers and later review, and learn from selected export snapshots. Compare supported project structures as `MATCH`, `MISMATCH`, or `UNKNOWN`. | Development |
| Hardware Selector | Capture I/O and signal-chain needs, compare ranked candidates against reviewed manufacturer evidence, edit BOMs, recheck variants, and preserve snapshots and scoped feedback. Optional AI explains results and drafts requirements for review. | Development · offline CLI above |
| Model configuration | Select a model per app using OpenAI-compatible Chat Completions and Responses, Anthropic Messages, or Gemini GenerateContent. Test connections, list models, stream responses, and cancel requests. | Development |
| Engineering handoff and simulation | Record versioned task constraints, staged project identity, and tool outcomes. Assemble review evidence and exercise isolated simulation adapters and trace checks. | Development prototype · end-to-end autonomous delivery remains unverified |

The links below cover the offline release and the bounded native QA runs. [Detailed capability matrix](docs/capabilities.md) · [Native QA records](docs/validation.md) · [Roadmap](docs/roadmap.md)

## Engineering workflows

### Trace a PLC/HMI relationship

The graph turns supported export structures into typed nodes, relations, and gaps. Each evidence record has an artifact ID, source object path, result locator, and content SHA-256. A relation points back to its supporting records. The graph fingerprint identifies the input set independently of upload order.

<img src="docs/images/workbench-project-graph.png" alt="Workbench project map showing observed and inferred HMI-to-PLC links and the ClassicRun evidence drawer" width="100%" />

<sub>Development Workbench running the synthetic PLC/HMI case. The public demo prints the corresponding evidence as JSON.</sub>

| Result from `demo/graph.mjs` | Evidence |
| --- | --- |
| **OBSERVED** · `VirtualDemo.LampCommand` | The PLC export directly records the coil. |
| **INFERRED** · `ClassicRun → StartRequest` | The relationship is derived from matching HMI and PLC records. |
| **UNKNOWN** · `UnverifiedTrend` | The referenced PLC symbol cannot be resolved from the supplied data. |

[Graph implementation](workbench/lib/tutor-project-graph.mjs) · [Synthetic exports](workbench/fixtures/tutor-project/synthetic/)

### Find and resolve a ladder-logic mismatch

The comparator aligns two complete, single-output truth tables by input bit pattern. It supports 1–10 named inputs, rejects invalid or duplicate assignments, and returns the disagreement count and the first counterexample in a fixed order.

Run the comparison with the series-contact example shown below. Select **AND 对 AND**, then **载入示例** (load example) and **比较真值表** (compare). The corrected candidate matches all four rows.

<img src="docs/images/truth-table-match.png" alt="Offline logic check showing matches on all four rows for the series-contact example" width="100%" />

<sub>The corrected synthetic case in the offline comparator. <a href="demo/ladder.mjs">Run both cases from the command line</a>.</sub>

### Discover a bridge and inspect engineering evidence

The MCP client accepts a numeric loopback HTTP endpoint and rejects redirects. It performs the following exchange with a disposable synthetic server and hashes the sorted tool descriptors.

<img src="docs/images/mcp-discovery-output.png" alt="Captured MCP demo output listing initialize, initialized notification, tools/list, and an unknown Portal binding" width="100%" />

<sub>Actual CLI output displayed in a browser. The endpoint is a disposable local fixture.</sub>

The client sends `initialize`, `notifications/initialized`, and paginated `tools/list`. Discovery sends no tool invocation. The project index and compile gate take separate, supplied artifacts. The index resolves objects by project identity and exact path. The gate rejects blocking diagnostics and requires sufficient evidence about the target and diagnostic coverage before it can pass. [MCP client](engineering-agent/adapters/tia/discovery.mjs) · [Project index](engineering-agent/project-index/index.mjs) · [Compile gate](engineering-agent/project-index/compile-diagnostics.mjs)

### Check a BOM against its evidence

Selector links BOM rows to product IDs and retains the original worksheet cells. Rules evaluate attributes supported by verified evidence. Each check keeps its evidence IDs and unresolved inputs, including conflicting claims.

<img src="docs/images/selector-bom-review.png" alt="Running Selector UI showing four synthetic BOM rows, source sheet and row, and an unresolved signal-chain check" width="100%" />

<sub>Development Selector after importing the public demo's synthetic XLSX. It shows the original sheet and row alongside the review status. The public preview runs the rules and workbook export through the CLI.</sub>

| Demo case | Result |
| --- | --- |
| The synthetic configuration meets all mandatory rules | `PASS` |
| Six points are required and the module has four channels | `FAIL` |
| Channel-count evidence conflicts | `UNKNOWN` |

The demo writes the input workbook, a SQLite database, and a validation workbook. It reopens the database and reads the export back to verify source cells, quantities, rule results, and evidence IDs. [Selector demo](selector/demo.mjs) · [Workbook output guide](docs/getting-started.md#hardware-selection)

## Native V21 verification

The development Workbench was re-tested on installed TIA Portal V21 build `2100.0.121.1` on 2026-12-04. The software compile on an isolated QA working copy returned **0 errors and 0 warnings** after a synthetic block import. Two program blocks were exported after save and reopen. The explicit and bounded-all exports matched by SHA-256. A separate isolated run verified two PLC tag-table exports. The source fixtures remained unchanged and both runs recorded zero physical operations.

<img src="docs/images/native-v21-verification.png" alt="Native Workbench QA receipt showing zero compiler errors and warnings, two block exports, two tag-table exports, and zero physical operations" width="100%" />

<sub>Rendering of selected fields from the native QA receipt. The Openness worker ran without a Portal window. The public demo does not require the native bridge.</sub>

[Re-run scope](docs/validation.md#native-v21-re-run) · [Sanitized JSON receipt](docs/evidence/v21-offline-2026-12-04.json)

## Verification

| Scope | Evidence |
| --- | --- |
| Public offline preview | 123 tests in a clean local checkout with the optional Chrome assertion enabled. Hosted CI passed on Windows and Ubuntu. |
| Historical native TIA V21 | Separate receipts cover bulk program-block and tag-table exports. The LAD import, compile, and readback receipt records `saved: false` and `downloaded: false`. |
| Public execution boundary | The preview ships the offline tools and discovery client. Engineering writes, simulation, and physical PLC validation remain outside this preview. |

[Validation and receipt scope](docs/validation.md) · [Optional native discovery](docs/getting-started.md#optional-local-native-discovery) · [Limitations](docs/limitations.md)

## Project records

- [Architecture](docs/architecture.md) · [Capability matrix](docs/capabilities.md) · [Roadmap](docs/roadmap.md)
- [Contributions](CONTRIBUTIONS.md) · [Provenance](docs/provenance.md) · [File-level source map](docs/source-map.json)
- [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

This preview is derived from development commit `fad533b`. TIA Workbench is an independent research project and is not affiliated with or endorsed by Siemens.
