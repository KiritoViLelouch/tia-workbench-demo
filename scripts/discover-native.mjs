import {discoverHttp} from '../engineering-agent/adapters/tia/discovery.mjs';

try {
  const [endpoint, ...extra] = process.argv.slice(2);
  if (!endpoint || extra.length) throw new Error('Pass one explicit numeric loopback HTTP /mcp URL.');
  const receipt = await discoverHttp({endpoint, apiKey: process.env.TIA_DEMO_MCP_KEY});
  console.log(JSON.stringify({
    protocolVersion: receipt.protocolVersion,
    toolCount: receipt.count,
    catalogSha256: receipt.catalogSha256,
    portalBinding: receipt.portalBinding,
  }, null, 2));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
