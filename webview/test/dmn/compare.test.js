import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDmn } from '../../src/dmn/load.js';
import { compareDmn, dmnSteps, indexIds, stepKinds } from '../../src/dmn/compare.js';

const fixture = (name) => readFileSync(new URL(`../../e2e/fixtures/${name}`, import.meta.url), 'utf8');
const REVISION = fixture('dmn-revision.dmn');
const CURRENT = fixture('dmn-current.dmn');

const defs = async (xml) => (await parseDmn(xml)).definitions;
const byId = (changes) => Object.fromEntries(changes.map((c) => [c.id, c]));

test('decisions are added, removed, changed and unchanged as in the fixtures', async () => {
  const changes = byId(compareDmn(await defs(REVISION), await defs(CURRENT)));
  const kinds = Object.fromEntries(Object.entries(changes).map(([id, c]) => [id, c.kind]));
  assert.deepEqual(kinds, {
    Decision_Approve: 'changed',
    Decision_Risk: 'changed',
    Decision_Limit: 'changed',
    Decision_Fee: 'removed',
    Decision_Bonus: 'added',
    Decision_Score: 'unchanged',
    Input_Customer: 'changed'
  });
  assert.equal(changes.Decision_Approve.elementType, 'decision');
  assert.equal(changes.Decision_Approve.table.hitPolicy.old, 'UNIQUE');
  assert.equal(changes.Decision_Approve.table.hitPolicy.new, 'FIRST');
  assert.deepEqual(changes.Decision_Approve.name, { old: 'Approve loan', new: 'Approve loan', changed: false });
});

test('a renamed input data is changed', async () => {
  const change = byId(compareDmn(await defs(REVISION), await defs(CURRENT))).Input_Customer;
  assert.equal(change.elementType, 'inputData');
  assert.deepEqual(change.name, { old: 'Customer', new: 'Applicant', changed: true });
  assert.equal(change.table, null);
  assert.equal(change.literal, null);
  assert.equal(change.logicNote, null);
});

test('requirements added to a decision are reported', async () => {
  const changes = byId(compareDmn(await defs(REVISION), await defs(CURRENT)));
  assert.deepEqual(changes.Decision_Approve.requirements, { added: ['Decision_Bonus'], removed: [] });
  assert.deepEqual(changes.Decision_Risk.requirements, { added: [], removed: [] });
});

test('a literal expression change is a text pair', async () => {
  const change = byId(compareDmn(await defs(REVISION), await defs(CURRENT))).Decision_Limit;
  assert.deepEqual(change.literal, { old: 'amount * 2', new: 'amount * 3', changed: true });
  assert.equal(change.table, null);
});

test('a decision whose table became a literal expression has the logic note', async () => {
  const replaced = CURRENT.replace(
    /<decisionTable id="Table_Score"[\s\S]*?<\/decisionTable>/,
    '<literalExpression id="Literal_Score"><text>points</text></literalExpression>'
  );
  assert.notEqual(replaced, CURRENT);
  const change = byId(compareDmn(await defs(CURRENT), await defs(replaced))).Decision_Score;
  assert.equal(change.kind, 'changed');
  assert.equal(change.logicNote, 'Decision logic changed (not a table) – see the XML.');
  assert.equal(change.table, null);
  assert.equal(change.literal, null);
});

test('a missing old side makes everything added', async () => {
  const changes = compareDmn(null, await defs(CURRENT));
  assert.equal(changes.length, 6);
  assert.ok(changes.every((c) => c.kind === 'added'));
  const approve = byId(changes).Decision_Approve;
  assert.ok(approve.table.rules.every((r) => r.kinds.has('added')));
  assert.deepEqual(approve.requirements.added, ['Decision_Bonus', 'Decision_Limit', 'Decision_Risk']);
});

test('a missing new side makes everything removed', async () => {
  const changes = compareDmn(await defs(REVISION), null);
  assert.equal(changes.length, 6);
  assert.ok(changes.every((c) => c.kind === 'removed'));
  assert.deepEqual(byId(changes).Decision_Approve.requirements.removed, ['Decision_Limit', 'Decision_Risk']);
});

