import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseDmn } from '../../src/dmn/load.js';

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');

const ruleIds = (definitions) =>
  definitions.drgElement
    .find((e) => e.id === 'Decision_Approve')
    .decisionLogic.rule.map((r) => r.id);

test('parses DMN 1.3 as it is', async () => {
  const { definitions, migratedFrom } = await parseDmn(fixture('table-13.dmn'));
  assert.equal(migratedFrom, null);
  assert.ok(definitions.drgElement.some((e) => e.id === 'Decision_Approve'));
});

test('migrates DMN 1.1 to 1.3 before parsing', async () => {
  const v13 = await parseDmn(fixture('table-13.dmn'));
  const v11 = await parseDmn(fixture('table-11.dmn'));
  assert.equal(v11.migratedFrom, '1.1');
  assert.deepEqual(ruleIds(v11.definitions), ruleIds(v13.definitions));
  assert.equal(ruleIds(v11.definitions).length, 3);
});

test('refuses an unknown DMN namespace', async () => {
  await assert.rejects(
    parseDmn(fixture('unsupported.dmn')),
    { message: 'Unsupported DMN version (namespace https://www.omg.org/spec/DMN/20230324/MODEL/)' }
  );
});

test('rethrows XML that does not parse', async () => {
  await assert.rejects(parseDmn('<definitions'));
});
