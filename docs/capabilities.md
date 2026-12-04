# Capabilities and evidence

[English README](../README.md#capability-checklist) · [简体中文](../README.zh-CN.md#能力清单)

## Public preview

| Capability | Inputs and results | Reproduction |
| --- | --- | --- |
| PLC, LAD, HMI, and projected PID evidence graph | Builds typed objects and relations from supported records. Observations, inferred links, and unresolved references remain distinguishable. Evidence includes artifact identity, source object path, result locator, and content SHA-256. The graph fingerprint is stable across input ordering. | [Graph demo](../demo/graph.mjs) · [Graph tests](../workbench/test/tutor-project-graph.test.mjs) |
| Boolean ladder comparison | Aligns two complete, single-output truth tables with 1–10 inputs. Validates assignments and reports the mismatch count and first counterexample in a fixed order. Supports JSON input in the standalone page. | [Ladder demo](../demo/ladder.mjs) · [Browser exercise](../workbench/standalone/tt-diff-01.html) · [Comparator tests](../workbench/test/tt-diff-01.test.mjs) |
| Loopback catalog discovery and bounded adapter diagnostics | Initializes a numeric loopback HTTP peer, enumerates paginated tool descriptors, and fingerprints the catalog. Discovery invokes no tools. Separate adapter tests exercise tool allowlists, identity pins, response checks, and interrupted delivery with fixture transports. The native discovery script is provided for separately installed bridges. Interoperability with an external bridge was outside the public candidate run. | [MCP demo](../demo/mcp.mjs) · [Adapter tests](../engineering-agent/test/) · [Optional bridge prerequisites](getting-started.md#optional-local-native-discovery) |
| Project snapshot index and diagnostic gate | Resolves supplied records by project identity and exact path, traces calls and output writes, and distinguishes incomplete snapshots from definite conflicts. Checks the target, coverage, and blocking findings in supplied compiler diagnostics. | [Index tests](../engineering-agent/test/project-index.test.mjs) · [Gate tests](../engineering-agent/test/compile-diagnostics.test.mjs) |
| Task contracts and adapter results | Validates versioned task contracts and candidate observations. Normalizes JSON-RPC and MCP replies with delivery status, result classification, and credential redaction. | [Task contract library](../engineering-agent/contracts/task.mjs) · [Result tests](../engineering-agent/test/result.test.mjs) |
| Hardware selection and BOM verification | The synthetic scenario imports XLSX cells with source coordinates, evaluates requirements against evidence with `PASS`, `FAIL`, and `UNKNOWN`, persists results in SQLite, and verifies XLSX export by reading it back. The sample includes conflicting manufacturer attributes and insufficient channel counts. | [Selector demo](../selector/demo.mjs) · [Selector tests](../selector/test/) |

## Development Workbench on TIA Portal

Native checks apply to selected operations on isolated V21.0 working copies. The full Workbench also has separate V16 and V20 bridge routes. Operations depend on the selected backend and version. The public preview contains no Openness runtime.

| Capability | Development scope and evidence |
| --- | --- |
| Project lifecycle | Controlled project creation and opening, save, archive, reopen, readback, disconnect, and Save As to a fresh destination. Earlier V21 sample. Save and reopen were also exercised in the 2026-12-04 export runs. |
| PLC program authoring | Prepare a selected LAD FB for review, import and compile it, and read back the resulting structure. Earlier samples include selected English/Chinese block text, block groups, SCL external sources, single-object import/export for supported block, UDT, and tag-table formats, selected block backup and FC restoration, and distinct PLC-software and station compile diagnostics. The December run imported one synthetic LAD block and compiled the PLC software. |
| Program block and PLC tag-table batch export | Selected names and bounded-all XML export. Separate 2026-12-04 native runs on build `2100.0.121.1` verified two blocks and two tag tables, with SHA-256 checks and source fixtures unchanged. The software compile in the block run reported zero errors and warnings. An attempt to reuse a block output folder was refused. |
| PLC inventory and diagnostics | PLC and device inventory, selected call-chain and cross-reference inspection, hardware property enumeration, read-only CPU/HSC setting inspection, and offline watch-table import/export. V21 samples cover artifacts and configurations. Live values are outside this evidence. |
| Hardware and CAx | Selected station export/re-import through CAx/AutomationML, exact part-number placement from a device template, and scoped configuration readback. Accepted module-description refresh behavior is limited to a preview. |
| Libraries and localization | Create and instantiate selected project-library PLC master copies, create and inspect a global library, and round-trip selected bilingual project texts through a workbook. The V21 translation sample edited one target string and checked source-language text after reopening. |

[Validation and run boundaries](validation.md) · [Sanitized 2026-12-04 receipt](evidence/v21-offline-2026-12-04.json)

## Development applications and engineering prototype

| Capability | Development scope |
| --- | --- |
| Engineering chat, control, and history | Natural-language tool discovery and execution, result cards, an execution timeline, backend-enforced read/edit mode, confirmations for sensitive operations, cancellation and outcome checks, searchable local session history, and context summaries with retrieval of original records. |
| Local references and engineering files | A selected local knowledge base with status, listing, search, and reading under sharing controls. Configurable report templates and programming preferences. Session-scoped file inventory, paged reads and SHA-256, derived files and diffs, read-only AML, and limited SimaticML comment edits that preserve program logic and initial values. |
| PLC Tutor | C00–C03 foundations, prediction, worked examples, guided rebuilding, independent variations with hidden answers, and later review. Nine standalone browser exercises cover Boolean logic and scan sequences, including rising edges and latching. Project learning uses selected export snapshots, including a limited archived V20 LAD example, and reports `MATCH`, `MISMATCH`, or `UNKNOWN` for supported structures. HMI and PID examples can use synthetic or projected evidence. A separate V21 ladder rebuilding lesson grades exercises offline and produces candidate code for manual review. Optional model explanations run without engineering tools. |
| Full Selector | I/O and spare sizing, signal-chain and product requirements, source and attribute review, rule-based comparisons with ranking reasons, editable BOMs and rechecking, snapshots, scoped feedback, local backup, and workbook export. AI can explain findings and draft requirements for review. Rule results follow the reviewed evidence and do not depend on the model. |
| Model providers | Shared profiles with independent application selections for OpenAI-compatible Chat Completions and Responses, Anthropic Messages, and Gemini GenerateContent. Connection checks, model catalogs, streaming and cancellation are available in development. External inference can receive selected context when configured. |
| Engineering delivery and isolated simulation research | The prototype tracks versioned task contracts, staged project identities, operation journals, compiler and readback evidence, and delivery bundles. It includes PLCSIM Advanced adapters for isolated virtual instances and bounded I/O sequences, plus offline trace checks. End-to-end autonomous project delivery and simulator behavior are outside the public validation. |

The release evidence covers portable offline workflows and selected native project operations. Block and tag-table batch results apply to the recorded XML export modes. [Limitations](limitations.md) · [Roadmap](roadmap.md)
