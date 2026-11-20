import { test } from 'node:test';
import assert from 'node:assert/strict';

import { BpmnModdle } from 'bpmn-moddle';

import { chunkChanges, commitChange } from '../src/history.js';

/*
 * What one commit did to one element, with the real moddle and differ - the same pipeline the
 * view runs, so the history never disagrees with the diff a click on it opens.
 */

function bpmn({ name = 'Check stock', x = 100, other = 'Ship order', listener = '', withTask = true, taskId = 'Task_1' } = {}) {
  const extensions = listener ? `<bpmn:extensionElements>${listener}</bpmn:extensionElements>` : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL"
    xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
    xmlns:dc="http://www.omg.org/spec/DD/20100524/DC"
    xmlns:camunda="http://camunda.org/schema/1.0/bpmn" id="Defs" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1">
    ${withTask ? `<bpmn:task id="${taskId}" name="${name}">${extensions}</bpmn:task>` : ''}
    <bpmn:task id="Task_2" name="${other}" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      ${withTask ? `<bpmndi:BPMNShape id="${taskId}_di" bpmnElement="${taskId}"><dc:Bounds x="${x}" y="100" width="100" height="80" /></bpmndi:BPMNShape>` : ''}
      <bpmndi:BPMNShape id="Task_2_di" bpmnElement="Task_2"><dc:Bounds x="300" y="100" width="100" height="80" /></bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}

test('a renamed task reports the rename', async () => {
  const change = await commitChange('Task_1', bpmn(), bpmn({ name: 'Verify availability' }));

  assert.deepEqual(change.kinds, [ 'changed' ]);
  assert.equal(change.summary, 'Changed: name: "Check stock" → "Verify availability"');
});

test('a commit that did not touch the element is null', async () => {
  assert.equal(await commitChange('Task_1', bpmn(), bpmn({ other: 'Ship it' })), null);
});

test('a nudge within the tolerance is null, a real move is reported', async () => {
  assert.equal(await commitChange('Task_1', bpmn(), bpmn({ x: 103 })), null);

  const moved = await commitChange('Task_1', bpmn(), bpmn({ x: 140 }));

  assert.deepEqual(moved.kinds, [ 'layout' ]);
  assert.equal(moved.summary, 'Moved');
});

test('an edit of a Camunda extension only counts', async () => {
  const listener = '<camunda:executionListener event="start" class="com.acme.Listener" />';
  const change = await commitChange('Task_1', bpmn(), bpmn({ listener }));

  assert.deepEqual(change.kinds, [ 'changed' ]);
  assert.match(change.summary, /^Changed: /);
});

test('the commit that created the file reports the element as added', async () => {
  const change = await commitChange('Task_1', null, bpmn());

  assert.deepEqual(change.kinds, [ 'added' ]);
  assert.equal(change.summary, 'Added');
});

test('reports the commit that removed the element', async () => {
  const change = await commitChange('Task_1', bpmn(), bpmn({ withTask: false }));

  assert.deepEqual(change.kinds, [ 'removed' ]);
  assert.equal(change.summary, 'Removed');
});

test('the commit that deleted the file reports the element as removed', async () => {
  assert.deepEqual((await commitChange('Task_1', bpmn(), null)).kinds, [ 'removed' ]);
});

test('skips commits that do not parse', async () => {
  assert.equal(await commitChange('Task_1', bpmn(), '<broken'), null);
});

test('a long summary is cut', async () => {
  const change = await commitChange('Task_1', bpmn(), bpmn({ name: 'x'.repeat(300) }));

  assert.ok(change.summary.length <= 120, change.summary.length);
  assert.ok(change.summary.endsWith('…'));
});

test('a chunk parses every version once and reports the commits that touched the element', async () => {
  const real = new BpmnModdle();
  let parses = 0;
  const counting = { fromXML: (xml) => { parses++; return real.fromXML(xml); } };

  // newest first, linear: c3 renames the task, c2 renames another one, c1 created the file
  const blobs = { v1: bpmn(), v2: bpmn({ other: 'Ship it' }), v3: bpmn({ name: 'Verify availability', other: 'Ship it' }) };
  const commits = [
    { hash: 'c3', before: 'v2', after: 'v3' },
    { hash: 'c2', before: 'v1', after: 'v2' },
    { hash: 'c1', before: null, after: 'v1' }
  ];

  const entries = await chunkChanges('Task_1', blobs, commits, counting);

  assert.deepEqual(entries.map((e) => [ e.hash, e.kinds ]), [ [ 'c3', [ 'changed' ] ], [ 'c1', [ 'added' ] ] ]);
  assert.equal(entries[0].summary, 'Changed: name: "Check stock" → "Verify availability"');
  assert.equal(parses, 3);
});

test('a chunk skips a commit whose version is broken or was not read', async () => {
  const blobs = { v1: bpmn(), v2: '<broken' };
  const commits = [ { hash: 'c3', before: 'v2', after: 'v1' }, { hash: 'c2', before: 'v1', after: 'gone' } ];

  assert.deepEqual(await chunkChanges('Task_1', blobs, commits), []);
});

test('an element whose id changed is followed to its old id', async () => {
  // newest first: c3 renames the task, c2 gives it a new id, c1 renamed it while it had the old id
  const blobs = {
    v0: bpmn({ name: 'Check' }),
    v1: bpmn(),
    v2: bpmn({ taskId: 'Activity_Check' }),
    v3: bpmn({ taskId: 'Activity_Check', name: 'Verify availability' })
  };
  const commits = [
    { hash: 'c3', before: 'v2', after: 'v3' },
    { hash: 'c2', before: 'v1', after: 'v2' },
    { hash: 'c1', before: 'v0', after: 'v1' }
  ];

  const entries = await chunkChanges('Activity_Check', blobs, commits);

  assert.deepEqual(entries.map((e) => [ e.hash, e.id, e.summary ]), [
    [ 'c3', 'Activity_Check', 'Changed: name: "Check stock" → "Verify availability"' ],
    [ 'c2', 'Activity_Check', 'Changed: id: Task_1 → Activity_Check' ],
    [ 'c1', 'Task_1', 'Changed: name: "Check" → "Check stock"' ]
  ]);
  assert.equal(entries[1].previousId, 'Task_1');
});

test('a new element with a name that two removed ones had is added, not followed', async () => {
  const before = bpmn({ other: 'Check stock' });
  const after = bpmn({ taskId: 'Activity_New' })
    .replace('<bpmn:task id="Task_2" name="Ship order" />', '')
    .replace(/<bpmndi:BPMNShape id="Task_2_di"[^]*?<\/bpmndi:BPMNShape>/, '');
  const entries = await chunkChanges('Activity_New', { a: before, b: after }, [ { hash: 'c1', before: 'a', after: 'b' } ]);

  assert.deepEqual(entries.map((e) => [ e.hash, e.summary ]), [ [ 'c1', 'Added' ] ]);
});
