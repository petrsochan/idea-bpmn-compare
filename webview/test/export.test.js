import { test } from 'node:test';
import assert from 'node:assert/strict';

import { readFileSync } from 'node:fs';

import { changesToMarkdown, dmnToMarkdown, mergeToMarkdown } from '../src/export.js';
import { compareDmn } from '../src/dmn/compare.js';
import { parseDmn } from '../src/dmn/load.js';

function change(id, kind, name, type, attrs) {
  return { id, kind, kinds: new Set([ kind ]), model: { name, $type: 'bpmn:' + type }, attrs: attrs || null };
}

const changes = [
  change('Task_1', 'added', 'Approve', 'ServiceTask'),
  change('Gateway_1', 'removed', undefined, 'ExclusiveGateway'),
  change('Task_2', 'changed', 'Pay', 'ServiceTask', { name: { oldValue: 'Pay out', newValue: 'Pay' } })
];

const labels = { left: 'working copy · order.bpmn', right: 'main (a1b2c3d)' };

test('starts with a heading naming both sides', () => {
  const markdown = changesToMarkdown(changes, labels);

  assert.match(markdown, /^## BPMN changes/);
  assert.match(markdown, /working copy · order\.bpmn/);
  assert.match(markdown, /main \(a1b2c3d\)/);
});

test('groups the changes under headings with counts', () => {
  const markdown = changesToMarkdown(changes, labels);

  assert.match(markdown, /### Added \(1\)/);
  assert.match(markdown, /### Removed \(1\)/);
  assert.match(markdown, /### Changed \(1\)/);
});

test('omits headings of kinds with no changes', () => {
  assert.doesNotMatch(changesToMarkdown(changes, labels), /Moved/);
});

test('renders one bullet per change with type, name and id', () => {
  const markdown = changesToMarkdown(changes, labels);

  assert.match(markdown, /- \*\*ServiceTask\*\* Approve \(`Task_1`\)/);
  // no name means the id is the name, and it must not be printed twice
  assert.match(markdown, /- \*\*ExclusiveGateway\*\* `Gateway_1`$/m);
});

test('lists changed attributes as sub-bullets', () => {
  assert.match(changesToMarkdown(changes, labels), /^ {2}- name: "Pay out" → "Pay"$/m);
});

test('keeps the headings in chip order', () => {
  const headings = changesToMarkdown(changes, labels).match(/### \w+/g);

  assert.deepEqual(headings, [ '### Added', '### Removed', '### Changed' ]);
});

test('an empty change list says so instead of printing empty headings', () => {
  const markdown = changesToMarkdown([], labels);

  assert.match(markdown, /No differences/);
  assert.doesNotMatch(markdown, /###/);
});

// ---- merge ----

function entry(id, side, kind, name, type, extra = {}) {
  return { id, side, kind, conflict: false, model: { name, $type: 'bpmn:' + type }, ours: null, theirs: null, ...extra };
}

const mergeEntries = [
  entry('Task_Review', 'both', 'removed', 'Manual review', 'Task', { conflict: true }),
  entry('End_Hold', 'both', 'changed', 'Held', 'EndEvent'),
  entry('Task_Ship', 'theirs', 'changed', 'Ship parcel', 'Task'),
  entry('Task_Supplier', 'ours', 'added', 'Order from supplier', 'Task')
];

const mergeLabels = { ours: 'Ours · HEAD', base: 'Base', theirs: 'Theirs · MERGE_HEAD' };
const details = (e) => (e.id === 'Task_Review' ? 'Removed by ours\nname: "Manual review" → theirs "Manual check"' : '');

test('a merge starts with a heading naming the sides', () => {
  const markdown = mergeToMarkdown(mergeEntries, new Map(), mergeLabels, details);

  assert.match(markdown, /^## BPMN merge\n\n`Ours · HEAD` and `Theirs · MERGE_HEAD`, base `Base`\n/);
});

test('a merge lists what both sides changed first, with whether it is open', () => {
  const states = new Map([ [ 'Task_Review', 'base' ], [ 'End_Hold', 'theirs' ] ]);
  const markdown = mergeToMarkdown(mergeEntries, states, mergeLabels, details);

  assert.match(markdown, /### Changed on both sides \(1 open of 2\)\n\n- \*\*Task\*\* Manual review \(`Task_Review`\) – conflict, open\n  - Removed by ours\n  - name: "Manual review" → theirs "Manual check"\n- \*\*EndEvent\*\* Held \(`End_Hold`\) – both changed, resolved – theirs\n/);
});

test('a merge lists the one-sided changes with their side', () => {
  const markdown = mergeToMarkdown(mergeEntries, new Map(), mergeLabels, details);

  assert.match(markdown, /### Changed on one side \(2\)\n\n- \*\*Task\*\* Ship parcel \(`Task_Ship`\) – theirs, changed\n- \*\*Task\*\* Order from supplier \(`Task_Supplier`\) – ours, added$/);
});

test('a merge with a result says which one-sided changes it has not taken', () => {
  const states = new Map([ [ 'Task_Ship', 'base' ], [ 'Task_Supplier', 'ours' ] ]);
  const markdown = mergeToMarkdown(mergeEntries, states, mergeLabels, details);

  assert.match(markdown, /### Changed on one side \(1 not taken of 2\)\n\n- \*\*Task\*\* Ship parcel \(`Task_Ship`\) – theirs, changed, not taken\n- \*\*Task\*\* Order from supplier \(`Task_Supplier`\) – ours, added, taken$/);
});

test('a merge without changes says so', () => {
  assert.match(mergeToMarkdown([], new Map(), mergeLabels, details), /No differences\.$/);
});

const fixture = (name) => readFileSync(new URL('../e2e/fixtures/' + name, import.meta.url), 'utf8');
const dmnChanges = compareDmn(
  (await parseDmn(fixture('dmn-revision.dmn'))).definitions,
  (await parseDmn(fixture('dmn-current.dmn'))).definitions
);
const dmnLabels = { left: 'dmn-revision.dmn', right: 'dmn-current.dmn' };

test('a DMN diff starts with a heading naming both sides', () => {
  const markdown = dmnToMarkdown(dmnChanges, dmnLabels);

  assert.ok(markdown.startsWith('## DMN changes\n\n`dmn-revision.dmn` vs `dmn-current.dmn`\n\n'));
});

test('each changed decision is a section with its own changes', () => {
  const sections = new Map(dmnToMarkdown(dmnChanges, dmnLabels).split('### ').slice(1)
    .map((section) => [ section.split(' (')[0], section ]));
  const approve = sections.get('Approve loan');

  assert.match(approve, /^Approve loan \(`Decision_Approve`\) – changed/);
  assert.match(approve, /- hit policy: "UNIQUE" → "FIRST"/);
  assert.match(approve, /- column added: Region/);
  assert.match(approve, /- requirement added: Decision_Bonus/);
  assert.match(sections.get('Risk'), /- column removed: Score/);
  assert.match(sections.get('Risk'), /- column changed: Risk class \(label: "Risk level" → "Risk class"\)/);
  assert.match(sections.get('Limit'), /- expression: "amount \* 2" → "amount \* 3"/);
  assert.match(sections.get('Applicant'), /- name: "Customer" → "Applicant"/);
  assert.match(sections.get('Bonus'), /^Bonus \(`Decision_Bonus`\) – added/);
  assert.match(sections.get('Fee'), /^Fee \(`Decision_Fee`\) – removed/);
});

test('multi-line names stay on one line', () => {
  const p = (o, n) => ({ old: o, new: n, changed: o !== n });
  const markdown = dmnToMarkdown([ {
    id: 'D', kind: 'changed', name: p('A\nB', 'A\nB'), requirements: { added: [], removed: [] }, literal: null,
    logicNote: null,
    table: { hitPolicy: p('UNIQUE', 'UNIQUE'), aggregation: p(null, null), rules: [],
      columns: [ { id: 'c', kind: 'added', label: p(null, null), expression: p(null, 'x >\n  1'), typeRef: p(null, null) } ] }
  } ], dmnLabels);

  assert.match(markdown, /### A B \(`D`\) – changed/);
  assert.match(markdown, /- column added: x > 1$/);
});

test('rules are listed with their cells', () => {
  const markdown = dmnToMarkdown(dmnChanges, dmnLabels);

  assert.match(markdown, /^- rule 3 changed: Amount: "\[3000\.\.10000\]" → "\[3000\.\.20000\]"$/m);
  assert.match(markdown, /^- rule 4 added$/m);
  assert.match(markdown, /^- rule \(was 3\) removed$/m);
  assert.match(markdown, /^- rule 1 moved \(was 4\)$/m);
});

test('unchanged decisions are left out', () => {
  assert.doesNotMatch(dmnToMarkdown(dmnChanges, dmnLabels), /Decision_Score/);
});

test('a DMN diff without changes says so', () => {
  assert.ok(dmnToMarkdown([], dmnLabels).endsWith('No differences.'));
});
