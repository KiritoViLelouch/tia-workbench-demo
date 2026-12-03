// Explicit synthetic test catalog. Nothing here is exported to production seed/catalog.
export function fixture() {
  const common = { manufacturer: 'TEST ONLY', product_family: 'S7-1200', generation: 'G2', data_status: 'manufacturer_supported', inventory_quantity: 0, is_test_fixture: true };
  const supply = { supply_dependent: true, supply_voltage_v: 24, nominal_power_w: 2 };
  const range = { temperature_min_c: -100, temperature_max_c: 250, accuracy_c: 0.1 };
  const relation = [{ controller_family: 'S7-1200', controller_generation: 'G2', topology: 'local_extension', compatible: true }];
  const products = [
    { ...common, id: 'cpu', model_name: 'TEST CPU', article_number: 'TEST-CPU', product_kind: 'cpu', specs: { ...supply, max_extension_modules: 8, supported_software_versions: ['TEST-SW1'] } },
    { ...common, id: 'rtdA', model_name: 'TEST RTD A', article_number: 'TEST-RTD-A', product_kind: 'rtd_module', compatibility: relation, specs: { ...supply, ...range, channels: 4, input_types: ['PT100'], wiring: ['2', '3', '4'], channel_group_size: 1, isolation: true } },
    { ...common, id: 'rtdB', model_name: 'TEST RTD B', article_number: 'TEST-RTD-B', product_kind: 'rtd_module', compatibility: relation, inventory_quantity: 5, specs: { ...supply, ...range, channels: 4, input_types: ['PT100'], wiring: ['2', '3', '4'], channel_group_size: 1, isolation: true } },
    { ...common, id: 'ai', model_name: 'TEST AI', article_number: 'TEST-AI', product_kind: 'ai_module', compatibility: relation, specs: { ...supply, channels: 4, input_types: ['4-20mA'], channel_group_size: 1, accuracy_c: 0.1, isolation: true, loop_supply: ['module'] } },
    { ...common, id: 'sensor', model_name: 'TEST PT100', article_number: 'TEST-SENSOR', product_kind: 'sensor', specs: { ...range, sensor_type: 'PT100', wiring: ['3'], supply_dependent: false } },
    { ...common, id: 'tx', model_name: 'TEST TRANSMITTER', article_number: 'TEST-TX', product_kind: 'transmitter', specs: { ...supply, ...range, input_types: ['PT100'], output_types: ['4-20mA'], wiring: ['3'], loop_supply: ['external_24v', 'module'] } },
    { ...common, id: 'psu', model_name: 'TEST PSU', article_number: 'TEST-PSU', product_kind: 'psu', specs: { output_voltage_v: 24, rated_current_a: 4, rated_power_w: 96 } },
  ];
  const evidence = [];
  for (const p of products) for (const [attribute_path, claimed_value] of [['manufacturer', p.manufacturer], ['article_number', p.article_number], ['product_family', p.product_family], ['generation', p.generation], ...(p.compatibility ? [['compatibility', p.compatibility]] : []), ...Object.entries(p.specs).map(([k, v]) => [`specs.${k}`, v])]) evidence.push({ id: `ev-${p.id}-${attribute_path}`, product_id: p.id, attribute_path, claimed_value: structuredClone(claimed_value), unit: null, source_type: 'manufacturer_datasheet', source_url_or_file: 'fixture://explicit-synthetic-test-catalog', source_version: 'TEST ONLY 1', retrieved_at: '2026-11-17T00:00:00Z', reviewed_by_user_at: null, confidence_state: 'verified', note: 'Synthetic fixture, never an actual manufacturer SKU' });
  const requirements = { controller_article_number: 'TEST-CPU', controller_family: 'S7-1200', controller_generation: 'G2', topology: 'local_extension', points: 3, temperature_min_c: -50, temperature_max_c: 200, architecture: 'direct_rtd', sensor_wiring: '3', supply_voltage_v: 24, loop_supply: 'external_24v', accuracy_required_c: 1, isolation_required: true, known_load_w: 10, power_margin_pct: 20, spare_mode: 'none', spare_pct: 0, startup_load_confirmed: true, environment_confirmed: true, accessories_confirmed: true, software_version: 'TEST-SW1', software_compatibility_confirmed: true, scaling_confirmed: true };
  const c = { id: 'case1', title: 'TEST ONLY', template_key: 'temperature_acquisition', customer_id: 'cust1', requirements };
  return { products, evidence, c };
}
