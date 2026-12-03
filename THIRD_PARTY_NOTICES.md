# Third-party notices

## Upstream implementations in the development history

The development project uses the V20 bridge from [1748477582 / TIA Portal Openness MCP](https://github.com/1748477582/tia-portal-openness-mcp/tree/8e7ca425d5d257132ac8cd5ed9cbc318a7c340e2) and carries a distribution by [bulaofen0036-coder](https://github.com/bulaofen0036-coder/TIA_Portal_Openness_MCP/tree/70764a118bc74eb11adc39e0936d0181882acfa3). The development Workbench adapted 工控玩家小马’s [V21 MCP 2.3.0](https://gitee.com/madi520/tia-21-mcp/tree/712aac1b580809f395ddc812e42ad380ef629e12) for local knowledge and policy utilities and a LAD vocabulary and renderer. These historical upstream implementations are under MIT for their own source. Their binaries, source ports, templates, SDKs and underlying product data are outside this candidate. The release distributes the development project’s separate discovery client.

## Third-party dependencies

The Selector installs [ExcelJS 4.4.0](https://github.com/exceljs/exceljs/tree/v4.4.0) under MIT, with a locked dependency graph. This release pins `uuid` and `unzipper` under ExcelJS. The [dependency inventory and license texts](licenses/npm-NOTICES.txt) accompany the lockfile. Node.js and its bundled SQLite runtime are host prerequisites.

## Research and design references

- Engineering architecture research included [asckye’s Automation Engineering Workbench](https://github.com/asckye/automation-engineering-workbench), [Sparkz400’s TIA MCP](https://github.com/Sparkz400/TIA_MCP/commit/72a14753437989d6c653799858f49bf1a48709f0) and [Czarnak’s TIA Portal MCP](https://github.com/Czarnak/tia-portal-mcp/releases/tag/v4.5.0).
- Product research included [Siemens Eigen Engineering Agent](https://www.siemens.com/en-us/products/tia-portal/eigen-engineering-agent/), [Hubwiz TiaLink](https://tia.hubwiz.com/tia-link) and its [public documentation repository](https://github.com/tia-forge/tialink), [TIA Forge](https://tia.hubwiz.com/tia-forge) and [Learn-LAD](https://tia.hubwiz.com/learn-lad/). The examples here use project-authored synthetic data.
- [Hermes Agent](https://hermes-agent.nousresearch.com/) was used for development coordination. The candidate runs independently.

## Technical documentation

Engineering references include [Siemens TIA Portal and Openness documentation](https://docs.tia.siemens.cloud/), [S7-PLCSIM product documentation](https://docs.tia.siemens.cloud/r/simatic_s7_1500_et_200mp_manual_collection_enus_21/comprehensive-information/cpu-function-manuals/s7-plcsim-advanced/product-overview/s7-plcsim-products), the [PLCSIM Advanced V8 function manual](https://support.industry.siemens.com/cs/attachments/109997788/s7-plcsim_advanced_function_manual_en-US_en-US.pdf), [Siemens SCE educational resources](https://www.siemens.com/en-us/content/sce-educational-institutions/documents/) and the [MCP specification](https://modelcontextprotocol.io/specification/2025-06-18). Siemens product names are used to identify supported formats, environment requirements and research references.

## AI-assisted development

AI coding tools supported investigation, implementation, tests, reviews and documentation. See [Contributions](CONTRIBUTIONS.md) for the project owner’s role.
