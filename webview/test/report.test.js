import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { REPORT_MARKER, combinedReport, fileReport, kindOfPath } from '../src/report.js';

/*
 * The report of a pull request: the same changes the view lists, as Markdown. The fixtures' changes are listed in
 * ../e2e/view.js and at the top of the DMN fixtures.
 */

const fixture = (name) => readFileSync(new URL(`../e2e/fixtures/${name}`, import.meta.url), 'utf8');

test('the kind of a file is told by its name, as in the plugin', () => {
  assert.equal(kindOfPath('a/order.bpmn'), 'bpmn');
  assert.equal(kindOfPath('order.BPMN2'), 'bpmn');
  assert.equal(kindOfPath('order.bpmn20.xml'), 'bpmn');
  assert.equal(kindOfPath('loan.dmn'), 'dmn');
  assert.equal(kindOfPath('loan.dmn11.xml'), 'dmn');
  assert.equal(kindOfPath('pom.xml'), null);
});

test('a BPMN file lists the changes of the view', async () => {
  const report = await fileReport({
    path: 'order.bpmn', oldXml: fixture('revision.bpmn'), newXml: fixture('current.bpmn'), oldLabel: 'main', newLabel: 'feature'
  });

  // the 2 px move of Task_Receive is within the tolerance, as in the view
  assert.equal(report.count, 12);
  assert.equal(report.unit, 'element');
  assert.match(report.markdown, /^## BPMN changes\n\n`feature` vs `main`/);
  assert.match(report.markdown, /Verify availability/);
  assert.doesNotMatch(report.markdown, /Task_Receive\b/);
});

test('a DMN file counts its changed decisions', async () => {
  const report = await fileReport({
    path: 'loan.dmn', oldXml: fixture('dmn-revision.dmn'), newXml: fixture('dmn-current.dmn'), oldLabel: 'main', newLabel: 'feature'
  });

  assert.equal(report.count, 6);
  assert.equal(report.unit, 'decision');
  assert.match(report.markdown, /^## DMN changes/);
});

test('an added and a deleted file add and remove everything in them', async () => {
  const added = await fileReport({ path: 'order.bpmn', oldXml: null, newXml: fixture('revision.bpmn'), oldLabel: 'a', newLabel: 'b' });
  const deleted = await fileReport({ path: 'order.bpmn', oldXml: fixture('revision.bpmn'), newXml: null, oldLabel: 'a', newLabel: 'b' });

  assert.ok(added.count > 0);
  assert.equal(deleted.count, added.count);
  assert.match(added.markdown, /### Added/);
  assert.match(deleted.markdown, /### Removed/);
});

test('a file that cannot be read says so instead of failing the report', async () => {
  const report = await fileReport({ path: 'order.bpmn', oldXml: '<oops', newXml: fixture('current.bpmn'), oldLabel: 'a', newLabel: 'b' });

  assert.ok(report.error);
  assert.match(report.markdown, /^Cannot compare: /);
});

test('the combined report folds each file below its summary line', async () => {
  const markdown = combinedReport([
    { path: 'a.bpmn', count: 1, unit: 'element', markdown: '## BPMN changes\n\n### Added (1)' },
    { path: 'b<1>.dmn', count: 2, unit: 'decision', markdown: '## DMN changes' },
    { path: 'c.bpmn', count: 0, unit: 'element', markdown: 'Cannot compare: x', error: 'x' }
  ]);

  assert.ok(markdown.startsWith(REPORT_MARKER + '\n## Diagram changes'));
  assert.match(markdown, /<summary><code>a\.bpmn<\/code> – 1 element changed<\/summary>/);
  assert.match(markdown, /<summary><code>b&lt;1&gt;\.dmn<\/code> – 2 decisions changed<\/summary>/);
  assert.match(markdown, /<summary><code>c\.bpmn<\/code> – cannot be compared<\/summary>/);

  // the file's own headings go one level below the report's
  assert.match(markdown, /^### BPMN changes$/m);
  assert.match(markdown, /^#### Added \(1\)$/m);
});

test('a report without diagram files says so', () => {
  assert.match(combinedReport([]), /No BPMN or DMN file changed\./);
});

const CLI = fileURLToPath(new URL('../cli/diagram-diff.js', import.meta.url));
const FIXTURES = fileURLToPath(new URL('../e2e/fixtures/', import.meta.url));

function cli(args, cwd) {
  return execFileSync(process.execPath, [ CLI, ...args ], { cwd, encoding: 'utf8' });
}

test('the command line compares two files', () => {
  const out = cli([ path.join(FIXTURES, 'revision.bpmn'), path.join(FIXTURES, 'current.bpmn') ]);

  assert.match(out, /^## BPMN changes\n\n`current\.bpmn` vs `revision\.bpmn`/);
});

test('the command line reports the diagrams changed between two commits, renames followed', () => {
  const repo = mkdtempSync(path.join(tmpdir(), 'bpmn-compare-cli-'));
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });

  try {
    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    git('config', 'commit.gpgsign', 'false');
    writeFileSync(path.join(repo, 'order.bpmn'), fixture('revision.bpmn'));
    writeFileSync(path.join(repo, 'loan.dmn'), fixture('dmn-revision.dmn'));
    writeFileSync(path.join(repo, 'notes.txt'), 'a');
    git('add', '.');
    git('commit', '-q', '-m', 'base');

    git('mv', 'order.bpmn', 'shipping.bpmn');
    writeFileSync(path.join(repo, 'shipping.bpmn'), fixture('current.bpmn'));
    writeFileSync(path.join(repo, 'notes.txt'), 'b');
    git('add', '.');
    git('commit', '-q', '-m', 'head');

    // the working tree: the DMN file edited since
    writeFileSync(path.join(repo, 'loan.dmn'), fixture('dmn-current.dmn'));

    const commits = cli([ '--git', 'HEAD~1', 'HEAD', '--title', 'Process changes' ], repo);

    assert.match(commits, /^<!-- bpmn-compare-report -->\n## Process changes/);
    assert.match(commits, /<code>shipping\.bpmn<\/code> – 12 elements changed/);
    assert.match(commits, /`HEAD` vs `HEAD~1 · order\.bpmn`/);
    assert.doesNotMatch(commits, /notes\.txt|loan\.dmn/);

    const workingTree = cli([ '--git', 'HEAD' ], repo);

    assert.match(workingTree, /<code>loan\.dmn<\/code> – 6 decisions changed/);
    assert.match(workingTree, /`working tree` vs `HEAD`/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
