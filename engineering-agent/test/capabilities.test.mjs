import {test} from 'node:test';
import assert from 'node:assert/strict';
import {admitDiscoveryTool,makeCatalog} from '../adapters/tia/capabilities.mjs';
const names=['Bootstrap','GetSoftwareTree','GetSomethingUnregistered'];
const tools=names.map(name=>({name,inputSchema:{type:'object',properties:{}}}));
test('catalog does not infer side effects, and Portal reads need coordination',()=>{
  const catalog=makeCatalog({route:'fixture',serverVersion:'test',tools});
  assert.equal(catalog.size,3);
  assert.equal(catalog.lookup('Bootstrap').state,'advertised');
  const schema=catalog.lookup('Bootstrap').descriptor.inputSchemaDigest;
  assert.equal(admitDiscoveryTool(catalog,'Bootstrap',schema).allowed,true);
  assert.equal(admitDiscoveryTool(catalog,'Bootstrap','different').reason,'schema-drift');
  assert.equal(admitDiscoveryTool(catalog,'GetSoftwareTree',schema).reason,'portal-coordination-required');
  assert.equal(admitDiscoveryTool(catalog,'GetSomethingUnregistered',schema).reason,'unknown-capability');
  assert.throws(()=>makeCatalog({route:'fixture',serverVersion:'test',tools:[tools[0],tools[0]]}),/duplicate/);
});
