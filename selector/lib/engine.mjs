// Deterministic offline engineering checks. No dependency, network, eval, or PLC access.
import { createHash } from 'node:crypto';
export const ALGORITHM_VERSION = '1.0.0';
const RULE_VERSION = '1.0';
const PRIMARY = new Set(['manufacturer_manual', 'manufacturer_datasheet', 'manufacturer_tool']);
const plain = v => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const own = (v, k) => Object.prototype.hasOwnProperty.call(v, k);
const canonical = v => Array.isArray(v) ? '[' + v.map(canonical).join(',') + ']' : plain(v) ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}' : JSON.stringify(v);
const hash = v => createHash('sha256').update(canonical(v)).digest('hex').slice(0, 20);
const clone = v => structuredClone(v);
const get = (v, path) => path.split('.').reduce((a, k) => a?.[k], v);
function set(v, path, value) { const ks = path.split('.'); let a = v; for (const k of ks.slice(0, -1)) { if (!plain(a[k])) a[k] = {}; a = a[k]; } a[ks.at(-1)] = value; }
function allowKeys(v, keys, where) { if (!plain(v)) throw new TypeError(`${where} 必须是对象`); for (const k of Object.keys(v)) if (!keys.includes(k)) throw new TypeError(`${where}.${k} 不受支持`); }
function text(v, where, max = 240) { if (typeof v !== 'string' || !v.trim() || v.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) throw new TypeError(`${where} 必须是非空文本`); return v.trim(); }
function number(v, where, min, max, integer = false) { if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) throw new TypeError(`${where} 超出范围 ${min}..${max}`); return v; }
function choice(v, values, where) { if (!values.includes(v)) throw new TypeError(`${where} 必须为 ${values.join('/')}`); return v; }
function boolean(v, where) { if (typeof v !== 'boolean') throw new TypeError(`${where} 必须为布尔值`); return v; }
const REQUIREMENT_KEYS = ['controller_article_number', 'controller_family', 'controller_generation', 'topology', 'points', 'temperature_min_c', 'temperature_max_c', 'architecture', 'sensor_wiring', 'supply_voltage_v', 'loop_supply', 'accuracy_required_c', 'isolation_required', 'min_rated_power_w', 'known_load_w', 'startup_load_confirmed', 'power_margin_pct', 'spare_mode', 'spare_pct', 'must_use_product_ids', 'existing_product_ids', 'locale', 'environment_confirmed', 'accessories_confirmed', 'software_version', 'software_compatibility_confirmed', 'slots_available', 'scaling_confirmed', 'sensor_type', 'power_supply_confirmed'];
export function validateRequirements(input = {}) {
  allowKeys(input, REQUIREMENT_KEYS, 'requirements');
  const out = { topology: 'unknown', architecture: 'unknown', sensor_wiring: 'unknown', loop_supply: 'unknown', startup_load_confirmed: false, power_margin_pct: 0, spare_mode: 'none', spare_pct: 0, must_use_product_ids: [], existing_product_ids: [], environment_confirmed: false, accessories_confirmed: false, software_compatibility_confirmed: false, scaling_confirmed: false, power_supply_confirmed: false, isolation_required: null, ...clone(input) };
  for (const [k, vals] of Object.entries({ controller_family: ['S7-200 SMART', 'S7-1200'], controller_generation: ['G2', 'legacy'], topology: ['unknown', 'local_extension', 'distributed'], architecture: ['unknown', 'direct_rtd', 'transmitter_4_20'], sensor_wiring: ['unknown', '2', '3', '4'], loop_supply: ['unknown', 'external_24v', 'module'], spare_mode: ['none', 'add_percent', 'installed_free_percent'] })) if (out[k] !== undefined) choice(out[k], vals, k);
  if (out.points !== undefined) number(out.points, 'points', 1, 10000, true);
  for (const k of ['temperature_min_c', 'temperature_max_c']) if (out[k] != null) number(out[k], k, -273.15, 3000);
  if (out.temperature_min_c != null && out.temperature_max_c != null && out.temperature_min_c > out.temperature_max_c) throw new TypeError('温度范围上下限颠倒');
  for (const k of ['supply_voltage_v', 'accuracy_required_c', 'min_rated_power_w', 'known_load_w']) if (out[k] != null) number(out[k], k, 0, 1e7);
  if (out.supply_voltage_v === 0 || out.accuracy_required_c === 0) throw new TypeError('电压及精度必须大于零');
  number(out.power_margin_pct, 'power_margin_pct', 0, 100); number(out.spare_pct, 'spare_pct', 0, 80);
  if (out.slots_available != null) number(out.slots_available, 'slots_available', 0, 128, true);
  for (const k of ['startup_load_confirmed', 'environment_confirmed', 'accessories_confirmed', 'software_compatibility_confirmed', 'scaling_confirmed', 'power_supply_confirmed']) boolean(out[k], k);
  if (out.isolation_required !== null) boolean(out.isolation_required, 'isolation_required');
  for (const k of ['must_use_product_ids', 'existing_product_ids']) { if (!Array.isArray(out[k]) || out[k].length > 100) throw new TypeError(`${k} 必须为最多100项的数组`); out[k] = [...new Set(out[k].map(x => text(x, k)))]; }
  for (const k of ['controller_article_number', 'locale', 'software_version']) if (out[k] != null) out[k] = text(out[k], k);
  if (out.sensor_type !== undefined) choice(out.sensor_type, ['PT100'], 'sensor_type');
  return out;
}
export function validatePolicy(payload) {
  allowKeys(payload, ['id', 'name', 'scope_type', 'scope_id', 'conditions', 'effect', 'priority', 'enabled', 'created_from_feedback_id', 'explanation', 'version', 'created_at', 'updated_at', 'archived_at'], 'policy');
  const p = { conditions: {}, priority: 50, enabled: true, scope_id: null, version: 1, explanation: '', created_from_feedback_id: null, ...clone(payload) };
  p.name = text(p.name, 'name'); if (p.id != null) p.id = text(p.id, 'id');
  choice(p.scope_type, ['case_only', 'template', 'customer', 'global'], 'scope_type');
  if (p.scope_type === 'global') { if (p.scope_id !== null) throw new TypeError('global scope_id 必须为 null'); } else p.scope_id = text(p.scope_id, 'scope_id');
  allowKeys(p.conditions, ['controller_family', 'controller_generation', 'architecture', 'locale'], 'conditions');
  for (const [k, v] of Object.entries(p.conditions)) { if (k === 'locale') text(v, k); else choice(v, { controller_family: ['S7-200 SMART', 'S7-1200'], controller_generation: ['G2', 'legacy'], architecture: ['direct_rtd', 'transmitter_4_20'] }[k], k); }
  allowKeys(p.effect, ['kind', 'value', 'weight'], 'effect');
  choice(p.effect.kind, ['prefer_product', 'prefer_architecture', 'prefer_inventory', 'prefer_manufacturer'], 'effect.kind');
  number(p.effect.weight, 'effect.weight', 1, 30, true);
  if (p.effect.kind !== 'prefer_inventory') {
    p.effect.value = text(p.effect.value, 'effect.value');
    if (/[;`{}]|\$\{|=>|\b(?:eval|function|javascript:)\b/i.test(p.effect.value)) throw new TypeError('effect.value 只接受声明式值');
    if (p.effect.kind === 'prefer_architecture') choice(p.effect.value, ['direct_rtd', 'transmitter_4_20'], 'effect.value');
  } else if (p.effect.value !== undefined) throw new TypeError('prefer_inventory 不接受value');
  number(p.priority, 'priority', 0, 100, true); number(p.version, 'version', 1, 1e6, true); boolean(p.enabled, 'enabled');
  if (p.created_from_feedback_id != null) text(p.created_from_feedback_id, 'created_from_feedback_id');
  if (typeof p.explanation !== 'string' || p.explanation.length > 2000) throw new TypeError('explanation 必须为最多2000字文本');
  for (const k of ['created_at', 'updated_at', 'archived_at']) if (p[k] !== undefined && (typeof p[k] !== 'string' || !Number.isFinite(Date.parse(p[k])))) throw new TypeError(`${k} 必须为有效日期文本`);
  return p;
}
/** Only attribute-specific, verified primary-source evidence produces effective values. */
export function verifyProduct(product, evidence = []) {
  const p = clone(product); const rows = evidence.filter(e => e.product_id === product.id);
  const paths = new Set(['manufacturer', 'article_number', 'product_family', 'generation', 'compatibility']);
  for (const k of Object.keys(product.specs ?? {})) paths.add(`specs.${k}`);
  for (const e of rows) if (typeof e.attribute_path === 'string' && /^(?:manufacturer|article_number|product_family|generation|compatibility|specs\.[a-z][a-z0-9_]*)$/.test(e.attribute_path)) paths.add(e.attribute_path);
  const facts = {}; p.specs = {}; const unknown = [];
  for (const path of [...paths].sort()) {
    const all = rows.filter(e => e.attribute_path === path); const trusted = all.filter(e => e.confidence_state === 'verified' && PRIMARY.has(e.source_type) && typeof e.source_url_or_file === 'string' && e.source_url_or_file.trim() && typeof e.source_version === 'string' && e.source_version.trim() && typeof e.retrieved_at === 'string' && Number.isFinite(Date.parse(e.retrieved_at)));
    const unique = [...new Set(trusted.map(e => canonical(e.claimed_value)))];
    const disputed = product.data_status === 'disputed' || all.some(e => e.confidence_state === 'disputed');
    const established = unique.length === 1 && !disputed && trusted[0].claimed_value !== null && trusted[0].claimed_value !== undefined;
    const status = disputed || unique.length > 1 ? 'disputed' : established ? 'verified' : 'unknown';
    const value = established ? clone(trusted[0].claimed_value) : null;
    facts[path] = { value, status, evidence_ids: all.map(e => e.id).filter(Boolean), unit: established ? trusted[0].unit ?? null : null };
    if (path.startsWith('specs.')) set(p, path, value);
    if (!established) unknown.push(path);
  }
  return { ...p, effective_facts: facts, unknown_inputs: unknown, evidence_ids: rows.map(e => e.id).filter(Boolean) };
}
const fact = (p, path) => p?.effective_facts?.[path]?.value ?? null;
const ids = (p, ...paths) => [...new Set(paths.flatMap(path => p?.effective_facts?.[path]?.evidence_ids ?? []))];
const finite = v => typeof v === 'number' && Number.isFinite(v);
function check(code, result, message, unknown_inputs = [], evidence_ids = [], mandatory = true, bom_item_id = null, severity = undefined) {
  return { id: `chk_${hash([code, bom_item_id, message])}`, ...(bom_item_id ? { bom_item_id } : {}), check_code: code, severity: severity ?? (result === 'fail' ? 'error' : result === 'unknown' ? 'warning' : 'info'), result, message, evidence_ids: [...new Set(evidence_ids)], rule_version: RULE_VERSION, unknown_inputs: [...new Set(unknown_inputs)], mandatory };
}
export function aggregateChecks(checks) { return checks.some(c => c.mandatory && c.result === 'fail') ? 'FAIL' : checks.some(c => c.mandatory && c.result === 'unknown') ? 'UNKNOWN' : 'PASS'; }
export function calculateRequiredCapacity(r) { if (!Number.isInteger(r.points) || r.points < 1) return null; return r.spare_mode === 'add_percent' ? Math.ceil(r.points * (1 + r.spare_pct / 100)) : r.spare_mode === 'installed_free_percent' ? Math.ceil(r.points / (1 - r.spare_pct / 100)) : r.points; }
const orderCodes = value => String(value ?? '').toUpperCase().match(/\b6ES\d{4}-[A-Z0-9]{5}-[A-Z0-9]{4}\b/g) ?? [];
function rawIdentityChecks(items, products) {
  const checks = [];
  for (const item of items) {
    for (const conflict of item.mapping_conflicts || []) checks.push(check('IMPORT_COLUMN_CONFLICT', 'unknown', `同义列 ${conflict.cells.join('、')} 的 ${conflict.field} 内容不同，原始单元格全部保留，请确认字段映射`, [conflict.field], [], true, item.id));
    const order = String(item.article_number_text ?? item.article_number ?? '').trim();
    const listed = [...new Set(orderCodes(item.supplier_reference_raw))];
    if (order && listed.some(code => code !== order.toUpperCase())) checks.push(check('EXACT_ORDER_CODE_CONFLICT', 'fail', `订货号 ${order} 与供应商原文 ${listed.join('、')} 不一致，保留两者等待复核`, [], [], false, item.id, 'warning'));
    const product = products.find(p => p.id === item.product_id) ?? products.find(p => p.article_number && p.article_number.toUpperCase() === order.toUpperCase());
    if (!order || !product?.article_number) checks.push(check('MISSING_EXACT_PRODUCT_ID', 'unknown', `${item.description ?? '物料'} 缺少已匹配的精确产品标识`, ['article_number', 'manufacturer'], [], true, item.id));
    if (!item.original_status?.trim()) checks.push(check('NO_APPROVAL_FROM_IMPORT', 'pass', '原始状态为空：保留 imported_unverified 待复核状态', [], [], false, item.id));
    if (item.review_status && ['approved', 'verified', 'purchased', 'installed'].includes(item.review_status) && !item.original_status?.trim()) checks.push(check('IMPORT_REVIEW_STATUS', 'fail', '空白原始状态不能自动提升为审批或采购状态', [], [], false, item.id));
  }
  const textAll = items.map(i => `${i.description} ${i.model_text} ${i.requirement_note} ${i.article_number_text}`).join(' ');
  if ((/200\s*SMART|200Smart|6ES7288/i.test(textAll)) && /1200/i.test(textAll)) checks.push(check('G2_FAMILY_DISTINCTION', 'pass', 'S7-200 SMART 与 S7-1200 是独立控制器家族，BOM共现不构成配套关系', [], [], false));
  return checks;
}
function compatibilityCheck(module, r, itemId) {
  const paths = ['compatibility', 'product_family', 'generation']; const ev = ids(module, ...paths);
  if (!r.controller_family || !r.controller_generation || r.topology === 'unknown') return check('PHYSICAL_COMPATIBILITY', 'unknown', '请确认父控制器家族、代际和本地扩展/分布式拓扑', ['controller_family', 'controller_generation', 'topology'].filter(k => !r[k] || r[k] === 'unknown'), ev, true, itemId);
  const relations = fact(module, 'compatibility');
  if (!Array.isArray(relations)) return check('PHYSICAL_COMPATIBILITY', 'unknown', '缺少该精确模块的制造商物理兼容性证据', [`${module.id}.compatibility`], ev, true, itemId);
  if (relations.some(x => !plain(x) || typeof x.controller_family !== 'string' || typeof x.controller_generation !== 'string' || typeof x.topology !== 'string' || typeof x.compatible !== 'boolean')) return check('PHYSICAL_COMPATIBILITY', 'unknown', '兼容关系证据格式不完整，请复核目录记录', [`${module.id}.compatibility`], ev, true, itemId);
  const matching = relations.filter(x => x.controller_family === r.controller_family && x.controller_generation === r.controller_generation && x.topology === r.topology && typeof x.compatible === 'boolean');
  if (!matching.length) return check('PHYSICAL_COMPATIBILITY', 'unknown', '兼容性证据未覆盖所选控制器与拓扑', [`${module.id}.compatibility.${r.controller_family}.${r.controller_generation}.${r.topology}`], ev, true, itemId);
  if (matching.some(x => x.compatible === false) && matching.some(x => x.compatible === true)) return check('PHYSICAL_COMPATIBILITY', 'unknown', '同一制造商属性内包含相互冲突的兼容关系', [`${module.id}.compatibility`], ev, true, itemId);
  const ok = matching.every(x => x.compatible);
  const legacy = !ok && r.controller_family === 'S7-1200' && r.controller_generation === 'G2' && r.topology === 'local_extension' && (fact(module, 'generation') === 'legacy' || module.article_number === '6ES7234-4HE32-0XB0');
  return check(legacy ? 'LEGACY_MODULE_G2_INCOMPATIBLE' : 'PHYSICAL_COMPATIBILITY', ok ? 'pass' : 'fail', ok ? '制造商证据覆盖所选控制器代际及拓扑' : `制造商证据表明该模块不支持 ${r.controller_family} ${r.controller_generation} ${r.topology}`, [], ev, true, itemId);
}
export function auditBom(items, products = [], evidence = [], requirements = {}) {
  const r = validateRequirements(requirements); const verified = products.map(p => verifyProduct(p, evidence)); const checks = rawIdentityChecks(items, products);
  for (const item of items) {
    const order = String(item.article_number_text ?? item.article_number ?? '').trim();
    const p = verified.find(p => p.id === item.product_id) ?? verified.find(p => p.article_number && p.article_number.toUpperCase() === order.toUpperCase());
    if (!p) { checks.push(check('PRODUCT_EVIDENCE', 'unknown', '产品尚未匹配到有来源的目录记录', ['product_id'], [], true, item.id)); continue; }
    if (['ai_module', 'rtd_module'].includes(p.product_kind)) {
      const intendedG2 = /1200\s*G2/i.test(`${item.description} ${item.requirement_note}`);
      checks.push(compatibilityCheck(p, { ...r, controller_family: r.controller_family ?? (intendedG2 ? 'S7-1200' : undefined), controller_generation: r.controller_generation ?? (intendedG2 ? 'G2' : undefined) }, item.id));
    }
    if (p.product_kind === 'psu') {
      const rated = ratedPower(p); const note = `${item.requirement_note ?? ''}`; const noteMatch = note.match(/(?:功率\s*[:：]?\s*)?(\d+(?:\.\d+)?)\s*W/i);
      if (noteMatch && rated.value !== null && +noteMatch[1] !== rated.value) checks.push(check('PSU_NOMINAL_POWER_MISMATCH', 'fail', `原文 ${noteMatch[1]} W 与制造商额定输出 ${rated.value} W 不同；原文不代表实际负载`, [], rated.evidence_ids, false, item.id, 'warning'));
      if (rated.value === null) checks.push(check('PSU_RATED_OUTPUT', 'unknown', '电源额定功率尚无制造商属性证据', [`${p.id}.specs.rated_power_w`], rated.evidence_ids, true, item.id));
      if (r.min_rated_power_w != null) checks.push(check('PSU_MIN_RATED_POWER', rated.value === null ? 'unknown' : rated.value >= r.min_rated_power_w ? 'pass' : 'fail', `要求额定输出至少 ${r.min_rated_power_w} W；已证实 ${rated.value ?? '未知'} W`, rated.value === null ? [`${p.id}.specs.rated_power_w`] : [], rated.evidence_ids, true, item.id));
    }
    const claimedPaths = Object.keys(p.effective_facts).filter(path => get(products.find(x => x.id === p.id), path) != null);
    const unresolved = claimedPaths.filter(path => p.effective_facts[path].status !== 'verified');
    checks.push(check('PRODUCT_EVIDENCE', unresolved.length ? 'unknown' : 'pass', unresolved.length ? '目录主张仍有未核实或冲突属性，data_status不授予事实可信度' : '当前目录主张有属性级制造商证据', unresolved.map(path => `${p.id}.${path}`), p.evidence_ids, true, item.id));
  }
  if (items.some(i => /PT100|温度传感器|变送器/i.test(`${i.description} ${i.model_text} ${i.requirement_note}`))) {
    const missing = [r.architecture === 'unknown' ? 'architecture' : null, r.sensor_wiring === 'unknown' ? 'sensor_wiring' : null, r.architecture === 'transmitter_4_20' && r.loop_supply === 'unknown' ? 'loop_supply' : null, r.architecture === 'transmitter_4_20' && !r.scaling_confirmed ? 'scaling_confirmed' : null].filter(Boolean);
    if (missing.length) checks.push(check('SIGNAL_CHAIN_REQUIREMENTS', 'unknown', '请确认缺失的信号链需求；完整配置由evaluateCandidate逐接口核查', missing, [], true));
  }
  return checks;
}
function ratedPower(p) {
  const explicit = fact(p, 'specs.rated_power_w'); const voltage = fact(p, 'specs.output_voltage_v'); const current = fact(p, 'specs.rated_current_a');
  const calc = finite(voltage) && voltage > 0 && finite(current) && current > 0 ? voltage * current : null;
  if (finite(explicit) && explicit > 0 && calc !== null && Math.abs(explicit - calc) > 0.01) return { value: null, evidence_ids: ids(p, 'specs.rated_power_w', 'specs.output_voltage_v', 'specs.rated_current_a') };
  return { value: finite(explicit) && explicit > 0 ? explicit : calc, evidence_ids: ids(p, 'specs.rated_power_w', 'specs.output_voltage_v', 'specs.rated_current_a') };
}
function makeBom(product, quantity, r, role = product.product_kind) {
  const inventory = Number.isInteger(product.inventory_quantity) && product.inventory_quantity > 0 ? product.inventory_quantity : 0;
  const existingCpu = product.product_kind === 'cpu' && product.article_number === r.controller_article_number;
  const quantityUnknown = !existingCpu && r.existing_product_ids.includes(product.id) && inventory === 0;
  const retained = quantityUnknown ? null : existingCpu ? 1 : Math.min(quantity, inventory);
  return { id: `bom_${hash([product.id, role])}`, product_id: product.id, description: product.model_name, quantity, unit: '件', model_text: product.model_name, article_number_text: product.article_number ?? '', supplier_reference_raw: '', requirement_note: '', original_status: '', review_status: 'pending_review', source_sheet: null, source_row: null, raw_json: {}, retained_quantity: retained, purchase_quantity: retained === null ? null : quantity - retained, inventory_status: quantityUnknown ? 'quantity_unknown' : 'counted' };
}
function requiredFactCheck(p, path, code, predicate, description, missing = []) {
  const value = fact(p, path); const unknown = value === null;
  return check(code, unknown ? 'unknown' : predicate(value) ? 'pass' : 'fail', description + (unknown ? '：缺少制造商证据' : ''), unknown ? [`${p.id}.${path}`, ...missing] : [], ids(p, path));
}
function technicalChecks(parts, bom, r) {
  const checks = []; const mod = parts.module; const sensor = parts.sensor; const tx = parts.transmitter; const cpu = parts.cpu; const psu = parts.psu;
  for (const p of Object.values(parts).filter(Boolean)) {
    checks.push(check('EXACT_PRODUCT_IDENTITY', p.article_number && fact(p, 'article_number') === p.article_number && fact(p, 'manufacturer') === p.manufacturer ? 'pass' : 'unknown', `${p.model_name}：精确订货号与制造商标识核查`, p.article_number && fact(p, 'article_number') === p.article_number && fact(p, 'manufacturer') === p.manufacturer ? [] : [`${p.id}.article_number`, `${p.id}.manufacturer`], ids(p, 'article_number', 'manufacturer')));
  }
  if (cpu) {
    for (const [path, expected] of [['product_family', r.controller_family], ['generation', r.controller_generation]]) checks.push(check('CONTROLLER_IDENTITY', !expected || fact(cpu, path) === null ? 'unknown' : fact(cpu, path) === expected ? 'pass' : 'fail', `现有CPU ${path} 与所选需求核对`, !expected || fact(cpu, path) === null ? [path] : [], ids(cpu, path)));
  } else checks.push(check('CONTROLLER_IDENTITY', 'unknown', '请补充现有CPU精确订货号并登记制造商数据', ['controller_article_number']));
  checks.push(compatibilityCheck(mod, r));
  const moduleRow = bom.find(x => x.product_id === mod.id); const channels = fact(mod, 'specs.channels'); const needed = calculateRequiredCapacity(r);
  const validChannels = Number.isInteger(channels) && channels > 0;
  checks.push(check('CHANNEL_CAPACITY', needed === null || !validChannels ? 'unknown' : channels * moduleRow.quantity >= needed ? 'pass' : 'fail', `点数 ${r.points ?? '未知'}；余量模式 ${r.spare_mode} ${r.spare_pct}%；需 ${needed ?? '未知'} 通道；配置 ${moduleRow.quantity} × ${validChannels ? channels : '未知'}`, needed === null || !validChannels ? [...(needed === null ? ['points'] : []), ...(!validChannels ? [`${mod.id}.specs.channels`] : [])] : [], ids(mod, 'specs.channels')));
  const group = fact(mod, 'specs.channel_group_size');
  checks.push(check('CHANNEL_GROUP_CONSTRAINTS', Number.isInteger(group) && group > 0 && validChannels ? channels % group === 0 ? 'pass' : 'fail' : 'unknown', '模块通道分组及同组使用限制核查', Number.isInteger(group) && group > 0 ? [] : [`${mod.id}.specs.channel_group_size`], ids(mod, 'specs.channel_group_size', 'specs.channels')));
  const hardLimit = fact(cpu, 'specs.max_extension_modules');
  checks.push(check('CPU_HARD_MODULE_LIMIT', !Number.isInteger(hardLimit) ? 'unknown' : moduleRow.quantity <= hardLimit ? 'pass' : 'fail', `CPU制造商扩展上限 ${hardLimit ?? '未知'}；本方案 ${moduleRow.quantity} 个模块`, Number.isInteger(hardLimit) ? [] : ['controller.specs.max_extension_modules'], ids(cpu, 'specs.max_extension_modules')));
  const limit = Number.isInteger(hardLimit) && Number.isInteger(r.slots_available) ? Math.min(hardLimit, r.slots_available) : r.slots_available ?? hardLimit;
  checks.push(check('MODULE_SLOT_LIMIT', !Number.isInteger(limit) ? 'unknown' : moduleRow.quantity <= limit ? 'pass' : 'fail', `配置 ${moduleRow.quantity} 个模块；可用扩展位置 ${limit ?? '未知'}`, Number.isInteger(limit) ? [] : ['slots_available', 'controller.specs.max_extension_modules'], ids(cpu, 'specs.max_extension_modules')));
  if (!sensor) checks.push(check('SENSOR_CATALOG_MISSING', 'unknown', '目录缺少精确PT100探头，补全其型号及数据', ['sensor_product']));
  const inputExpected = r.architecture === 'direct_rtd' ? 'PT100' : '4-20mA';
  checks.push(requiredFactCheck(mod, 'specs.input_types', 'MODULE_SIGNAL_TYPE', v => Array.isArray(v) && v.includes(inputExpected), `模块输入必须支持 ${inputExpected}`));
  if (sensor) checks.push(requiredFactCheck(sensor, 'specs.sensor_type', 'SENSOR_TYPE', v => v === 'PT100', '探头必须为PT100'));
  const receiver = r.architecture === 'direct_rtd' ? mod : tx;
  if (!receiver) checks.push(check('TRANSMITTER_CATALOG_MISSING', 'unknown', '目录缺少精确PT100转4–20mA变送器', ['transmitter_product']));
  if (r.sensor_wiring === 'unknown') checks.push(check('RTD_WIRING', 'unknown', '请确认PT100的2/3/4线制，分别核对探头与接收端', ['sensor_wiring']));
  else for (const p of [sensor, receiver].filter(Boolean)) checks.push(requiredFactCheck(p, 'specs.wiring', 'RTD_WIRING', v => Array.isArray(v) && v.includes(r.sensor_wiring), `${p.model_name} 必须支持 ${r.sensor_wiring} 线PT100`));
  if (r.architecture === 'transmitter_4_20' && tx) {
    checks.push(requiredFactCheck(tx, 'specs.input_types', 'TRANSMITTER_INPUT', v => Array.isArray(v) && v.includes('PT100'), '变送器输入必须支持PT100'));
    checks.push(requiredFactCheck(tx, 'specs.output_types', 'TRANSMITTER_OUTPUT', v => Array.isArray(v) && v.includes('4-20mA'), '变送器输出必须为4–20mA'));
    const loop = fact(tx, 'specs.loop_supply');
    checks.push(check('LOOP_POWER', r.loop_supply === 'unknown' || loop === null ? 'unknown' : Array.isArray(loop) && loop.includes(r.loop_supply) ? 'pass' : 'fail', '变送器回路供电方式与实际电源核对', r.loop_supply === 'unknown' || loop === null ? ['loop_supply', `${tx.id}.specs.loop_supply`] : [], ids(tx, 'specs.loop_supply')));
    if (r.loop_supply === 'module') checks.push(requiredFactCheck(mod, 'specs.loop_supply', 'MODULE_LOOP_SUPPLY', v => Array.isArray(v) && v.includes('module'), 'AI模块必须具有所需回路供电能力'));
    checks.push(check('SIGNAL_SCALING', r.scaling_confirmed ? 'pass' : 'unknown', '请确认4–20mA对应温度量程和PLC工程量缩放', r.scaling_confirmed ? [] : ['scaling_confirmed']));
  }
  const rangeParts = [sensor, receiver].filter(Boolean);
  for (const p of [...new Map(rangeParts.map(p => [p.id, p])).values()]) {
    const lo = fact(p, 'specs.temperature_min_c'); const hi = fact(p, 'specs.temperature_max_c');
    const missing = [r.temperature_min_c == null ? 'temperature_min_c' : null, r.temperature_max_c == null ? 'temperature_max_c' : null, !finite(lo) ? `${p.id}.specs.temperature_min_c` : null, !finite(hi) ? `${p.id}.specs.temperature_max_c` : null].filter(Boolean);
    checks.push(check('TEMPERATURE_RANGE', missing.length ? 'unknown' : lo <= r.temperature_min_c && hi >= r.temperature_max_c ? 'pass' : 'fail', `${p.model_name} 量程 ${lo ?? '?'}..${hi ?? '?'} °C；需求 ${r.temperature_min_c ?? '?'}..${r.temperature_max_c ?? '?'} °C`, missing, ids(p, 'specs.temperature_min_c', 'specs.temperature_max_c')));
  }
  if (r.accuracy_required_c != null) {
    const accuracyParts = [...new Map([sensor, receiver, mod].filter(Boolean).map(p => [p.id, p])).values()]; const errors = accuracyParts.map(p => fact(p, 'specs.accuracy_c'));
    checks.push(check('CHAIN_ACCURACY', errors.some(x => !finite(x) || x < 0) ? 'unknown' : errors.reduce((a, b) => a + b, 0) <= r.accuracy_required_c ? 'pass' : 'fail', `链路误差按已证实最大误差保守相加；要求 ≤${r.accuracy_required_c} °C`, accuracyParts.filter((p, i) => !finite(errors[i])).map(p => `${p.id}.specs.accuracy_c`), accuracyParts.flatMap(p => ids(p, 'specs.accuracy_c'))));
  }
  if (r.isolation_required === true) checks.push(requiredFactCheck(mod, 'specs.isolation', 'ISOLATION', v => v === true, '输入模块必须满足已声明的隔离要求'));
  const sw = fact(cpu, 'specs.supported_software_versions');
  checks.push(check('SOFTWARE_COMPATIBILITY', !r.software_version || !r.software_compatibility_confirmed || !Array.isArray(sw) ? 'unknown' : sw.includes(r.software_version) ? 'pass' : 'fail', '核对CPU制造商记录中的精确工程软件版本，并确认现场软件/固件组合', [!r.software_version ? 'software_version' : null, !r.software_compatibility_confirmed ? 'software_compatibility_confirmed' : null, !Array.isArray(sw) ? 'controller.specs.supported_software_versions' : null].filter(Boolean), ids(cpu, 'specs.supported_software_versions')));
  checks.push(...powerChecks(parts, bom, r));
  for (const [code, key, msg] of [['ENVIRONMENT_REQUIREMENTS', 'environment_confirmed', '温度、安装环境及防护要求待复核'], ['ACCESSORY_REQUIREMENTS', 'accessories_confirmed', '端子、配套附件及接线要求待复核']]) checks.push(check(code, r[key] ? 'pass' : 'unknown', r[key] ? `${msg}：用户已明确确认` : msg, r[key] ? [] : [key]));
  for (const id of r.must_use_product_ids) checks.push(check('MUST_USE_PRODUCT', bom.some(b => b.product_id === id) ? 'pass' : 'fail', `项目指定产品 ${id} 必须出现在方案BOM中`));
  return checks;
}
function powerChecks(parts, bom, r) {
  const result = []; const psu = parts.psu;
  if (!psu && !r.power_supply_confirmed) return [check('PSU_CATALOG_MISSING', 'unknown', '目录缺少电源或现场供电尚未确认', ['psu_product', 'power_supply_confirmed'])];
  const voltage = psu ? fact(psu, 'specs.output_voltage_v') : r.supply_voltage_v;
  result.push(check('SUPPLY_VOLTAGE', !finite(voltage) || !finite(r.supply_voltage_v) ? 'unknown' : voltage === r.supply_voltage_v ? 'pass' : 'fail', `供电 ${voltage ?? '未知'} V；需求 ${r.supply_voltage_v ?? '未知'} V`, !finite(voltage) || !finite(r.supply_voltage_v) ? ['supply_voltage_v', 'psu.specs.output_voltage_v'] : [], ids(psu, 'specs.output_voltage_v')));
  for (const p of Object.values(parts).filter(p => p && p.product_kind !== 'psu')) {
    const dependent = fact(p, 'specs.supply_dependent');
    if (dependent === true) result.push(!finite(voltage) ? check('COMPONENT_SUPPLY_VOLTAGE', 'unknown', `${p.model_name} 所接电源电压尚待确认`, ['supply_voltage_v', 'psu.specs.output_voltage_v'], ids(p, 'specs.supply_voltage_v')) : requiredFactCheck(p, 'specs.supply_voltage_v', 'COMPONENT_SUPPLY_VOLTAGE', v => v === voltage, `${p.model_name} 用电电压与所选电源核对`));
    else if (dependent !== false) result.push(check('COMPONENT_SUPPLY_DEPENDENCY', 'unknown', `${p.model_name} 是否由本电源供电尚未证实`, [`${p.id}.specs.supply_dependent`], ids(p, 'specs.supply_dependent')));
  }
  let load = r.known_load_w ?? null; const missing = []; const loadEvidence = [];
  if (load === null) {
    load = 0;
    for (const p of Object.values(parts).filter(p => p && p.product_kind !== 'psu')) {
      const dependent = fact(p, 'specs.supply_dependent'); const watts = fact(p, 'specs.nominal_power_w'); const amps = fact(p, 'specs.nominal_current_a'); const volts = fact(p, 'specs.supply_voltage_v');
      if (dependent === false) continue;
      if (dependent !== true) { missing.push(`${p.id}.specs.supply_dependent`); continue; }
      const power = finite(watts) && watts >= 0 ? watts : finite(amps) && amps >= 0 && finite(volts) && volts > 0 ? amps * volts : null;
      if (power === null) missing.push(`${p.id}.specs.nominal_power_w`); else load += power * (bom.find(b => b.product_id === p.id)?.quantity ?? 1);
      loadEvidence.push(...ids(p, 'specs.nominal_power_w', 'specs.nominal_current_a', 'specs.supply_voltage_v'));
    }
    if (missing.length) load = null;
  }
  if (psu) {
    const rated = ratedPower(psu); const required = load === null ? null : load * (1 + r.power_margin_pct / 100);
    result.push(check('POWER_LOAD_MARGIN', required === null || rated.value === null ? 'unknown' : rated.value >= required ? 'pass' : 'fail', `确认总负载 ${load ?? '未知'} W × (1 + ${r.power_margin_pct}%) = ${required ?? '未知'} W；额定 ${rated.value ?? '未知'} W`, [...missing, ...(rated.value === null ? [`${psu.id}.specs.rated_power_w`] : [])], [...rated.evidence_ids, ...loadEvidence]));
    if (r.min_rated_power_w != null) result.push(check('PSU_MIN_RATED_POWER', rated.value === null ? 'unknown' : rated.value >= r.min_rated_power_w ? 'pass' : 'fail', `硬性额定要求 ${r.min_rated_power_w} W；额定 ${rated.value ?? '未知'} W`, rated.value === null ? [`${psu.id}.specs.rated_power_w`] : [], rated.evidence_ids));
    const current = fact(psu, 'specs.rated_current_a');
    result.push(check('PSU_CURRENT_CAPACITY', required === null || !finite(voltage) || voltage <= 0 || !finite(current) ? 'unknown' : current >= required / voltage ? 'pass' : 'fail', '电源额定输出电流与含余量负载电流核对', required === null || !finite(current) ? ['known_load_w', `${psu.id}.specs.rated_current_a`] : [], ids(psu, 'specs.rated_current_a', 'specs.output_voltage_v')));
  } else result.push(check('EXTERNAL_SUPPLY_CAPACITY', 'unknown', '已确认外部供电，但尚无外部电源额定容量证据；已知负载不证明供电容量足够', ['external_supply_rated_power_w']));
  result.push(check('POWER_STARTUP_INRUSH', r.startup_load_confirmed ? 'pass' : 'unknown', r.startup_load_confirmed ? '用户已确认启动/浪涌负载与电源能力' : '名义负载不覆盖启动/浪涌：请确认启动行为', r.startup_load_confirmed ? [] : ['startup_load_confirmed']));
  return result;
}
/** Recompute a manually edited BOM; previous checks or technical_status are never accepted. */
export function evaluateCandidate(caseRecord, bom_items = [], products = [], evidence = []) {
  const r = validateRequirements(caseRecord.requirements ?? {}); const checks = [];
  const ps = products.map(p => verifyProduct(p, evidence)); const rows = [];
  for (const row of bom_items) {
    if (!Number.isInteger(row.quantity) || row.quantity <= 0 || row.quantity > 1e6) checks.push(check('BOM_QUANTITY', 'fail', 'BOM数量必须为正整数且不超过1000000', [], [], true, row.id));
    const p = ps.find(p => p.id === row.product_id);
    if (!p) { checks.push(check('BOM_PRODUCT_UNKNOWN', 'unknown', `物料 ${row.description ?? row.id} 尚未匹配目录`, ['product_id'], [], true, row.id)); continue; }
    const existing = rows.find(x => x.product_id === p.id);
    if (existing) existing.quantity += row.quantity; else rows.push({ ...row });
  }
  const selected = rows.map(b => ps.find(p => p.id === b.product_id));
  const mods = selected.filter(p => ['ai_module', 'rtd_module'].includes(p.product_kind));
  const sensors = selected.filter(p => p.product_kind === 'sensor'); const txs = selected.filter(p => p.product_kind === 'transmitter'); const cpus = selected.filter(p => p.product_kind === 'cpu'); const supplies = selected.filter(p => p.product_kind === 'psu');
  if (mods.length !== 1 || sensors.length > 1 || txs.length > 1 || cpus.length > 1 || supplies.length > 1) {
    checks.push(check('CONFIGURATION_STRUCTURE', mods.length === 0 ? 'unknown' : 'fail', '当前模板需一种输入模块、最多一种探头/变送器/CPU/电源；复杂混合配置需拆分案例复核', mods.length === 0 ? ['input_module'] : []));
    return { checks, technical_status: aggregateChecks(checks), unresolved: [...new Set(checks.flatMap(c => c.unknown_inputs))] };
  }
  const architecture = r.architecture === 'unknown' ? (mods[0].product_kind === 'rtd_module' ? 'direct_rtd' : 'transmitter_4_20') : r.architecture;
  if ((architecture === 'direct_rtd' && (mods[0].product_kind !== 'rtd_module' || txs.length)) || (architecture === 'transmitter_4_20' && mods[0].product_kind !== 'ai_module')) checks.push(check('ARCHITECTURE_STRUCTURE', 'fail', '实际BOM与所选信号架构冲突'));
  const parts = { module: mods[0], sensor: sensors[0] ?? null, transmitter: txs[0] ?? null, cpu: cpus[0] ?? null, psu: supplies[0] ?? null };
  // Accessories also participate in load accounting; no selected component disappears from it.
  for (const p of selected.filter(p => p.product_kind === 'accessory')) parts[`accessory_${p.id}`] = p;
  checks.push(...technicalChecks(parts, rows, { ...r, architecture }));
  for (const kind of ['sensor', ...(architecture === 'transmitter_4_20' ? ['transmitter'] : [])]) {
    const p = parts[kind]; const row = p && rows.find(x => x.product_id === p.id);
    if (row && r.points) checks.push(check('POINT_COMPONENT_QUANTITY', row.quantity >= r.points ? 'pass' : 'fail', `${kind} 数量 ${row.quantity}；温度点数 ${r.points}`));
  }
  if (parts.cpu && r.controller_article_number && parts.cpu.article_number !== r.controller_article_number) checks.push(check('CONTROLLER_ARTICLE_NUMBER', 'fail', 'BOM CPU订货号与项目指定CPU不一致', [], ids(parts.cpu, 'article_number')));
  return { checks, technical_status: aggregateChecks(checks), unresolved: [...new Set(checks.filter(c => c.mandatory && c.result === 'unknown').flatMap(c => c.unknown_inputs))] };
}
const specificity = { case_only: 4, customer: 3, template: 2, global: 1 };
function selectPolicies(policies, c, r) {
  const applicable = policies.map(validatePolicy).filter(p => p.enabled && !p.archived_at && (p.scope_type === 'global' || p.scope_id === String({ case_only: c.id, customer: c.customer_id, template: c.template_key }[p.scope_type] ?? '')) && Object.entries(p.conditions).every(([k, v]) => k === 'architecture' ? r.architecture === 'unknown' || r.architecture === v : r[k] === v));
  const groups = new Map(); for (const p of applicable) { const key = p.effect.kind; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(p); }
  const active = []; const conflicts = [];
  for (const [kind, ps] of groups) {
    const values = [...new Set(ps.map(p => p.effect.value ?? 'inventory'))];
    if (values.length < 2) { active.push(...ps); continue; }
    const best = Math.max(...ps.map(p => specificity[p.scope_type])); const scoped = ps.filter(p => specificity[p.scope_type] === best); const priority = Math.max(...scoped.map(p => p.priority)); const top = scoped.filter(p => p.priority === priority);
    const ambiguous = new Set(top.map(p => p.effect.value)).size > 1;
    conflicts.push({ effect_kind: kind, policy_ids: ps.map(p => p.id), resolution: ambiguous ? 'needs_review' : 'higher_specificity_or_priority', applied_policy_ids: ambiguous ? [] : top.map(p => p.id), message: ambiguous ? '同优先级相互矛盾的偏好均暂停计分，等待用户复核' : '按作用域具体程度和显式优先级选择偏好，矛盾项不累计' });
    if (!ambiguous) active.push(...top);
  }
  return { active, conflicts };
}
export function recommend(caseRecord, products = [], evidence = [], policies = []) {
  const r = validateRequirements(caseRecord.requirements ?? {}); const catalog_version = `catalog_${hash([products, evidence])}`;
  const base = { algorithm_version: ALGORITHM_VERSION, catalog_version, candidates: [], excluded: [], missing_inputs: [], policy_conflicts: [] };
  policies = policies.map(validatePolicy);
  const ps = products.map(p => verifyProduct(p, evidence)); const byKind = kind => ps.filter(p => p.product_kind === kind).sort((a, b) => a.id.localeCompare(b.id));
  const cpu = ps.find(p => p.product_kind === 'cpu' && p.article_number && p.article_number === r.controller_article_number) ?? null;
  const architectures = r.architecture === 'unknown' ? ['direct_rtd', 'transmitter_4_20'] : [r.architecture];
  if (!r.points) base.missing_inputs.push('points');
  for (const k of ['controller_family', 'controller_generation']) if (!r[k]) base.missing_inputs.push(k);
  if (!r.controller_article_number) base.missing_inputs.push('controller_article_number');
  for (const id of [...r.must_use_product_ids, ...r.existing_product_ids]) if (!products.some(p => p.id === id)) base.missing_inputs.push(`catalog.product:${id}`);
  const sensors = byKind('sensor'); const transmitters = byKind('transmitter'); const supplies = byKind('psu'); let enumerated = 0;
  for (const architecture of architectures) {
    const selected = selectPolicies(policies, caseRecord, { ...r, architecture });
    for (const conflict of selected.conflicts) if (!base.policy_conflicts.some(x => canonical(x) === canonical(conflict))) base.policy_conflicts.push(conflict);
    const modules = byKind(architecture === 'direct_rtd' ? 'rtd_module' : 'ai_module');
    if (!modules.length) { base.missing_inputs.push(`catalog.${architecture === 'direct_rtd' ? 'rtd_module' : 'ai_module'}`); continue; }
    // Bound enumeration; must-use/installed IDs are considered first within each dimension.
    const prioritize = arr => [...arr].sort((a, b) => Number(r.must_use_product_ids.includes(b.id)) - Number(r.must_use_product_ids.includes(a.id)) || Number(r.existing_product_ids.includes(b.id)) - Number(r.existing_product_ids.includes(a.id)) || a.id.localeCompare(b.id)).slice(0, 4);
    for (const mod of prioritize(modules)) for (const sensor of (sensors.length ? prioritize(sensors) : [null])) for (const tx of (architecture === 'transmitter_4_20' ? transmitters.length ? prioritize(transmitters) : [null] : [null])) for (const psu of (r.power_supply_confirmed ? [null] : supplies.length ? prioritize(supplies) : [null])) {
      if (++enumerated > 128) break;
      const parts = { cpu, module: mod, sensor, transmitter: tx, psu }; const rr = { ...r, architecture }; const required = calculateRequiredCapacity(rr); const n = fact(mod, 'specs.channels');
      const moduleQty = required !== null && Number.isInteger(n) && n > 0 ? Math.ceil(required / n) : 1;
      const bom = [cpu && makeBom(cpu, 1, rr), makeBom(mod, moduleQty, rr), sensor && makeBom(sensor, rr.points ?? 1, rr), tx && makeBom(tx, rr.points ?? 1, rr), psu && makeBom(psu, 1, rr)].filter(Boolean);
      const checks = technicalChecks(parts, bom, rr); const technical_status = aggregateChecks(checks);
      const candidate = { id: `cand_${hash([architecture, ...Object.values(parts).filter(Boolean).map(p => p.id)])}`, architecture, name: `${architecture === 'direct_rtd' ? 'PT100直连RTD' : 'PT100 → 4–20mA'} · ${mod.model_name}`, bom_items: bom, checks, technical_status, score: 0, contributions: [], unresolved: [...new Set(checks.filter(c => c.result === 'unknown' && c.mandatory).flatMap(c => c.unknown_inputs))], review_status: 'pending_review', cost_status: '待询价', catalog_version };
      for (const p of selected.active) {
        if (p.conditions.architecture && p.conditions.architecture !== architecture) continue;
        const match = p.effect.kind === 'prefer_architecture' ? p.effect.value === architecture : p.effect.kind === 'prefer_product' ? bom.some(b => b.product_id === p.effect.value) : p.effect.kind === 'prefer_manufacturer' ? Object.values(parts).some(x => x && fact(x, 'manufacturer') === p.effect.value) : bom.some(b => b.retained_quantity > 0);
        if (match) { candidate.score += p.effect.weight; candidate.contributions.push({ policy_id: p.id ?? null, label: p.name, delta: p.effect.weight, source_feedback_id: p.created_from_feedback_id }); }
      }
      (technical_status === 'FAIL' ? base.excluded : base.candidates).push(candidate);
    }
  }
  const compare = (a, b) => (a.technical_status === b.technical_status ? 0 : a.technical_status === 'PASS' ? -1 : 1) || b.score - a.score || a.id.localeCompare(b.id);
  base.candidates.sort(compare); base.candidates = base.candidates.slice(0, 3); base.excluded.sort((a, b) => a.id.localeCompare(b.id)); base.excluded = base.excluded.slice(0, 24);
  if (enumerated > 128) base.missing_inputs.push('catalog.enumeration_limited:128');
  if (!base.candidates.length) base.missing_inputs.push('没有满足现有证据和硬性约束的可用候选，请核实目录、排除项和需求');
  base.missing_inputs = [...new Set([...base.missing_inputs, ...base.candidates.flatMap(c => c.unresolved)])];
  return base;
}
