# Provenance

This distribution is extracted from [TIA Workbench development commit `fad533b`](https://github.com/KiritoViLelouch/tia-workbench/commit/fad533b56fede2df6e97d4434e2ca7dbef75d180). Development history remains in the source repository. The distribution has a fresh Git root and an explicit release allowlist. The [source map](source-map.json) records original and migrated file paths and SHA-256 values.

| Release path | Source path at the pinned commit | Adaptation |
| --- | --- | --- |
| `workbench/lib/tutor-project-*` and synthetic project XML | `tia-agent-stack/workbench/` with the same relative paths | Extraction. The regression suite excludes archived native fixtures. |
| `workbench/standalone/tt-diff-01.html`, `workbench/fixtures/tt-diff/` | Same paths under `tia-agent-stack/` | Extraction. The standalone regression excludes Tutor host integration checks. |
| `engineering-agent/adapters/tia/`, `contracts/`, selected `project-index/` and tests | Same paths under `tia-agent-stack/` | Extraction. Native write and simulator paths stay in development. |
| `selector/lib/`, manifest, lock and tests | Same paths under `tia-agent-stack/` | Standalone CLI packaging, synthetic replacement workbook rows, and explicit overrides for `uuid 11.1.1` and `unzipper 0.12.3`. The shared catalog is extracted from the existing synthetic engine test. |
| `demo/`, `selector/demo.mjs`, `scripts/`, root package and public docs | Release-authored | Minimal entry points, release documentation and recorded evidence. |

The development repository includes a bulaofen0036-coder bridge distribution and adaptations of 工控玩家小马’s Gitee V21 MCP project. Neither native bundle nor either V21 source port is in the allowlist. The discovery client follows the local project’s bridge contract and uses no upstream runtime package. See [notices and research references](../THIRD_PARTY_NOTICES.md).
