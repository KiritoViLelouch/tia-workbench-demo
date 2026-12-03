# Architecture

The candidate retains the development component layout and adds independent demo drivers. Each driver imports existing logic through its modules.

| Component | Input | Output and side effects |
| --- | --- | --- |
| `workbench/lib/tutor-project-graph*` | Bounded UTF-8 engineering exports supplied as text | Typed nodes, directed relationships, evidence and gaps. SHA-256 records content and a fingerprint identifies the input snapshot. |
| `workbench/standalone/tt-diff-01.html` | Two complete single-output Boolean tables, with 1–10 ordered inputs | One deterministic comparison with first difference or an invalid-input result. The interface runs from disk. |
| `engineering-agent/adapters/tia` | Explicit loopback MCP endpoint | JSON-RPC discovery and schema digest. The library includes narrowly pinned diagnostics. The demo and optional CLI use discovery only. |
| `engineering-agent/project-index` | Frozen project DTO or supplied diagnostic payload | Exact object resolution, snapshot digest and evidence coverage, or diagnostic comparison and gate state. |
| `selector/lib` | Workbook bytes, product claims, requirements and synthetic evidence | Retained cells and links, deterministic validation checks, SQLite and an export workbook. |

The graph links evidence IDs to original document records through locators, versions and content hashes. Observed facts come from literal declarations or structural records. An inferred edge requires a supported rule with explicit scope. Missing, ambiguous or incomplete evidence produces an unknown gap. The Selector uses attribute-specific evidence and distinguishes a row-level issue from the aggregate status of mandatory checks.
