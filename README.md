# TIA Workbench

**An evidence-grounded industrial AI engineering research prototype.** This curated distribution of [TIA Workbench](https://github.com/KiritoViLelouch/tia-workbench) provides four small demonstrations you can run on a laptop.

## Engineering problem

Automation work crosses PLC project exports, spreadsheets and tool interfaces. A useful assistant must show which source supports a finding, where information is missing, and what a proposed change would need to pass before it can be trusted.

## Current prototype

| Run | What you can inspect |
| --- | --- |
| `npm run demo:graph` | Typed PLC and HMI entities, a source-linked inference, an unresolved reference and the input snapshot fingerprint |
| `npm run demo:ladder` | The first counterexample for an AND/OR mix-up, followed by a matching corrected table |
| `npm run demo:mcp` | An actual MCP handshake and tool discovery request against a disposable synthetic endpoint |
| `npm run demo:selector` | XLSX import, SQLite persistence, BOM results and an audit workbook verified by readback |

The engineering module also indexes frozen project DTOs and evaluates structured compile diagnostics against a baseline. See the [capability matrix](docs/capabilities.md) for test coverage and native evidence.

## Architecture

```mermaid
flowchart LR
  A["Synthetic PLC / HMI exports"] --> B["Evidence graph"]
  C["Expected / candidate truth tables"] --> D["Comparator and counterexample"]
  E["Synthetic spreadsheet and catalog"] --> F["Selector validation"]
  F --> G["SQLite and traceable XLSX"]
  H["Loopback MCP endpoint"] --> I["Discovery receipt"]
  J["Supplied project DTOs and diagnostics"] --> K["Project index and compile gate"]
```

The [architecture notes](docs/architecture.md) describe the inputs and side effects. The demonstrations run independently.

## Quick start

Install Node.js **24.15 or later**. The first three demos need only Node. To run Selector and the full suite, install its locked npm dependencies.

```sh
npm ci --prefix selector --ignore-scripts --no-audit --no-fund
npm run demo:graph
npm run demo:ladder
npm run demo:mcp
npm run demo:selector
npm test
```

In Windows PowerShell, use `npm.cmd` if the shell chooses the PowerShell shim. See [getting started](docs/getting-started.md) for expected results and the SQLite/XLSX output location.

## Demonstration workflow

Start with the graph. Trace the lamp coil to its XML evidence, then follow the inferred HMI relationship and inspect the unresolved trend. Next run the standalone [truth-table exercise](workbench/standalone/tt-diff-01.html) in a browser, or run its CLI equivalent. Compare AND with OR, inspect input `01` and compare again after replacing the parallel contacts with series contacts in the supplied candidate.

![Offline truth table showing the first counterexample at input 01](docs/images/truth-table-mismatch.png)

## Verification and evidence

The [validation record](docs/validation.md) documents the candidate runs and two historical V21 export receipts. Catalog discovery, compile diagnostics, reopening an engineering copy, simulated behavior and physical validation have separate evidence requirements.

## Limitations and roadmap

This preview covers offline analysis and local MCP discovery. Native PLC engineering, writes and simulation stay in development. The [limitations](docs/limitations.md) and [roadmap](docs/roadmap.md) describe the scope and next verification milestones.

## Upstream projects and acknowledgements

See [third-party notices](THIRD_PARTY_NOTICES.md) for dependencies, historical upstream foundations and research references. [Provenance](docs/provenance.md) ties the extracted code to the development commit. [Contributions](CONTRIBUTIONS.md) describes project ownership and AI-assisted development.

## Licensing

Project-owned code, documentation and synthetic samples are available under the [MIT License](LICENSE). Third-party materials retain their respective terms, listed in the [third-party notices](THIRD_PARTY_NOTICES.md).

## Independence

TIA Workbench is an independent research project and is not affiliated with or endorsed by Siemens.
