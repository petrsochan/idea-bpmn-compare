import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDmn } from '../../src/dmn/load.js';
import { diffTable, normalizeCell } from '../../src/dmn/table-diff.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Builds a one-decision DMN 1.3 file. inputs: [{ id, expr, label?, typeRef? }], outputs: [{ id, name, label? }],
 * rules: [{ id?, in: [text], out: [text], description? }].
 */
function dmn({ hitPolicy, aggregation, inputs, outputs, rules }) {
  const attrs = (hitPolicy ? ` hitPolicy="${hitPolicy}"` : '') + (aggregation ? ` aggregation="${aggregation}"` : '');
  const input = (i) => `<input id="${i.id}"${i.label ? ` label="${esc(i.label)}"` : ''}>`
    + `<inputExpression id="${i.id}_e" typeRef="${i.typeRef || 'string'}"><text>${esc(i.expr)}</text></inputExpression></input>`;
  const output = (o) => `<output id="${o.id}" name="${o.name}"${o.label ? ` label="${esc(o.label)}"` : ''} typeRef="string"/>`;
  const entries = (tag, list) => list.map((t) => `<${tag}><text>${esc(t)}</text></${tag}>`).join('');
  const rule = (r) => `<rule${r.id ? ` id="${r.id}"` : ''}>`
    + (r.description ? `<description>${esc(r.description)}</description>` : '')
    + entries('inputEntry', r.in) + entries('outputEntry', r.out) + '</rule>';

  return `<?xml version="1.0" encoding="UTF-8"?>
<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="Defs" name="d" namespace="urn:t">
  <decision id="D" name="D">
    <decisionTable id="T"${attrs}>
      ${inputs.map(input).join('')}
      ${outputs.map(output).join('')}
      ${rules.map(rule).join('')}
    </decisionTable>
  </decision>
</definitions>`;
}

async function table(spec) {
  const { definitions } = await parseDmn(dmn(spec));
  return definitions.drgElement[0].decisionLogic;
}

const IN = { id: 'In_Amount', expr: 'amount' };
const OUT = { id: 'Out_Ok', name: 'ok' };
const base = (extra = {}) => ({
  inputs: [IN],
  outputs: [OUT],
  rules: [
    { id: 'R1', in: ['< 1000'], out: ['"a"'] },
    { id: 'R2', in: ['< 3000'], out: ['"b"'] },
    { id: 'R3', in: ['< 4000'], out: ['"c"'] }
  ],
  ...extra
});
const rule = (diff, id) => diff.rules.find((r) => r.id === id);
const kinds = (diff, id) => [...rule(diff, id).kinds].sort();

test('an edited cell is changed, with old and new text', async () => {
  const o = await table(base());
  const n = await table(base({ rules: base().rules.map((r) => (r.id === 'R2' ? { ...r, in: ['< 5000'] } : r)) }));
  const d = diffTable(o, n);
  assert.deepEqual(rule(d, 'R2').cells.get('In_Amount'), { old: '< 3000', new: '< 5000', changed: true });
  assert.deepEqual([...rule(d, 'R2').kinds], ['changed']);
  assert.equal(rule(d, 'R1').kinds.size, 0);
});

test('whitespace inside a cell is not a change', async () => {
  const o = await table(base({ rules: [{ id: 'R1', in: ['<  3000 '], out: ['"a"'] }] }));
  const n = await table(base({ rules: [{ id: 'R1', in: ['< 3000'], out: ['"a"'] }] }));
  assert.equal(rule(diffTable(o, n), 'R1').kinds.size, 0);
});

test('an empty cell reads as -', () => {
  assert.equal(normalizeCell(''), '-');
  assert.equal(normalizeCell(undefined), '-');
  assert.equal(normalizeCell(' - '), '-');
  assert.equal(normalizeCell('  a \n b '), 'a b');
});

