# Getting started

Use Node.js 24.15 or later on a desktop. From the project root, run `node demo/graph.mjs`, `node demo/ladder.mjs` or `node demo/mcp.mjs`. These three commands require no npm install. The MCP example uses an OS-assigned loopback port and closes its server before exiting. A paid model, Portal installation and physical hardware are unnecessary for the core demonstrations.

| Demo | Expected result |
| --- | --- |
| Graph | `OBSERVED` lamp coil, `INFERRED` HMI-to-PLC edge, `UNKNOWN` trend and evidence paths expressing where each fact came from. Match the `contentHash` against the corresponding [input XML](../workbench/fixtures/tutor-project/synthetic/). |
| Ladder | OR differs on `01` and `10`. The first difference is `01`, expected 0 and actual 1. The corrected series-contact case matches all four rows. |
| MCP | `initialize`, `notifications/initialized` and `tools/list`, followed by a catalog hash and unknown Portal binding. |

For the browser exercise, open `workbench/standalone/tt-diff-01.html` from a local checkout in Chrome or Edge. Select **AND 对 OR** in the example menu, press **载入示例** (load example) and **比较真值表** (compare). Select **AND 对 AND** and repeat to check the corrected case. **无效行** exercises the invalid-input result.

## Hardware selection

```sh
npm ci --prefix selector --ignore-scripts --no-audit --no-fund
node selector/demo.mjs
npm test
```

The Selector advertises its output directory on stdout. It writes `synthetic-input.xlsx`, `selector.sqlite3` and `selector-validation.xlsx`. To choose the destination, pass a new directory inside an existing parent, for example `node selector/demo.mjs demo-output`. The demo preserves the input cells and links BOM lines to product IDs. The baseline passes, six points exceed the four-channel module, and conflicting channel-count evidence produces UNKNOWN. Open the result workbook and inspect 工程检查 (checks), 产品依据 (product evidence) and 原始导入 (original import). The XLSX facility is demonstrated with the bundled synthetic inputs.

## Optional local native discovery

Use Windows, a separately installed and appropriately licensed TIA Portal/STEP 7 and Openness installation matching the bridge version, and an independently authorized compatible MCP bridge. The development baseline worked with V16, V20 and V21 paths of differing scope. The test evidence for this release uses a synthetic bridge. The historical V21 export route is a separate native adapter. See [Siemens TIA documentation](https://docs.tia.siemens.cloud/) and [the release limitations](limitations.md).

With your own bridge already running as a trusted loopback server and its key set in `TIA_DEMO_MCP_KEY` through your local environment, run `node scripts/discover-native.mjs http://127.0.0.1:8765/mcp`, substituting your actual port. The command sends only MCP discovery methods and expects JSON discovery replies. Use a numeric loopback address. It reports a catalog hash and leaves Portal binding unknown. Use the offline examples when the required software or authorization is unavailable.
