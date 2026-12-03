import { test } from 'node:test';
import assert from 'node:assert/strict';
import { auditBom, recommend, evaluateCandidate, validatePolicy, validateRequirements, verifyProduct, aggregateChecks, calculateRequiredCapacity } from '../lib/engine.mjs';
import {fixture} from '../fixtures/synthetic-catalog.mjs';
const run = (f, policies = []) => recommend(f.c, f.products, f.evidence, policies);
function changeFact(f, id, path, value) { const e = f.evidence.find(e => e.product_id === id && e.attribute_path === path); assert.ok(e); e.claimed_value = value; }
function policy(overrides = {}) { return { id: 'p1', name: '模板优先复用B', scope_type: 'template', scope_id: 'temperature_acquisition', conditions: {}, effect: { kind: 'prefer_product', value: 'rtdB', weight: 20 }, priority: 50, enabled: true, created_from_feedback_id: 'fb1', explanation: '来自明确反馈', version: 1, ...overrides }; }
const has = (candidate, code, result) => candidate.checks.some(c => c.check_code === code && c.result === result);

test('属性级证据授信，data_status/供应商/derived授信无效，保留冲突UNKNOWN', () => {
  const f = fixture(); const p = f.products[1]; assert.equal(verifyProduct(p, []).specs.channels, null);
  const e = f.evidence.filter(e => e.product_id === p.id); assert.equal(verifyProduct(p, e).specs.channels, 4);
  assert.equal(verifyProduct(p, e.map(x => ({ ...x, source_type: 'supplier_listing' }))).specs.channels, null);
  assert.equal(verifyProduct(p, e.map(x => ({ ...x, source_type: 'derived' }))).specs.channels, null);
  assert.equal(verifyProduct(p, [...e, { ...e.find(x => x.attribute_path === 'specs.channels'), id: 'conflict', claimed_value: 8 }]).specs.channels, null);
  assert.equal(verifyProduct({ ...p, data_status: 'disputed' }, e).specs.channels, null);
  assert.equal(verifyProduct(p, e.map(x => ({ ...x, source_version: '' }))).specs.channels, null);
});
test('需求验证严格类型、范围、unknown不捏造现场事实', () => {
  assert.equal(validateRequirements({}).sensor_wiring, 'unknown'); assert.equal(validateRequirements({}).supply_voltage_v, undefined);
  for (const input of [{ points: 0 }, { points: '2' }, { temperature_min_c: 50, temperature_max_c: -10 }, { spare_pct: 81 }, { power_margin_pct: 101 }, { supply_voltage_v: NaN }, { startup_load_confirmed: 'yes' }, { execute: 'x' }, { sensor_wiring: '5' }]) assert.throws(() => validateRequirements(input));
});
test('余量add_percent与installed_free_percent采用不同公式', () => {
  assert.equal(calculateRequiredCapacity({ points: 4, spare_mode: 'add_percent', spare_pct: 20 }), 5);
  assert.equal(calculateRequiredCapacity({ points: 9, spare_mode: 'add_percent', spare_pct: 20 }), 11);
  assert.equal(calculateRequiredCapacity({ points: 9, spare_mode: 'installed_free_percent', spare_pct: 20 }), 12);
  const f = fixture(); Object.assign(f.c.requirements, { points: 9, spare_mode: 'installed_free_percent', spare_pct: 20 });
  assert.equal(run(f).candidates[0].bom_items.find(b => b.product_id.startsWith('rtd')).quantity, 3);
});
test('A/B 温度模板可从独立fixture生成至少两种真实核查PASS候选', () => {
  const f = fixture(); const r = run(f); assert.equal(f.c.template_key, 'temperature_acquisition'); assert.equal(r.candidates.length, 2); assert.ok(r.candidates.every(c => c.technical_status === 'PASS')); assert.equal(r.excluded.length, 0);
  assert.ok(r.candidates.every(c => c.review_status === 'pending_review' && c.cost_status === '待询价' && c.checks.every(x => x.rule_version === '1.0')));
  assert.equal(r.candidates[0].id, run(f).candidates[0].id); assert.equal(r.catalog_version, run(f).catalog_version);
});
test('C/D/E反馈来源模板偏好改变下一案例排序，库存采购数量可导出', () => {
  const f = fixture(); const base = run(f); const a = base.candidates[0]; const b = base.candidates[1]; const preferred = b.bom_items.find(x => x.product_id.startsWith('rtd')).product_id;
  const p = policy({ effect: { kind: 'prefer_product', value: preferred, weight: 20 } }); f.c.id = 'case2';
  const r = run(f, [p]); assert.equal(r.candidates[0].id, b.id); assert.ok(r.candidates[0].score > a.score); assert.equal(r.candidates[0].contributions[0].source_feedback_id, 'fb1');
  const inv = run(f, [policy({ effect: { kind: 'prefer_inventory', weight: 10 } })]).candidates[0].bom_items.find(b => b.product_id === 'rtdB'); assert.equal(inv.retained_quantity, 1); assert.equal(inv.purchase_quantity, 0);
});
test('F/G模板隔离和disable清除策略影响，A–I的I导出结构包含数量、检查、证据和复核状态', () => {
  const f = fixture(); f.c.template_key = 'other_template'; assert.ok(run(f, [policy()]).candidates.every(c => c.contributions.length === 0));
  f.c.template_key = 'temperature_acquisition'; assert.ok(run(f, [policy({ enabled: false })]).candidates.every(c => c.contributions.length === 0));
  const c = run(f).candidates[0]; const exportSnapshot = JSON.parse(JSON.stringify(c));
  assert.ok(exportSnapshot.bom_items.every(b => Number.isInteger(b.quantity) && b.review_status === 'pending_review')); assert.ok(exportSnapshot.checks.some(x => x.evidence_ids.length)); assert.equal(exportSnapshot.review_status, 'pending_review');
});
test('case_only/customer/global作用域无泄漏，locale和代际条件精确匹配', () => {
  const f = fixture();
  for (const p of [policy({ scope_type: 'case_only', scope_id: 'other' }), policy({ scope_type: 'customer', scope_id: 'other' }), policy({ conditions: { controller_generation: 'legacy' } }), policy({ conditions: { locale: '教学' } })]) assert.ok(run(f, [p]).candidates.every(c => c.contributions.length === 0));
  for (const p of [policy({ scope_type: 'case_only', scope_id: 'case1' }), policy({ scope_type: 'customer', scope_id: 'cust1' }), policy({ scope_type: 'global', scope_id: null })]) assert.ok(run(f, [p]).candidates.some(c => c.contributions.length));
});
test('矛盾偏好显示冲突，同级暂停，具体作用域覆盖不累计', () => {
  const f = fixture(); const a = policy({ id: 'a', effect: { kind: 'prefer_product', value: 'rtdA', weight: 30 } }); const b = policy({ id: 'b' });
  const tied = run(f, [a, b]); assert.equal(tied.policy_conflicts[0].resolution, 'needs_review'); assert.ok(tied.candidates.every(c => c.score === 0));
  const resolved = run(f, [{ ...a, scope_type: 'global', scope_id: null }, b]); assert.equal(resolved.policy_conflicts[0].resolution, 'higher_specificity_or_priority'); assert.ok(resolved.candidates.every(c => c.contributions.every(x => x.policy_id !== 'a')));
});
test('policy严格声明式白名单、权重、scope与注入字符串校验', () => {
  assert.equal(validatePolicy(policy()).effect.weight, 20);
  const persisted = policy({ created_at: '2026-11-17T02:00:00.000Z', updated_at: '2026-11-17T02:00:00.000Z' }); assert.equal(validatePolicy(persisted).created_at, persisted.created_at); assert.throws(() => validatePolicy(policy({ created_at: 'bad-date' }))); assert.ok(run(fixture(), [persisted]).candidates.some(c => c.contributions.length));
  for (const p of [policy({ execute: 'x' }), policy({ effect: { kind: 'eval', weight: 1 } }), policy({ effect: { kind: 'prefer_product', value: '${process.exit()}', weight: 1 } }), policy({ effect: { kind: 'prefer_inventory', weight: 31 } }), policy({ scope_type: 'global', scope_id: 'x' }), policy({ conditions: { js: 'x' } })]) assert.throws(() => validatePolicy(p));
});
test('H偏好永远不改变已证实技术FAIL；PASS总在UNKNOWN前', () => {
  const f = fixture(); changeFact(f, 'rtdB', 'compatibility', [{ controller_family: 'S7-1200', controller_generation: 'G2', topology: 'local_extension', compatible: false }]);
  let r = run(f, [policy()]); assert.ok(r.excluded.some(c => c.bom_items.some(b => b.product_id === 'rtdB') && c.technical_status === 'FAIL')); assert.ok(r.candidates.every(c => c.bom_items.every(b => b.product_id !== 'rtdB')));
  f.evidence = f.evidence.filter(e => !(e.product_id === 'rtdB' && e.attribute_path === 'compatibility')); r = run(f, [policy()]); assert.equal(r.candidates[0].technical_status, 'PASS'); assert.equal(r.candidates[1].technical_status, 'UNKNOWN'); assert.equal(r.candidates[1].score, 20);
});
test('legacy与G2本地扩展有证据FAIL，未知/分布式拓扑UNKNOWN非全局封禁', () => {
  const p = { id: 'legacy', manufacturer: 'Siemens', product_family: 'S7-1200', generation: 'legacy', model_name: 'SM1234', article_number: '6ES7234-4HE32-0XB0', product_kind: 'ai_module', specs: {} };
  const item = { id: 'row7', product_id: p.id, article_number_text: p.article_number, description: '1200 G2-AI/AO模块', requirement_note: '1200 G2使用' };
  const ev = [{ id: 'compat', product_id: p.id, attribute_path: 'compatibility', claimed_value: [{ controller_family: 'S7-1200', controller_generation: 'G2', topology: 'local_extension', compatible: false }], source_type: 'manufacturer_manual', source_url_or_file: 'fixture://manual', source_version: 'TEST', retrieved_at: '2026-11-17T00:00:00Z', confidence_state: 'verified' }];
  assert.ok(auditBom([item], [p], ev, { topology: 'local_extension' }).some(c => c.check_code === 'LEGACY_MODULE_G2_INCOMPATIBLE' && c.result === 'fail'));
  assert.ok(auditBom([item], [p], ev, {}).some(c => c.check_code === 'PHYSICAL_COMPATIBILITY' && c.result === 'unknown'));
  assert.ok(auditBom([item], [p], ev, { topology: 'distributed' }).some(c => c.check_code === 'PHYSICAL_COMPATIBILITY' && c.result === 'unknown'));
});
test('96W描述差异不代表负载，100W额定硬要求FAIL，V×A可推导', () => {
  const f = fixture(); const p = f.products.find(p => p.id === 'psu'); const item = { id: 'psu-row', product_id: 'psu', article_number_text: p.article_number, description: '电源', requirement_note: '功率：100W' };
  const checks = auditBom([item], f.products, f.evidence); assert.ok(checks.some(c => c.check_code === 'PSU_NOMINAL_POWER_MISMATCH' && !c.mandatory)); assert.equal(aggregateChecks(checks), 'PASS');
  assert.ok(auditBom([item], f.products, f.evidence, { min_rated_power_w: 100 }).some(c => c.check_code === 'PSU_MIN_RATED_POWER' && c.result === 'fail'));
  f.c.requirements.min_rated_power_w = 100; assert.equal(run(f).candidates.length, 0);
  f.evidence = f.evidence.filter(e => e.attribute_path !== 'specs.rated_power_w'); assert.ok(auditBom([item], f.products, f.evidence, { min_rated_power_w: 100 }).some(c => c.check_code === 'PSU_MIN_RATED_POWER' && c.result === 'fail'));
});
test('负载余量、额定电流、启动浪涌、组件负载未知分别检查', () => {
  const f = fixture(); Object.assign(f.c.requirements, { known_load_w: 81, power_margin_pct: 20 }); assert.ok(run(f).excluded.every(c => has(c, 'POWER_LOAD_MARGIN', 'fail')));
  f.c.requirements.known_load_w = 10; f.c.requirements.startup_load_confirmed = false; assert.ok(run(f).candidates.every(c => has(c, 'POWER_STARTUP_INRUSH', 'unknown')));
  delete f.c.requirements.known_load_w; f.evidence = f.evidence.filter(e => !(e.product_id === 'cpu' && e.attribute_path === 'specs.nominal_power_w')); assert.ok(run(f).candidates.every(c => has(c, 'POWER_LOAD_MARGIN', 'unknown')));
});
test('PT100→变送器→AI逐接口与loop/scaling验证，无接线/回路未知', () => {
  const f = fixture(); f.c.requirements.architecture = 'transmitter_4_20'; let r = run(f); assert.equal(r.candidates[0].technical_status, 'PASS');
  for (const code of ['TRANSMITTER_INPUT', 'TRANSMITTER_OUTPUT', 'MODULE_SIGNAL_TYPE', 'LOOP_POWER', 'SIGNAL_SCALING']) assert.ok(has(r.candidates[0], code, 'pass'));
  f.c.requirements.sensor_wiring = 'unknown'; f.c.requirements.loop_supply = 'unknown'; f.c.requirements.scaling_confirmed = false; r = run(f); assert.ok(has(r.candidates[0], 'RTD_WIRING', 'unknown')); assert.ok(has(r.candidates[0], 'LOOP_POWER', 'unknown')); assert.ok(has(r.candidates[0], 'SIGNAL_SCALING', 'unknown'));
  changeFact(f, 'tx', 'specs.output_types', ['0-10V']); assert.ok(run(f).excluded.some(c => has(c, 'TRANSMITTER_OUTPUT', 'fail')));
});
test('量程、精度、隔离、槽位与软件版本硬冲突', () => {
  for (const [key, value, code] of [['temperature_max_c', 500, 'TEMPERATURE_RANGE'], ['accuracy_required_c', 0.01, 'CHAIN_ACCURACY'], ['slots_available', 0, 'MODULE_SLOT_LIMIT'], ['software_version', 'TEST-SW2', 'SOFTWARE_COMPATIBILITY']]) { const f = fixture(); f.c.requirements[key] = value; assert.ok(run(f).excluded.some(c => has(c, code, 'fail'))); }
  const f = fixture(); changeFact(f, 'rtdA', 'specs.isolation', false); assert.ok(run(f).excluded.some(c => has(c, 'ISOLATION', 'fail')));
  delete f.c.requirements.software_version; assert.ok(run(f).candidates.every(c => has(c, 'SOFTWARE_COMPATIBILITY', 'unknown')));
});
test('must-use是硬约束，库存不会充当兼容性证据', () => {
  const f = fixture(); f.c.requirements.must_use_product_ids = ['rtdB']; assert.equal(run(f).candidates.length, 1); assert.ok(run(f).candidates[0].bom_items.some(b => b.product_id === 'rtdB'));
  f.c.requirements.must_use_product_ids = ['missing']; const r = run(f); assert.equal(r.candidates.length, 0); assert.ok(r.missing_inputs.includes('catalog.product:missing'));
});
test('手工替换完整重算通道/链路/电源，quantity不足/错误不保留旧PASS', () => {
  const f = fixture(); const candidate = run(f).candidates[0]; assert.equal(evaluateCandidate(f.c, candidate.bom_items, f.products, f.evidence).technical_status, 'PASS');
  const edited = structuredClone(candidate.bom_items); edited.find(b => b.product_id === 'sensor').quantity = 1; const e = evaluateCandidate(f.c, edited, f.products, f.evidence); assert.equal(e.technical_status, 'FAIL'); assert.ok(has(e, 'POINT_COMPONENT_QUANTITY', 'fail'));
  edited.find(b => b.product_id === 'sensor').quantity = 0; assert.equal(evaluateCandidate(f.c, edited, f.products, f.evidence).technical_status, 'FAIL');
  const missingModule = candidate.bom_items.filter(b => !b.product_id.startsWith('rtd')); assert.equal(evaluateCandidate(f.c, missingModule, f.products, f.evidence).technical_status, 'UNKNOWN');
  const oversubscribed = structuredClone(candidate.bom_items); f.c.requirements.points = 10; assert.ok(has(evaluateCandidate(f.c, oversubscribed, f.products, f.evidence), 'CHANNEL_CAPACITY', 'fail'));
});
test('未确认供电电压不构造电压冲突FAIL，明确外部24V回路与模块供电分别验证', () => {
  const f = fixture(); f.c.requirements.architecture = 'transmitter_4_20'; delete f.c.requirements.supply_voltage_v;
  f.evidence = f.evidence.filter(e => !(e.product_id === 'psu' && e.attribute_path === 'specs.output_voltage_v'));
  const r = run(f); assert.ok(r.candidates.length); assert.equal(r.candidates[0].technical_status, 'UNKNOWN'); assert.ok(!has(r.candidates[0], 'COMPONENT_SUPPLY_VOLTAGE', 'fail'));
  const g = fixture(); g.c.requirements.architecture = 'transmitter_4_20'; g.c.requirements.loop_supply = 'module'; assert.ok(has(run(g).candidates[0], 'MODULE_LOOP_SUPPLY', 'pass'));
  changeFact(g, 'ai', 'specs.loop_supply', ['external_24v']); assert.ok(run(g).excluded.some(c => has(c, 'MODULE_LOOP_SUPPLY', 'fail')));
});
test('已有产品ID不虚构库存数量，已知现有CPU保留一件', () => {
  const f = fixture(); f.c.requirements.existing_product_ids = ['sensor']; const r = run(f); const s = r.candidates[0].bom_items.find(b => b.product_id === 'sensor'); assert.equal(s.retained_quantity, null); assert.equal(s.purchase_quantity, null); assert.equal(s.inventory_status, 'quantity_unknown');
  assert.equal(r.candidates[0].bom_items.find(b => b.product_id === 'cpu').retained_quantity, 1);
});
test('架构unknown展开后才匹配架构条件，互斥架构的偏好不冲突', () => {
  const f = fixture(); f.c.requirements.architecture = 'unknown';
  const a = policy({ id: 'rtd', conditions: { architecture: 'direct_rtd' }, effect: { kind: 'prefer_product', value: 'rtdB', weight: 30 } });
  const b = policy({ id: 'tx', conditions: { architecture: 'transmitter_4_20' }, effect: { kind: 'prefer_product', value: 'tx', weight: 25 } });
  const r = run(f, [a, b]); assert.equal(r.policy_conflicts.length, 0); assert.ok(r.candidates.some(c => c.contributions.some(x => x.policy_id === 'rtd'))); assert.ok(r.candidates.some(c => c.contributions.some(x => x.policy_id === 'tx')));
});
test('电流法负载推导、冲突额定值与缺附件环境维持UNKNOWN', () => {
  const f = fixture(); delete f.c.requirements.known_load_w; f.evidence = f.evidence.filter(e => !(e.product_id === 'cpu' && e.attribute_path === 'specs.nominal_power_w'));
  f.evidence.push({ ...f.evidence.find(e => e.product_id === 'cpu'), id: 'cpu_current', attribute_path: 'specs.nominal_current_a', claimed_value: 0.1 }); assert.ok(run(f).candidates.every(c => has(c, 'POWER_LOAD_MARGIN', 'pass')));
  changeFact(f, 'psu', 'specs.rated_power_w', 100); assert.ok(run(f).candidates.every(c => has(c, 'POWER_LOAD_MARGIN', 'unknown')));
  f.c.requirements.accessories_confirmed = false; f.c.requirements.environment_confirmed = false; assert.ok(run(f).candidates.every(c => has(c, 'ACCESSORY_REQUIREMENTS', 'unknown') && has(c, 'ENVIRONMENT_REQUIREMENTS', 'unknown')));
});
test('通道分组与精确CPU订货号替换不保留旧PASS', () => {
  const f = fixture(); changeFact(f, 'rtdA', 'specs.channel_group_size', 3); assert.ok(run(f).excluded.some(c => has(c, 'CHANNEL_GROUP_CONSTRAINTS', 'fail')));
  const g = fixture(); const bom = run(g).candidates[0].bom_items; g.c.requirements.controller_article_number = 'other'; assert.equal(evaluateCandidate(g.c, bom, g.products, g.evidence).technical_status, 'FAIL');
});
test('外部供电布尔确认不授予容量PASS，已知负载仍需额定容量记录',()=>{const f=fixture();f.c.requirements.power_supply_confirmed=true;f.c.requirements.known_load_w=1000000;const r=run(f);assert.ok(r.candidates.length);assert.ok(r.candidates.every(c=>c.technical_status==='UNKNOWN'&&has(c,'EXTERNAL_SUPPLY_CAPACITY','unknown')));});
test('现场剩余槽位不覆盖CPU制造商扩展硬上限',()=>{const f=fixture();Object.assign(f.c.requirements,{points:100,slots_available:128,known_load_w:1});const r=run(f);assert.equal(r.candidates.length,0);assert.ok(r.excluded.every(c=>has(c,'CPU_HARD_MODULE_LIMIT','fail')));});
test('历史畸形兼容关系降为UNKNOWN并继续其他候选',()=>{const f=fixture();changeFact(f,'rtdA','compatibility',[null]);const r=run(f);assert.ok(r.candidates.some(c=>c.technical_status==='PASS'));assert.ok(r.candidates.some(c=>c.technical_status==='UNKNOWN'&&has(c,'PHYSICAL_COMPATIBILITY','unknown')));});
test('无LLM/API key纯函数运行，warning fail不污染mandatory全局状态', () => {
  assert.equal(aggregateChecks([{ mandatory: false, result: 'fail' }, { mandatory: true, result: 'pass' }]), 'PASS');
  assert.equal(aggregateChecks([{ mandatory: true, result: 'unknown' }]), 'UNKNOWN');
  assert.equal(aggregateChecks([{ mandatory: true, result: 'fail' }]), 'FAIL');
  const f = fixture(); assert.equal(typeof run(f).algorithm_version, 'string');
});
