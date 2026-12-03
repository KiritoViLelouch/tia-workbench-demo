import assert from 'node:assert/strict';
import {mkdir, mkdtemp, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import ExcelJS from 'exceljs';
import {fixture} from './fixtures/synthetic-catalog.mjs';
import {evaluateCandidate} from './lib/engine.mjs';
import {exportWorkbook, parseWorkbook, sampleWorkbook} from './lib/excel.mjs';
import {Store} from './lib/store.mjs';

const {c, products, evidence} = fixture();
const rows = ['cpu', 'rtdA', 'sensor', 'psu'].map(id => {
  const product = products.find(item => item.id === id);
  return {
    description: product.model_name,
    model_text: product.model_name,
    article_number_text: product.article_number,
    quantity: id === 'sensor' ? 3 : 1,
  };
});
const workbook = await sampleWorkbook(rows);
const imported = await parseWorkbook(workbook, 'synthetic-input.xlsx');
const bom = imported.items.map((item, position) => ({
  ...item,
  id: 'training-bom-' + position,
  position,
  product_id: products.find(product => product.article_number === item.article_number_text).id,
}));
const channelClaim = evidence.find(record => record.product_id === 'rtdA' && record.attribute_path === 'specs.channels');
const conflict = {...channelClaim, id: 'synthetic-conflicting-channels', claimed_value: 8};
const results = {
  baseline: evaluateCandidate(c, bom, products, evidence),
  insufficientCapacity: evaluateCandidate({...c, requirements: {...c.requirements, points: 6}}, bom, products, evidence),
  conflictingEvidence: evaluateCandidate(c, bom, products, [...evidence, conflict]),
};
assert.deepEqual(Object.values(results).map(result => result.technical_status), ['PASS', 'FAIL', 'UNKNOWN']);

const [target, ...extra] = process.argv.slice(2);
if (extra.length) throw new Error('Pass at most one new output directory.');
const out = target ? resolve(target) : await mkdtemp(join(tmpdir(), 'tia-selector-demo-'));
if (target) await mkdir(out);
await writeFile(join(out, 'synthetic-input.xlsx'), workbook, {flag: 'wx'});

let store = new Store(out);
try {
  store.transaction(() => {
    store.save('cases', {...c, original_import_items: imported.items, case_status: 'under_review'});
    for (const product of products) store.save('products', product);
    for (const claim of [...evidence, conflict]) store.save('product_evidence', claim);
    for (const item of bom) store.save('bom_items', {...item, case_id: c.id});
    for (const [scenario, result] of Object.entries(results)) {
      for (const check of result.checks) store.save('checks', {
        ...check, case_id: c.id, check_code: scenario + '/' + check.check_code,
      });
    }
  });
} finally {
  store.close();
}
store = new Store(out);
try {
  const record = store.case(c.id);
  assert.deepEqual(record.original_bom_items, imported.items);
  assert.equal(record.bom_items[1].product_id, 'rtdA');
  const persistedEvidence = store.all('product_evidence');
  assert.ok(persistedEvidence.some(item => item.id === conflict.id));
  const exported = await exportWorkbook({...record, export_basis: 'Three synthetic validation scenarios'}, {
    evidence: persistedEvidence,
  });
  const readback = new ExcelJS.Workbook();
  await readback.xlsx.load(exported);
  assert.equal(readback.getWorksheet('原始导入').getCell('D3').value, 'TEST-RTD-A');
  assert.equal(readback.getWorksheet('物料清单').getCell('B4').value, 3);
  assert.ok(readback.getWorksheet('工程检查').getColumn(1).values.some(code => code?.startsWith('conflictingEvidence/')));
  assert.ok(readback.getWorksheet('产品依据').getColumn(1).values.includes(conflict.id));
  await writeFile(join(out, 'selector-validation.xlsx'), exported, {flag: 'wx'});
  console.log(JSON.stringify({
    dataset: 'synthetic_demo',
    outcomes: Object.fromEntries(Object.entries(results).map(([scenario, result]) => [scenario, {
      status: result.technical_status,
      mandatoryFindings: result.checks.filter(check => check.mandatory && check.result !== 'pass')
        .map(({check_code, result, evidence_ids}) => ({check_code, result, evidence_ids})),
    }])),
    spreadsheetSha256: imported.sha256,
    outputDirectory: out,
    readback: ['original worksheet cells', 'BOM quantities', 'validation rules', 'conflicting evidence'],
  }, null, 2));
} finally {
  store.close();
}