/** The revision with every shape and waypoint shifted by `by` px; only the shape of `only` when given. */
function shifted(xml, by, only) {
  return xml.replace(/<dmndi:DMNShape id="[^"]*" dmnElementRef="([^"]*)">\s*<dc:Bounds ([^>]*)\/>/g, (all, ref, attrs) =>
    (only && ref !== only ? all : all.replace(attrs, attrs.replace(/(x|y)="(\d+)"/g, (__, k, v) => `${k}="${Number(v) + by}"`))))
    .replace(/<di:waypoint x="(\d+)" y="(\d+)"/g, (_, x, y) => `<di:waypoint x="${Number(x) + by}" y="${Number(y) + by}"`);
}

test('shapes shifted by up to the tolerance are no change', async () => {
  const moved = shifted(REVISION, 5);
  assert.notEqual(moved, REVISION);
  const changes = compareDmn(await defs(REVISION), await defs(moved));
  assert.equal(changes.length, 6);
  assert.ok(changes.every((c) => c.kind === 'unchanged' && !c.moved));
});

test('a shape moved further is a layout change of its element, and a step of its own', async () => {
  const changes = compareDmn(await defs(REVISION), await defs(shifted(REVISION, 50, 'Decision_Score')));
  const score = byId(changes).Decision_Score;
  assert.equal(score.kind, 'layout');
  assert.equal(score.moved, true);
  assert.ok(changes.filter((c) => c.id !== 'Decision_Score').every((c) => c.kind === 'unchanged'));
  assert.deepEqual(dmnSteps(changes), [
    { decisionId: 'Decision_Score', target: 'decision', id: 'Decision_Score', kind: 'layout' }
  ]);
});

test('a changed decision that also moved is changed and moved', async () => {
  const changes = compareDmn(await defs(REVISION), await defs(shifted(CURRENT, 50, 'Decision_Approve')));
  const approve = byId(changes).Decision_Approve;
  assert.equal(approve.kind, 'changed');
  assert.equal(approve.moved, true);
  const step = dmnSteps(changes).find((s) => s.id === 'Decision_Approve');
  assert.deepEqual([...stepKinds(step, approve)], ['changed', 'layout']);
});

test('steps run decision by decision, columns before rules', async () => {
  const changes = compareDmn(await defs(REVISION), await defs(CURRENT));
  const steps = dmnSteps(changes).filter((s) => s.decisionId === 'Decision_Approve');
  assert.deepEqual(steps, [
    { decisionId: 'Decision_Approve', target: 'decision', id: 'Decision_Approve', kind: 'changed' },
    { decisionId: 'Decision_Approve', target: 'column', id: 'In_Region', kind: 'added' },
    { decisionId: 'Decision_Approve', target: 'rule', id: 'R5', kind: 'layout' },
    { decisionId: 'Decision_Approve', target: 'rule', id: 'R2', kind: 'changed' },
    { decisionId: 'Decision_Approve', target: 'rule', id: 'R3', kind: 'removed' },
    { decisionId: 'Decision_Approve', target: 'rule', id: 'R4', kind: 'added' }
  ]);
});

test('steps follow the DRD from top to bottom, left to right', async () => {
  const changes = compareDmn(await defs(REVISION), await defs(CURRENT));
  assert.deepEqual(changes.map((c) => c.id), [
    'Decision_Approve', 'Decision_Risk', 'Decision_Limit', 'Decision_Bonus', 'Decision_Score', 'Input_Customer', 'Decision_Fee'
  ]);
  const order = [...new Set(dmnSteps(changes).map((s) => s.decisionId))];
  assert.deepEqual(order, [
    'Decision_Approve', 'Decision_Risk', 'Decision_Limit', 'Decision_Bonus', 'Input_Customer', 'Decision_Fee'
  ]);
});

test('an entry id maps to its rule', async () => {
  const index = indexIds(await defs(CURRENT));
  assert.deepEqual(index.get('R2_in1'), { decisionId: 'Decision_Approve', ruleId: 'R2', columnId: 'In_Amount' });
  assert.deepEqual(index.get('R2_out1'), { decisionId: 'Decision_Approve', ruleId: 'R2', columnId: 'Out_Decision' });
  assert.deepEqual(index.get('In_Region'), { decisionId: 'Decision_Approve', columnId: 'In_Region' });
  assert.deepEqual(index.get('R4'), { decisionId: 'Decision_Approve', ruleId: 'R4' });
  assert.deepEqual(index.get('In_Region_expr'), { decisionId: 'Decision_Approve', columnId: 'In_Region' });
  assert.deepEqual(index.get('Decision_Limit'), { decisionId: 'Decision_Limit' });
});

const contextOf = (value) => CURRENT.replace(
  /<decisionTable id="Table_Score"[\s\S]*?<\/decisionTable>/,
  `<context id="Ctx"><contextEntry><literalExpression id="L"><text>${value}</text></literalExpression></contextEntry></context>`
);

test('differing context logic has the note, equal context logic has none', async () => {
  const a = byId(compareDmn(await defs(contextOf('1')), await defs(contextOf('2')))).Decision_Score;
  assert.equal(a.kind, 'changed');
  assert.equal(a.logicNote, 'Decision logic changed (not a table) – see the XML.');
  const b = byId(compareDmn(await defs(contextOf('1')), await defs(contextOf('1')))).Decision_Score;
  assert.equal(b.kind, 'unchanged');
  assert.equal(b.logicNote, null);
});

test('logic present on one side only, of an unsupported type, has the note', async () => {
  const empty = CURRENT.replace(/<decisionTable id="Table_Score"[\s\S]*?<\/decisionTable>/, '');
  const change = byId(compareDmn(await defs(empty), await defs(contextOf('1')))).Decision_Score;
  assert.equal(change.kind, 'changed');
  assert.equal(change.logicNote, 'Decision logic changed (not a table) – see the XML.');
});

test('without DRD information the order falls back to the document order', async () => {
  const bare = CURRENT.replace(/<dmndi:DMNDI>[\s\S]*<\/dmndi:DMNDI>/, '');
  assert.notEqual(bare, CURRENT);
  const changes = compareDmn(await defs(REVISION), await defs(bare));
  assert.deepEqual(changes.map((c) => c.id), [
    'Decision_Approve', 'Decision_Risk', 'Decision_Limit', 'Decision_Bonus', 'Decision_Score', 'Input_Customer', 'Decision_Fee'
  ]);
});
