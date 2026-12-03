import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

const artifact = new URL('../standalone/tt-diff-01.html', import.meta.url);
const html = readFileSync(artifact, 'utf8').replace(/\r\n/g, '\n');
const scripts = [...html.matchAll(/<script id="([^"]+)">([\s\S]*?)<\/script>/g)];
const core = scripts.find(([, id]) => id === 'truth-table-core')[2];
const scriptContext = {};
runInNewContext(core, scriptContext, { filename: 'tt-diff-01.html (core)' });
// Compile the actual UI body without running DOM operations.
runInNewContext('(() => {' + scripts.find(([, id]) => id === 'truth-table-ui')[2] + '})', {});
const compare = runInNewContext('truthTables.compare', scriptContext);
const json = JSON.stringify;
const schema = 'tt-diff/1';
const named = ['A', 'B'];

function table(bits, inputs = named) {
  return {
    schema,
    inputs,
    output: 'Y',
    rows: [...bits].map((out, index) => ({ in: index.toString(2).padStart(inputs.length, '0'), out }))
  };
}

function result(expected, actual) {
  // Round-trip the VM result before comparing objects from different realms.
  return JSON.parse(json(compare(json(expected), json(actual))));
}

const and = '0001';

test('standalone artifact has exact inline allowlist hashes and no runtime resource loading', () => {
  const csp = html.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const hash = body => "'sha256-" + createHash('sha256').update(body).digest('base64') + "'";
  const style = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  assert.equal(scripts.length, 2);
  assert.equal(csp, [
    "default-src 'none'",
    'script-src ' + scripts.map(([, , body]) => hash(body)).join(' '),
    'style-src ' + hash(style),
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; '));
  assert.doesNotMatch(html, /(?:\b(?:src|href|action)\s*=|\b(?:fetch|import|XMLHttpRequest|WebSocket|evaluateChallenge|compareStep|OurBool)\b|https?:)/i);
  assert.doesNotMatch(html, /\binnerHTML\b/);
});

test('all rows match', () => {
  const outcome = result(table(and), table(and));
  assert.equal(outcome.status, 'match');
  assert.equal(outcome.firstDifference, null);
  assert.equal(outcome.mismatchCount, 0);
  assert.equal(outcome.rowCount, 4);
});

for (const [label, bits, count] of [['OR', '0111', 2], ['B only', '0101', 1], ['NC A in series with NO B', '0100', 2]]) {
  test(label + ' has deterministic first mismatch at 01', () => {
    const outcome = result(table(and), table(bits));
    assert.equal(outcome.status, 'mismatch');
    assert.deepEqual(outcome.firstDifference, { input: '01', expected: '0', actual: '1' });
    assert.equal(outcome.mismatchCount, count);
  });
}

test('independently permuted expected and actual rows preserve canonical comparison', () => {
  const expected = table(and);
  const actual = table('0111');
  expected.rows.reverse();
  actual.rows = [3, 0, 2, 1].map(index => actual.rows[index]);
  assert.deepEqual(result(expected, actual), result(table(and), table('0111')));
});

test('JSON member reordering at the table and row levels preserves comparison', () => {
  const { inputs, output, rows } = table('0111');
  const reordered = json({ rows: rows.map(row => ({ out: row.out, in: row.in })), output, inputs, schema });
  assert.notEqual(reordered, json(table('0111')));
  assert.deepEqual(JSON.parse(json(compare(json(table(and)), reordered))), result(table(and), table('0111')));
});

test('three-bit first mismatch is 110', () => {
  const names = ['A', 'B', 'C'];
  const outcome = result(table('00000001', names), table('00000011', names));
  assert.deepEqual(outcome.firstDifference, { input: '110', expected: '0', actual: '1' });
  assert.equal(outcome.mismatchCount, 1);
});

test('minimum width and maximum width are valid, including leading zero keys', () => {
  const minimum = result(table('01', ['A']), table('01', ['A']));
  assert.equal(minimum.rowCount, 2);
  assert.deepEqual(minimum, { status: 'match', rowCount: 2, mismatchCount: 0, firstDifference: null, inputs: ['A'] });
  const names = Array.from({ length: 10 }, (_, index) => 'X' + index);
  const expected = table('0'.repeat(1024), names);
  const actual = table('0'.repeat(2) + '1' + '0'.repeat(1021), names);
  actual.rows.reverse();
  const outcome = result(expected, actual);
  assert.equal(outcome.rowCount, 1024);
  assert.equal(outcome.status, 'mismatch');
  assert.equal(outcome.mismatchCount, 1);
  assert.deepEqual(outcome.firstDifference, { input: '0000000010', expected: '0', actual: '1' });
});

const invalidCases = [
  ['invalid JSON', 'INVALID_JSON', () => compare('{', json(table(and)))],
  ['wrong schema', 'TABLE_SCHEMA', () => result(table(and), { ...table(and), schema: 'tt-diff/2' })],
  ['unknown field', 'TABLE_SCHEMA', () => result(table(and), { ...table(and), extra: true })],
  ['zero inputs', 'INPUT_WIDTH', () => result(table(and), table('', []))],
  ['eleven inputs with all rows supplied', 'INPUT_WIDTH', () => result(table(and), table('0'.repeat(2048), Array.from({ length: 11 }, (_, i) => 'I' + i)))],
  ['duplicate input names', 'INPUT_NAMES', () => result(table(and), table(and, ['A', 'A']))],
  ['blank output name', 'OUTPUT_NAME', () => result(table(and), { ...table(and), output: '  ' })],
  ['rows is not an array', 'ROWS_TYPE', () => result(table(and), { ...table(and), rows: {} })],
  ['empty rows', 'MISSING_ROWS', () => result(table(and), table(''))],
  ['missing row', 'MISSING_ROWS', () => result(table(and), table('000'))],
  ['extra row', 'EXTRA_ROWS', () => result(table(and), table('00010'))],
  ['duplicate row', 'DUPLICATE_ROW', () => withRow({ in: '01', out: '1' })],
  ['wrong row width', 'ROW_INPUT', () => withRow({ in: '001', out: '1' })],
  ['newline in row input', 'ROW_INPUT', () => withRow({ in: '1\n', out: '1' })],
  ['nonbinary row input', 'ROW_INPUT', () => withRow({ in: '1a', out: '1' })],
  ['extra row field', 'ROW_SHAPE', () => withRow({ in: '11', out: '1', comment: 'example' })],
  ['null row', 'ROW_SHAPE', () => withRow(null)],
  ['unknown output', 'ROW_OUTPUT', () => withRow({ in: '11', out: 'X' })],
  ['numeric output', 'ROW_OUTPUT', () => withRow({ in: '11', out: 1 })],
  ['different width across otherwise valid tables', 'TABLE_MISMATCH', () => result(table(and), table('01', ['A']))],
  ['different input names', 'TABLE_MISMATCH', () => result(table(and), table(and, ['A', 'C']))],
  ['different input order', 'TABLE_MISMATCH', () => result(table(and), table(and, ['B', 'A']))],
  ['different output names', 'TABLE_MISMATCH', () => result(table(and), { ...table(and), output: 'Z' })]
];

function withRow(row) {
  const actual = table(and);
  actual.rows[3] = row;
  return result(table(and), actual);
}

for (const [label, code, run] of invalidCases) {
  test(label + ' produces ' + code, () => {
    const outcome = run();
    assert.equal(outcome.status, 'invalid');
    assert.ok(outcome.errors.some(issue => issue.code === code));
    assert.equal(outcome.firstDifference, undefined);
  });
}

test('two invalid tables preserve error attribution', () => {
  const { errors } = compare('{', json(table('000')));
  assert.deepEqual(Array.from(errors, error => error.label), ['expected', 'actual']);
});

const collisionMessage = 'JSON 第 3 行、第 3 列的字段 "output" 与 "inputs" 第 2 项同名（"B"）。';
const conflictText = () => json({ schema, output: 'B', inputs: named, rows: table(and).rows }, null, 2);

for (const sides of [['expected', 'actual'], ['expected'], ['actual']]) {
  test('input/output name collision prevents comparison: ' + sides.join(' and '), () => {
    const valid = json(table(and));
    const conflicting = conflictText();
    // A decoded name collision is still a collision when the member and value use escapes.
    const escaped = conflicting.replace('"output": "B"', '"\\u006futput": "\\u0042"').replaceAll('\n', '\r\n');
    const outcome = compare(sides.includes('expected') ? conflicting : valid,
      sides.includes('actual') ? escaped : valid);
    assert.equal(outcome.status, 'invalid');
    assert.deepEqual(JSON.parse(json(outcome)), {
      status: 'invalid',
      errors: sides.map(label => ({ label, code: 'OUTPUT_INPUT_COLLISION', message: collisionMessage }))
    });
  });
}

const { QA_PLAYWRIGHT: playwright, TIA_TUTOR_TEST_CHROME: chrome } = process.env;
test('Chrome opened from disk rejects both conflicting tables without a comparison or external requests', {
  skip: !playwright || !chrome, timeout: 30000
}, async () => {
  const { chromium } = await import(pathToFileURL(playwright).href);
  const browser = await chromium.launch({ executablePath: chrome, headless: true });
  try {
    const page = await browser.newPage({ offline: true });
    const pageErrors = [];
    const externalRequests = [];
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('request', request => {
      if (request.url() !== artifact.href) externalRequests.push(request.url());
    });
    await page.goto(artifact.href);
    assert.equal(await page.locator('#outcome').innerText(), '两表一致');
    for (const id of ['expected', 'actual']) await page.locator('#' + id).fill(conflictText());
    await page.getByRole('button', { name: '比较真值表' }).click();
    assert.equal(await page.locator('#result').getAttribute('data-state'), 'invalid');
    assert.equal(await page.locator('#outcome').innerText(), '输入无效');
    assert.deepEqual(await page.locator('#errors li').allInnerTexts(), ['期望表', '实际表'].map(label =>
      label + ' · OUTPUT_INPUT_COLLISION · ' + collisionMessage));
    assert.equal(await page.locator('textarea[aria-invalid="true"]').count(), 2);
    assert.equal(await page.locator('#note').isVisible(), false);
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(externalRequests, []);
  } finally {
    await browser.close();
  }
});

const duplicateMembers = [
  ['repeated header output', 'expected', 'output', '"output":"Y"', '"output":"Q","output":"Y"'],
  ['repeated row key in', 'actual', 'in', '"in":"01","out":"0"', '"in":"00","in":"01","out":"0"'],
  ['repeated row key out', 'actual', 'out', '"in":"01","out":"0"', '"in":"01","out":"1","out":"0"'],
  ['escaped repeated out', 'actual', 'out', '"in":"01","out":"0"', '"in":"01","out":"1","o\\u0075t":"0"'],
  ['escaped first output key', 'actual', 'output', '"output":"Y"', '"\\u006futput":"Q","output":"Y"']
];

for (const [name, side, field, search, replacement] of duplicateMembers) {
  test(name + ' is rejected before comparing values', () => {
    const reference = json(table(and));
    const ambiguous = reference.replace(search, replacement);
    assert.notEqual(ambiguous, reference);
    const outcome = side === 'expected' ? compare(ambiguous, reference) : compare(reference, ambiguous);
    assert.equal(outcome.status, 'invalid');
    assert.equal(outcome.firstDifference, undefined);
    assert.equal(outcome.errors.length, 1);
    assert.equal(outcome.errors[0].label, side);
    assert.equal(outcome.errors[0].code, 'DUPLICATE_MEMBER');
    assert.ok(outcome.errors[0].message.includes('重复了字段 ' + json(field)));
  });
}

test('duplicate property reports its second spelling location with LF and CRLF', () => {
  const reference = json(table(and), null, 2);
  const ambiguous = reference.replace('  "output": "Y",', '  "output": "Q",\n  "\\u006futput": "Y",');
  assert.notEqual(ambiguous, reference);
  for (const text of [ambiguous, ambiguous.replaceAll('\n', '\r\n')]) {
    const outcome = compare(reference, text);
    assert.equal(outcome.status, 'invalid');
    assert.equal(outcome.errors[0].message, 'JSON 第 8 行、第 3 列重复了字段 "output"。');
  }
});

test('ordinary repeated row keys, escaped aliases and punctuation within strings stay valid', () => {
  const expected = table(and, ['A\\":{', 'B}:']);
  expected.output = 'Y "yes": {\\}';
  const reference = json(expected);
  const actual = reference.replace('"schema":', '"\\u0073chema":')
    .replaceAll('"in":', '"i\\u006e":').replaceAll('"out":', '"o\\u0075t":');
  assert.notEqual(actual, reference);
  const outcome = compare(reference, actual);
  assert.equal(outcome.status, 'match');
  assert.equal(outcome.rowCount, 4);
  assert.deepEqual(Array.from(outcome.inputs), expected.inputs);
});

function syntheticLad(name) {
  return JSON.parse(readFileSync(new URL('../fixtures/tt-diff/' + name + '.json', import.meta.url), 'utf8'));
}

function independentOutputs(fixture) {
  return ['00', '01', '10', '11'].map(bits => {
    const state = { A: bits[0] === '1', B: bits[1] === '1' };
    return fixture.parallelBranches.some(series => series.every(name => state[name])) ? '1' : '0';
  }).join('');
}

test('independently evaluate synthetic series and parallel LAD fixtures', () => {
  const correct = syntheticLad('and-correct');
  const wrong = syntheticLad('or-wrong');
  assert.equal(correct.source, 'synthetic_demo');
  assert.equal(wrong.source, 'synthetic_demo');
  assert.equal(independentOutputs(correct), '0001');
  assert.equal(independentOutputs(wrong), '0111');
  assert.equal(result(table(independentOutputs(correct)), table(independentOutputs(wrong))).firstDifference.input, '01');
});
