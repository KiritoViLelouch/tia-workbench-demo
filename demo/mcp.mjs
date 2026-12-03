import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {discoverHttp} from '../engineering-agent/adapters/tia/discovery.mjs';

const methods = [];
const server = createServer(async (request, response) => {
  // This endpoint deliberately exposes only the synthetic discovery transcript.
  try {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const {id, method} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    methods.push(method);
    if (method === 'notifications/initialized') {
      response.writeHead(202).end();
      return;
    }
    const result = {
      initialize: {
        protocolVersion: '2025-06-18',
        capabilities: {tools: {}},
        serverInfo: {name: 'Synthetic MCP endpoint', version: '1.0.0'},
      },
      'tools/list': {
        tools: [{name: 'SyntheticProjectSnapshot', inputSchema: {type: 'object'}}],
      },
    }[method];
    if (!result) {
      response.writeHead(405).end();
      return;
    }
    response.writeHead(200, {'Content-Type': 'application/json'});
    response.end(JSON.stringify({jsonrpc: '2.0', id, result}));
  } catch {
    response.writeHead(400).end();
  }
});

server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/mcp';
  const receipt = await discoverHttp({endpoint, apiKey: 'fixture-only'});
  assert.deepEqual(methods, ['initialize', 'notifications/initialized', 'tools/list']);
  assert.equal(receipt.portalBinding, 'unknown');
  console.log(JSON.stringify({
    source: 'synthetic_demo',
    methods,
    advertisedTools: receipt.descriptors.map(tool => tool.name),
    catalogSha256: receipt.catalogSha256,
    portalBinding: receipt.portalBinding,
  }, null, 2));
} finally {
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
}
