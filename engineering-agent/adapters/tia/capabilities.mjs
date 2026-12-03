import {canonical,digest} from '../../contracts/task.mjs';
const policy = Object.freeze({
  Bootstrap: {effects:['pure'], touchesPortal:false},
  FindTools: {effects:['pure'], touchesPortal:false},
  GetAuthoringGuide: {effects:['pure'], touchesPortal:false},
  ProbeSimulationCapability: {effects:['pure'], touchesPortal:false},
  GetState: {effects:['snapshot-read'], touchesPortal:true},
  GetProjectTree: {effects:['snapshot-read','session-change'], touchesPortal:true},
  GetSoftwareTree: {effects:['snapshot-read','session-change'], touchesPortal:true},
  GetBlocksWithHierarchy: {effects:['snapshot-read','session-change'], touchesPortal:true},
  AnalyzeBlockImpact: {effects:['snapshot-read','session-change'], touchesPortal:true},
  ExportBlocksAsDocuments: {effects:['filesystem-write','session-change'], touchesPortal:true},
  ImportFromDocuments: {effects:['project-write','session-change'], touchesPortal:true},
  CompileAndDiagnosePlc: {effects:['project-write','session-change'], touchesPortal:true},
  SaveProject: {effects:['project-write'], touchesPortal:true},
});
export function makeCatalog({route, serverVersion, executableSha256=null, tools}) {
  if (typeof route!=='string' || !route.trim() || typeof serverVersion!=='string' || !serverVersion.trim() || !Array.isArray(tools)) throw new Error('Catalog origin and tool list required');
  const indexed = new Map();
  for (const tool of tools) {
    if (typeof tool?.name !== 'string' || !tool.name || indexed.has(tool.name) || !tool.inputSchema || typeof tool.inputSchema !== 'object' || Array.isArray(tool.inputSchema)) throw new Error('Malformed or duplicate tool descriptor');
    const inputSchema = JSON.parse(canonical(tool.inputSchema));
    indexed.set(tool.name,{name:tool.name,inputSchema,inputSchemaDigest:digest(inputSchema)});
  }
  const origin={route,serverVersion,executableSha256};
  return {
    origin:{...origin}, size:indexed.size,
    lookup(name) {
      const recognised = typeof name==='string' && Object.hasOwn(policy,name);
      const descriptor = indexed.get(name);
      if (!descriptor || !recognised) return {name,state:'unknown',effectPolicy:null,descriptor:descriptor ? structuredClone(descriptor) : null,origin:{...origin}};
      return {name,state:'advertised',effectPolicy:structuredClone(policy[name]),descriptor:structuredClone(descriptor),origin:{...origin}};
    }
  };
}
export function admitDiscoveryTool(catalog, name, expectedSchemaDigest) {
  const result = catalog.lookup(name);
  if (result.state!=='advertised') return {allowed:false,reason:'unknown-capability'};
  if (result.descriptor.inputSchemaDigest!==expectedSchemaDigest) return {allowed:false,reason:'schema-drift'};
  if (result.effectPolicy.touchesPortal || result.effectPolicy.effects.some(effect=>effect!=='pure')) return {allowed:false,reason:'portal-coordination-required'};
  return {allowed:true,result};
}
