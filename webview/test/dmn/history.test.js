import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDmn } from '../../src/dmn/load.js';
import { dmnChunkChanges, dmnCommitChange } from '../../src/dmn/history.js';

/*
 * What one commit did to one decision, rule or column of a DMN file - the comparison of the DMN view, so the
 * history never disagrees with the diff a click on it opens. The fixtures' changes are listed at the top of
 * dmn-revision.dmn: the commit goes from the revision to the current file.
 */

const fixture = (name) => readFileSync(new URL(`../../e2e/fixtures/${name}`, import.meta.url), 'utf8');
const REVISION = fixture('dmn-revision.dmn');
const CURRENT = fixture('dmn-current.dmn');

const defs = async (xml) => (await parseDmn(xml)).definitions;

async function change(id, before = REVISION, after = CURRENT) {
  return dmnCommitChange(id, before && await defs(before), after && await defs(after));
}

test('a decision whose table changed is changed, with what changed in it', async () => {
  const entry = await change('Decision_Approve');

  assert.deepEqual(entry.kinds, [ 'changed' ]);
  assert.match(entry.summary, /^Changed: hit policy: UNIQUE → FIRST; requirement added: Decision_Bonus; /);
  assert.match(entry.summary, /1 rule added; 1 rule removed; 1 rule changed/);
});

test('a changed rule names its cells', async () => {
  const entry = await change('R2');

  assert.deepEqual(entry.kinds, [ 'changed' ]);
  assert.equal(entry.summary, 'Changed: Amount: [3000..10000] → [3000..20000]');
});

test('a moved rule says from where to where', async () => {
  const entry = await change('R5');

  assert.deepEqual(entry.kinds, [ 'layout' ]);
  assert.equal(entry.summary, 'Moved: rule 4 → 1');
});

test('added and removed rules and decisions', async () => {
  assert.equal((await change('R4')).summary, 'Added');
  assert.equal((await change('R3')).summary, 'Removed');
  assert.equal((await change('Decision_Bonus')).summary, 'Added');
  assert.equal((await change('Decision_Fee')).summary, 'Removed');
});

test('a removed column', async () => {
  assert.deepEqual((await change('In_Score')).kinds, [ 'removed' ]);
});

test('a decision moved in the DRD is moved', async () => {
  const moved = REVISION.replace('<dc:Bounds height="80" width="180" x="100" y="400" />',
    '<dc:Bounds height="80" width="180" x="160" y="400" />');

  assert.deepEqual((await change('Decision_Score', REVISION, moved)).kinds, [ 'layout' ]);
});

test('an element the commit did not touch has no entry', async () => {
  assert.equal(await change('Decision_Score'), null);
  assert.equal(await change('S1'), null);
  assert.equal(await change('R1'), null);
});

test('a file added by the commit adds its decisions', async () => {
  assert.deepEqual((await change('Decision_Score', null)).kinds, [ 'added' ]);
});

test('a chunk lists the commits that changed the element, a broken version skipped', async () => {
  const blobs = { a: REVISION, b: CURRENT, broken: '<definitions' };
  const entries = await dmnChunkChanges('R2', blobs, [
    { hash: 'c2', before: 'a', after: 'b' },
    { hash: 'c1', before: null, after: 'a' },
    { hash: 'c0', before: 'broken', after: 'a' }
  ]);

  assert.deepEqual(entries.map((e) => [ e.hash, e.summary ]), [
    [ 'c2', 'Changed: Amount: [3000..10000] → [3000..20000]' ],
    [ 'c1', 'Added' ]
  ]);
});

test('a decision whose id changed is followed to its old id', async () => {
  const renamed = CURRENT.replaceAll('Decision_Approve', 'Decision_Approval');
  const entries = await dmnChunkChanges('Decision_Approval', { a: REVISION, b: CURRENT, c: renamed }, [
    { hash: 'c2', before: 'b', after: 'c' },
    { hash: 'c1', before: 'a', after: 'b' }
  ]);

  assert.deepEqual(entries.map((e) => [ e.hash, e.id, e.summary.slice(0, 50) ]), [
    [ 'c2', 'Decision_Approval', 'Changed: id: Decision_Approve → Decision_Approval' ],
    [ 'c1', 'Decision_Approve', 'Changed: hit policy: UNIQUE → FIRST; requirement a' ]
  ]);
});
