import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDmn } from '../../src/dmn/load.js';
import { bothCounts, mergeEntries, resultStates } from '../../src/dmn/merge.js';

const fixture = (name) => readFileSync(new URL(`../../e2e/fixtures/${name}`, import.meta.url), 'utf8');
const BASE = fixture('dmn-revision.dmn');
const OURS = fixture('dmn-current.dmn');
const THEIRS = fixture('dmn-theirs.dmn');

const defs = async (xml) => (await parseDmn(xml)).definitions;

async function sides() {
  return { base: await defs(BASE), ours: await defs(OURS), theirs: await defs(THEIRS) };
}

const summary = (entries) => Object.fromEntries([ ...entries.values() ]
  .map((e) => [ e.id, e.side + (e.conflict ? ' conflict' : '') ]));

test('every step either side made is an entry, both-sided ones with their conflict', async () => {
  const { base, ours, theirs } = await sides();
  const entries = summary(mergeEntries(base, ours, theirs));

  // two different edits of a cell, and an edit against a removal, are conflicts
  assert.equal(entries.R2, 'both conflict');
  assert.equal(entries.R3, 'both conflict');

  // the same new expression on both sides is no conflict
  assert.equal(entries.Decision_Limit, 'both');

  assert.equal(entries.R1, 'theirs');
  assert.equal(entries.S1, 'theirs');
  assert.equal(entries.R4, 'ours');
  assert.equal(entries.R5, 'ours');
  assert.equal(entries.In_Region, 'ours');
  assert.equal(entries.Decision_Bonus, 'ours');
  assert.equal(entries.Decision_Fee, 'ours');
});

test('an entry knows its decision', async () => {
  const { base, ours, theirs } = await sides();
  const entries = mergeEntries(base, ours, theirs);

  assert.equal(entries.get('R2').decisionId, 'Decision_Approve');
  assert.equal(entries.get('S1').decisionId, 'Decision_Score');
});

test('without a result no state is known, and every both-sided entry is open', async () => {
  const { base, ours, theirs } = await sides();
  const entries = mergeEntries(base, ours, theirs);
  const states = resultStates(entries, base, ours, theirs, null);

  assert.equal(states.size, 0);
  assert.deepEqual(bothCounts(entries, states), { both: 3, open: 3 });
});

test('the result takes ours, theirs, both, keeps the base or is edited by hand', async () => {
  const { base, ours, theirs } = await sides();
  const entries = mergeEntries(base, ours, theirs);

  // the result: ours, with theirs' R2 and S1, R3 still as in the base, R1 edited by hand
  const result = await defs(OURS
    .replace('<text>[3000..20000]</text>', '<text>[3000..15000]</text>')
    .replace('<outputEntry id="R1_out1"><text>"approve"</text>', '<outputEntry id="R1_out1"><text>"approve now"</text>')
    .replace('<outputEntry id="S1_out1"><text>1</text>', '<outputEntry id="S1_out1"><text>5</text>'));
  const states = resultStates(entries, base, ours, theirs, result);

  assert.equal(states.get('R2'), 'theirs');
  assert.equal(states.get('S1'), 'theirs');
  assert.equal(states.get('Decision_Limit'), 'both');
  assert.equal(states.get('R4'), 'ours');
  assert.equal(states.get('R1'), 'other');

  // removed by ours, and the result has not got it either
  assert.equal(states.get('R3'), 'ours');
  assert.deepEqual(bothCounts(entries, states), { both: 3, open: 0 });
});

test('a result that still holds the base keeps the conflict open', async () => {
  const { base, ours, theirs } = await sides();
  const entries = mergeEntries(base, ours, theirs);
  const states = resultStates(entries, base, ours, theirs, base);

  assert.equal(states.get('R2'), 'base');
  assert.equal(states.get('R4'), 'base');
  assert.deepEqual(bothCounts(entries, states), { both: 3, open: 3 });
});

test('a missing side contributes no steps', async () => {
  const { base, ours } = await sides();
  const entries = mergeEntries(base, ours, null);

  assert.ok([ ...entries.values() ].every((e) => e.side === 'ours'));
});
