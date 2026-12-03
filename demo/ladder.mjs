import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const html = readFileSync(new URL('../workbench/standalone/tt-diff-01.html', import.meta.url), 'utf8');
const core = /<script id="truth-table-core">([\s\S]+?)<\/script>/.exec(html)[1];
const compare = runInNewContext(core + '\ntruthTables.compare;');
const fixture = name => JSON.parse(readFileSync(new URL(
  '../workbench/fixtures/tt-diff/' + name + '.json', import.meta.url), 'utf8'));

function truthTable({inputs, output, parallelBranches}) {
  const rows = Array.from({length: 2 ** inputs.length}, (_, index) => {
    const binary = index.toString(2).padStart(inputs.length, '0');
    const on = new Set(inputs.filter((_, position) => binary[position] === '1'));
    const energized = parallelBranches.some(series => series.every(contact => on.has(contact)));
    return {in: binary, out: energized ? '1' : '0'};
  });
  return JSON.stringify({schema: 'tt-diff/1', inputs, output, rows});
}

const expected = truthTable(fixture('and-correct'));
const incorrect = compare(expected, truthTable(fixture('or-wrong')));
const corrected = compare(expected, truthTable(fixture('and-correct')));
assert.equal(incorrect.status, 'mismatch');
assert.equal(incorrect.mismatchCount, 2);
assert.equal(incorrect.firstDifference.input, '01');
assert.equal(corrected.status, 'match');
console.log(JSON.stringify({
  dataset: 'synthetic_demo',
  incorrect,
  explanation: 'Two parallel contacts implement OR. For the AND requirement, place both contacts in series.',
  corrected,
}, null, 2));
