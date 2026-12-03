# TIA Workbench

**English** · [简体中文](README.zh-CN.md)

**A local engineering workbench for tracing PLC findings back to source artifacts and reproducible checks.** Given a PLC/HMI export, a logic expectation, or a bill of materials, the workbench can show what it observed, what it inferred, and where the evidence runs out.

The public preview runs four independent demos on synthetic data. The core runs on Node.js 24.15+ and a browser, with no TIA Portal installation, model API, or PLC hardware required.

## Architecture

```mermaid
flowchart LR
    XML["PLC and HMI exports"] --> Graph["Evidence graph"] --> Trace["Typed relations, source locators, gaps"]
    Logic["Boolean spec and candidate"] --> Compare["Truth-table comparator"] --> Diff["First counterexample"]
    Book["XLSX, product claims, requirements"] --> Select["Selector rules"] --> Audit["SQLite and XLSX audit"]
    Bridge["Loopback MCP endpoint"] --> Discover["Discovery client"] --> Receipt["Catalog fingerprint"]
    DTO["Project snapshot and compiler reports"] --> Evaluate["Project index and compile gate"] --> Verdict["Scope and diagnostic findings"]
```

Each row has its own input contract and result. The MCP demo captures a tool catalog, and the project index and compile gate process separately supplied artifacts. [Architecture notes](docs/architecture.md) · [Capability matrix](docs/capabilities.md)

## How the checks work

### Evidence graph

The graph reads supported structures from bounded PLC/HMI export files and emits typed nodes, relations, and unresolved gaps. An evidence record carries an artifact ID, a source object path, a result locator, and the source content's SHA-256. Relations link back to the records that support them. The graph fingerprint identifies the input set independently of upload order.

In the demo, a coil for `VirtualDemo.LampCommand` is **OBSERVED** in the PLC export. The `ClassicRun → StartRequest` relationship is **INFERRED** from HMI and PLC records. `UnverifiedTrend` stays **UNKNOWN** because its PLC symbol cannot be resolved. [Graph implementation](workbench/lib/tutor-project-graph.mjs) · [Synthetic exports](workbench/fixtures/tutor-project/synthetic/)

### Ladder counterexamples

The comparator checks two complete single-output Boolean tables over **1–10 named inputs**. It aligns rows by input bit pattern, reports the number of disagreements, and returns the first counterexample in deterministic order. Invalid or duplicate assignments fail validation before comparison.

For an AND specification and an OR candidate, the first disagreement is `01`, with expected output `0` and actual output `1`. The corrected series-contact case matches all four rows. [CLI demo](demo/ladder.mjs) · [Standalone comparator](workbench/standalone/tt-diff-01.html)

![The offline truth-table comparator shows the first mismatch at input 01](docs/images/truth-table-mismatch.png)

### MCP discovery and engineering evidence

The [MCP client](engineering-agent/adapters/tia/discovery.mjs) accepts a numeric loopback HTTP endpoint and rejects redirects. It sends `initialize`, `notifications/initialized`, and paginated `tools/list`, then hashes the sorted tool descriptors. The demo uses a disposable synthetic server. Discovery leaves Portal binding `unknown` and sends no tool invocation.

The [project index](engineering-agent/project-index/index.mjs) resolves objects from a supplied, frozen snapshot by project identity and exact path. Missing coverage and ambiguous matches stay visible. The [compile gate](engineering-agent/project-index/compile-diagnostics.mjs) checks the target context and diagnostic coverage before accepting a clean result. Blocking diagnostics fail the gate. With incomplete evidence, the gate cannot establish a pass.

### Hardware selection

The [Selector](selector/lib/engine.mjs) ties BOM lines to product IDs while retaining the original worksheet cells. It evaluates product attributes from verified evidence, records conflicts with their evidence IDs, and aggregates mandatory checks. A mandatory failure yields `FAIL`. With no failure, an unresolved mandatory check yields `UNKNOWN`. When every mandatory check passes, the result is `PASS`.

The demo tests a valid synthetic configuration, a six-point requirement against a four-channel module, and conflicting claims about the channel count. It reopens the SQLite database and reads back the exported workbook to verify source cells, quantities, check rows, and evidence IDs. [Selector demo](selector/demo.mjs) · [Workbook output guide](docs/getting-started.md#hardware-selection)

## Run it locally

```sh
git clone https://github.com/KiritoViLelouch/tia-workbench-demo.git
cd tia-workbench-demo
node demo/graph.mjs
node demo/ladder.mjs
node demo/mcp.mjs
```

Install the locked dependencies for Selector and the full test suite. On Windows PowerShell, use `npm.cmd` if the PowerShell shim is blocked.

```sh
npm ci --prefix selector --ignore-scripts --no-audit --no-fund
node selector/demo.mjs
npm test
```

Open `workbench/standalone/tt-diff-01.html` from your local checkout to use the comparator in a browser. The Selector command prints the directory containing `synthetic-input.xlsx`, `selector.sqlite3`, and `selector-validation.xlsx`. [Full walkthrough](docs/getting-started.md)

## Verification and scope

- **Public preview.** The clean release checkout passed 123 tests with the optional Chrome check enabled. Hosted offline CI passed on Windows and Ubuntu. [Validation record](docs/validation.md) · [GitHub Actions](https://github.com/KiritoViLelouch/tia-workbench-demo/actions/workflows/offline.yml)
- **Historical native evidence.** The validation record contains separate V21 receipts for bulk block and tag exports and a LAD import/compile/readback receipt. The import receipt explicitly records `saved: false` and `downloaded: false`. [Receipt scope](docs/validation.md#historical-native-observations)
- **Execution boundary.** The public distribution contains no native bridge, engineering write path, simulation, or physical validation workflow. An authorized local bridge can be used for optional catalog discovery. [Native discovery prerequisites](docs/getting-started.md#optional-local-native-discovery) · [Limitations](docs/limitations.md) · [Roadmap](docs/roadmap.md)

## Source and license

This preview is extracted from TIA Workbench development commit `fad533b`. The source map records SHA-256 values and file origins. Project-owned code, documentation, and synthetic samples are available under MIT. Third-party materials retain their respective terms. [Provenance](docs/provenance.md) · [Source map](docs/source-map.json) · [Contributions](CONTRIBUTIONS.md) · [MIT license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md)

TIA Workbench is an independent research project and is not affiliated with or endorsed by Siemens.