test('added and removed rules', async () => {
  const o = await table(base());
  const n = await table(base({
    rules: [
      { id: 'R1', in: ['< 1000'], out: ['"a"'] },
      { id: 'R2', in: ['< 3000'], out: ['"b"'] },
      { id: 'R4', in: ['< 9000'], out: ['"d"'] }
    ]
  }));
  const d = diffTable(o, n);
  assert.deepEqual(d.rules.map((r) => r.id), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(kinds(d, 'R4'), ['added']);
  assert.equal(rule(d, 'R4').number, 3);
  assert.deepEqual(kinds(d, 'R3'), ['removed']);
  assert.equal(rule(d, 'R3').number, null);
  assert.equal(rule(d, 'R3').oldNumber, 3);
});

test('only the rule that moved is moved', async () => {
  const mk = (ids) => base({ rules: ids.map((id) => ({ id, in: [id], out: ['"x"'] })) });
  const o = await table(mk(['R1', 'R2', 'R3', 'R4', 'R5']));
  const n = await table(mk(['R5', 'R1', 'R2', 'R3', 'R4']));
  const d = diffTable(o, n);
  assert.deepEqual(d.rules.filter((r) => r.kinds.size).map((r) => r.id), ['R5']);
  assert.deepEqual([...rule(d, 'R5').kinds], ['layout']);
  assert.equal(rule(d, 'R5').oldNumber, 5);
  assert.equal(rule(d, 'R5').number, 1);
});

test('a reordered column changes no rule', async () => {
  const a = { id: 'In_A', expr: 'a' };
  const b = { id: 'In_B', expr: 'b' };
  const o = await table({ inputs: [a, b], outputs: [OUT], rules: [{ id: 'R1', in: ['x', 'y'], out: ['"a"'] }] });
  const n = await table({ inputs: [b, a], outputs: [OUT], rules: [{ id: 'R1', in: ['y', 'x'], out: ['"a"'] }] });
  const d = diffTable(o, n);
  assert.deepEqual(d.columns.map((c) => c.id), ['In_B', 'In_A', 'Out_Ok']);
  assert.ok(d.columns.every((c) => c.kind === 'unchanged'));
  assert.equal(rule(d, 'R1').kinds.size, 0);
});

test('an added column is one change and changes no rule', async () => {
  const o = await table(base());
  const n = await table(base({
    inputs: [IN, { id: 'In_Region', expr: 'region' }],
    rules: base().rules.map((r, i) => ({ ...r, in: [...r.in, i === 0 ? '"EU"' : ''] }))
  }));
  const d = diffTable(o, n);
  assert.equal(d.columns.find((c) => c.id === 'In_Region').kind, 'added');
  assert.ok(d.rules.every((r) => !r.kinds.has('changed')));
  assert.deepEqual(rule(d, 'R1').cells.get('In_Region'), { old: null, new: '"EU"', changed: true });
  assert.equal(rule(d, 'R2').cells.get('In_Region').new, '-');
});

test('a removed column is listed after its old left neighbour', async () => {
  const cols = [{ id: 'In_A', expr: 'a' }, { id: 'In_B', expr: 'b' }, { id: 'In_C', expr: 'c' }];
  const o = await table({ inputs: cols, outputs: [OUT], rules: [{ id: 'R1', in: ['x', 'y', 'z'], out: ['"a"'] }] });
  const n = await table({ inputs: [cols[0], cols[2]], outputs: [OUT], rules: [{ id: 'R1', in: ['x', 'z'], out: ['"a"'] }] });
  const d = diffTable(o, n);
  assert.deepEqual(d.columns.map((c) => c.id), ['In_A', 'In_B', 'In_C', 'Out_Ok']);
  assert.equal(d.columns[1].kind, 'removed');
  assert.deepEqual(rule(d, 'R1').cells.get('In_B'), { old: 'y', new: null, changed: true });
  assert.equal(rule(d, 'R1').kinds.size, 0);
});

test('a renamed column header is changed', async () => {
  const o = await table(base({ inputs: [{ ...IN, label: 'Amount' }] }));
  const n = await table(base({ inputs: [{ ...IN, label: 'Total amount' }] }));
  const col = diffTable(o, n).columns[0];
  assert.deepEqual(col.label, { old: 'Amount', new: 'Total amount', changed: true });
  assert.equal(col.kind, 'changed');
});

test('hit policy change', async () => {
  const o = await table(base());
  const n = await table(base({ hitPolicy: 'FIRST' }));
  const d = diffTable(o, n);
  assert.deepEqual(d.hitPolicy, { old: 'UNIQUE', new: 'FIRST', changed: true });
  assert.equal(d.orderMatters, true);
  assert.equal(diffTable(o, o).orderMatters, false);
});

test('an annotation change makes the rule changed', async () => {
  const o = await table(base({ rules: [{ id: 'R1', in: ['x'], out: ['"a"'], description: 'old note' }] }));
  const n = await table(base({ rules: [{ id: 'R1', in: ['x'], out: ['"a"'], description: 'new note' }] }));
  const r = rule(diffTable(o, n), 'R1');
  assert.deepEqual(r.annotation, { old: 'old note', new: 'new note', changed: true });
  assert.deepEqual([...r.kinds], ['changed']);
});

test('rules without ids are matched by position among the id-less rules', async () => {
  const mk = (second) => base({
    rules: [{ id: 'R1', in: ['a'], out: ['"a"'] }, { in: ['b'], out: ['"b"'] }, { in: [second], out: ['"c"'] }]
  });
  const d = diffTable(await table(mk('c')), await table(mk('d')));
  assert.equal(d.rules.length, 3);
  assert.deepEqual(d.rules.map((r) => [...r.kinds]), [[], [], ['changed']]);
});

test('a rule with fewer entries than columns reads the missing cells as -', async () => {
  const o = await table(base({ rules: [{ id: 'R1', in: ['x'], out: [] }] }));
  const n = await table(base({ rules: [{ id: 'R1', in: ['x'], out: ['"a"'] }] }));
  const r = rule(diffTable(o, n), 'R1');
  assert.deepEqual(r.cells.get('Out_Ok'), { old: '-', new: '"a"', changed: true });
  assert.deepEqual([...r.kinds], ['changed']);
});

test('a missing table on one side: everything added', async () => {
  const d = diffTable(null, await table(base()));
  assert.ok(d.columns.every((c) => c.kind === 'added'));
  assert.ok(d.rules.every((r) => [...r.kinds].join() === 'added'));
  assert.deepEqual(d.hitPolicy, { old: null, new: 'UNIQUE', changed: true });
});

test('a missing table on one side: everything removed', async () => {
  const d = diffTable(await table(base()), null);
  assert.ok(d.columns.every((c) => c.kind === 'removed'));
  assert.ok(d.rules.every((r) => [...r.kinds].join() === 'removed' && r.number === null));
});

test('300 rules x 15 columns are compared in under 200 ms', () => {
  const make = (shift) => ({
    hitPolicy: 'FIRST',
    input: Array.from({ length: 10 }, (_, i) => ({ id: `I${i}`, inputExpression: { text: `e${i}` } })),
    output: Array.from({ length: 5 }, (_, i) => ({ id: `O${i}`, name: `o${i}` })),
    rule: Array.from({ length: 300 }, (_, r) => {
      const id = `R${(r + shift) % 300}`;
      return {
        id,
        inputEntry: Array.from({ length: 10 }, (_, c) => ({ text: `${id}-${c}` })),
        outputEntry: Array.from({ length: 5 }, (_, c) => ({ text: `"${id}-${c}"` }))
      };
    })
  });
  const start = performance.now();
  const d = diffTable(make(0), make(7));
  const elapsed = performance.now() - start;
  assert.equal(d.rules.length, 300);
  assert.ok(elapsed < 200, `took ${elapsed} ms`);
});

test('whitespace inside an annotation is not a change', async () => {
  const mk = (description) => base({ rules: [{ id: 'R1', in: ['x'], out: ['"a"'], description }] });
  const r = rule(diffTable(await table(mk('a  note ')), await table(mk('a note'))), 'R1');
  assert.equal(r.annotation.changed, false);
  assert.equal(r.kinds.size, 0);
});

test('an aggregation change', async () => {
  const o = await table(base({ hitPolicy: 'COLLECT', aggregation: 'SUM' }));
  const n = await table(base({ hitPolicy: 'COLLECT', aggregation: 'MAX' }));
  const d = diffTable(o, n);
  assert.deepEqual(d.aggregation, { old: 'SUM', new: 'MAX', changed: true });
  assert.equal(d.hitPolicy.changed, false);
});

test('consecutive removed rules keep their old order after their predecessor', async () => {
  const mk = (ids) => base({ rules: ids.map((id) => ({ id, in: [id], out: ['"x"'] })) });
  const o = await table(mk(['R1', 'R2', 'R3', 'R4']));
  const n = await table(mk(['R1', 'R4']));
  const d = diffTable(o, n);
  assert.deepEqual(d.rules.map((r) => r.id), ['R1', 'R2', 'R3', 'R4']);
  assert.deepEqual(kinds(d, 'R2'), ['removed']);
  assert.deepEqual(kinds(d, 'R3'), ['removed']);
});
