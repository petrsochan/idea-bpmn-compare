import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { BpmnModdle } from 'bpmn-moddle';
import { diff as originalDiff } from 'bpmn-js-differ';

import { diff } from '../src/differ.js';
import { generate } from '../e2e/perf/generate.js';

/*
 * The differ with arrays matched by id must report exactly what bpmn-js-differ reports – only faster.
 */

const fixture = (name) => readFileSync(new URL('../e2e/fixtures/' + name + '.bpmn', import.meta.url), 'utf8');

async function parse(xml) {
  return (await new BpmnModdle().fromXML(xml)).rootElement;
}

function repr(value) {
  if (value && typeof value === 'object') {
    return value.id || value.$type || JSON.stringify(value);
  }

  return value;
}

/** The changes, comparable: ids per kind, and the changed attributes with their values. */
function summary(handler) {
  const ids = (map) => Object.keys(map).sort();
  const changed = {};

  for (const id of ids(handler._changed)) {
    const attrs = handler._changed[id].attrs;
    changed[id] = Object.fromEntries(Object.keys(attrs).sort()
      .map((name) => [ name, [ repr(attrs[name].oldValue), repr(attrs[name].newValue) ] ]));
  }

  return { added: ids(handler._added), removed: ids(handler._removed), layout: ids(handler._layoutChanged), changed };
}

async function assertSameAsOriginal(oldXml, newXml) {
  const [ a, b ] = [ await parse(oldXml), await parse(newXml) ];
  const expected = summary(originalDiff(a, b));

  assert.deepEqual(summary(diff(a, b)), expected);

  return expected;
}

const PAIRS = [
  [ 'revision', 'current' ],
  [ 'revision', 'merge-theirs' ],
  [ 'current', 'merge-theirs' ],
  [ 'collab-revision', 'collab-current' ]
];

for (const [ oldName, newName ] of PAIRS) {
  test(`${oldName} → ${newName} and back: the same changes as bpmn-js-differ`, async () => {
    const changes = await assertSameAsOriginal(fixture(oldName), fixture(newName));
    await assertSameAsOriginal(fixture(newName), fixture(oldName));

    // the pair does differ, so the comparison compared something
    assert.ok(changes.added.length + changes.removed.length + Object.keys(changes.changed).length > 0);
  });
}

test('a generated diagram with renames, moves, removals and additions: the same changes', async () => {
  const changes = await assertSameAsOriginal(generate(300), generate(300, { changed: true }));

  // 6 added tasks; 6 removed tasks with the 2 flows of each
  assert.equal(changes.added.length, 6);
  assert.equal(changes.removed.length, 18);
});

test('reordered elements are not changes, as in bpmn-js-differ', async () => {
  const xml = fixture('revision');
  const tasks = xml.match(/ {4}<bpmn:task [^\n]*\n/g);
  const reordered = xml.replace(tasks[0], '').replace(tasks[1], tasks[1] + tasks[0]);

  assert.notEqual(reordered, xml);
  assert.deepEqual(await assertSameAsOriginal(xml, reordered), { added: [], removed: [], layout: [], changed: {} });
});

test('a reordered diagram with changes: the same changes', async () => {
  const xml = fixture('current');
  const lines = xml.split('\n');
  const flows = lines.filter((l) => l.includes('<bpmn:sequenceFlow'));
  const reordered = lines.filter((l) => !l.includes('<bpmn:sequenceFlow'))
    .flatMap((l) => (l.includes('</bpmn:process>') ? [ ...flows.reverse(), l ] : [ l ])).join('\n');

  await assertSameAsOriginal(fixture('revision'), reordered);
});

test('a process of 3 000 tasks is diffed in linear time', async () => {
  const [ a, b ] = [ await parse(generate(3000)), await parse(generate(3000, { changed: true })) ];
  const start = Date.now();

  diff(a, b);

  // about 0.25 s; the subsequence of bpmn-js-differ takes 15 s and gigabytes
  assert.ok(Date.now() - start < 5000, 'took ' + (Date.now() - start) + ' ms');
});
