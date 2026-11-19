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

// Same model with the DMN namespace bound to a prefix instead of the default.
const prefixed = (name) =>
  fixture(name)
    .replace(/<definitions xmlns=/, '<dmn:definitions xmlns:dmn=')
    .replace(/<\/definitions>/, '</dmn:definitions>')
    .replace(/<(\/?)(decision|decisionTable|input|inputExpression|output|rule|inputEntry|outputEntry|text)\b/g, '<$1dmn:$2');

test('parses a DMN 1.3 root with a namespace prefix', async () => {
  const { definitions, migratedFrom } = await parseDmn(prefixed('table-13.dmn'));
  assert.equal(migratedFrom, null);
  assert.equal(ruleIds(definitions).length, 3);
});

test('migrates a DMN 1.1 root with a namespace prefix', async () => {
  const { definitions, migratedFrom } = await parseDmn(prefixed('table-11.dmn'));
  assert.equal(migratedFrom, '1.1');
  assert.equal(ruleIds(definitions).length, 3);
});

test('ignores a root-like tag inside a comment before the root', async () => {
  const xml = fixture('table-13.dmn').replace(
    '<definitions',
    '<!-- <definitions xmlns="http://www.omg.org/spec/DMN/20151101/dmn.xsd"> -->\n<definitions'
  );
  const { migratedFrom } = await parseDmn(xml);
  assert.equal(migratedFrom, null);
});

test('finds the namespace after an attribute value containing >', async () => {
  const xml = fixture('table-13.dmn').replace('<definitions xmlns=', '<definitions name="a>b" xmlns=');
  const { migratedFrom } = await parseDmn(xml);
  assert.equal(migratedFrom, null);
});

test('refuses a root without any namespace', async () => {
  await assert.rejects(parseDmn('<definitions id="d"/>'), {
    message: 'Unsupported DMN version (namespace none)'
  });
});

test('migrates DMN 1.2 to 1.3', async () => {
  const { definitions, migratedFrom } = await parseDmn(fixture('table-12.dmn'));
  assert.equal(migratedFrom, '1.2');
  assert.equal(ruleIds(definitions).length, 3);
});
