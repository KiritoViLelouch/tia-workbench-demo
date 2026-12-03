# Capabilities and evidence

| Capability | Candidate status | Evidence |
| --- | --- | --- |
| Evidence graph of selected LAD, PLC, HMI and projected PID structures | Offline verified on synthetic data | Graph demo and graph tests for typed links, duplicate declarations, missing edges, byte limits and provenance fingerprints |
| First counterexample over complete 1–10-input truth tables | Offline verified | Ladder demo and comparator tests for ordering, 1,024 rows, duplicate fields and invalid data |
| Local MCP discovery and bounded diagnostics | Synthetic transport verification | Loopback demo and adapter tests for pagination, identity pins, malformed replies and interrupted delivery |
| Exact project index and diagnostic gate | Offline verified with fixture inputs | Tests for identity and branch ambiguity, output overlap, incomplete diagnostics and inconsistent counts |
| Selector import, evidence, SQLite and XLSX traceability | Offline verified on synthetic data | Selector demo reopens SQLite and re-reads exported Excel cells, quantities, diagnostic rows and conflicting evidence |
| Native V21 bulk block and tag exports | Historical scope only | Two original receipt identifiers and findings in [validation](validation.md) |
| Windows/TIA bridge discovery against a user-supplied backend | Optional and unverified on this candidate | See [native prerequisites](getting-started.md#optional-local-native-discovery) |
| Native write, save/reopen, PLC simulation, physical equipment and model-driven sessions | Outside this candidate | [Limitations](limitations.md) |
