#!/usr/bin/env node
/*
 * The changes of BPMN and DMN files as Markdown, compared like the BPMN Compare plugin compares them - for a pull
 * request comment, or anywhere outside of the IDE.
 *
 *   node cli/diagram-diff.js <old file> <new file>       two files; "-" for a side where the file does not exist
 *   node cli/diagram-diff.js --git <base> [<head>]       every .bpmn / .dmn file changed between two commits (the
 *                                                        working tree when <head> is left out), renames followed
 *
 * Options: --title <text> heading of the --git report. Prints the Markdown to stdout; exits 2 on wrong usage.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { combinedReport, fileReport, kindOfPath } from '../src/report.js';

const USAGE = 'usage: diagram-diff.js <old file|-> <new file|->\n'
  + '       diagram-diff.js --git <base> [<head>] [--title <text>]';

main(process.argv.slice(2)).catch((err) => {
  process.stderr.write(String(err && err.stack || err) + '\n');
  process.exit(1);
});

async function main(args) {
  const title = option(args, '--title');

  if (args[0] === '--git' && (args.length === 2 || args.length === 3)) {
    const [ , base, head ] = args;
    const reports = [];

    for (const file of changedDiagrams(base, head)) {
      reports.push(await fileReport(file));
    }

    process.stdout.write(combinedReport(reports, title ? { title } : {}) + '\n');
    return;
  }

  if (args.length !== 2 || args[0].startsWith('--')) {
    process.stderr.write(USAGE + '\n');
    process.exit(2);
  }

  const [ oldPath, newPath ] = args;
  const report = await fileReport({
    path: newPath !== '-' ? newPath : oldPath,
    oldXml: oldPath === '-' ? null : readFileSync(oldPath, 'utf8'),
    newXml: newPath === '-' ? null : readFileSync(newPath, 'utf8'),
    oldLabel: oldPath === '-' ? '(none)' : path.basename(oldPath),
    newLabel: newPath === '-' ? '(none)' : path.basename(newPath)
  });

  process.stdout.write(report.markdown + '\n');

  if (report.error) {
    process.exit(1);
  }
}

/** Removes `--name value` from `args` and returns the value. */
function option(args, name) {
  const index = args.indexOf(name);

  if (index < 0) {
    return null;
  }

  const [ , value ] = args.splice(index, 2);

  return value;
}

/**
 * The diagram files that differ between `base` and `head` (or the working tree), with both versions: a file added
 * has no old version, a file deleted no new one; a renamed file is read under its old name from `base`.
 */
function changedDiagrams(base, head) {
  const range = head ? [ base, head ] : [ base ];
  const output = git([ 'diff', '--name-status', '-z', '-M', '--no-color', ...range, '--' ]);
  const fields = output.split('\0').filter(Boolean);
  const root = git([ 'rev-parse', '--show-toplevel' ]).trim();
  const files = [];

  for (let i = 0; i < fields.length;) {
    const status = fields[i++];
    const renamed = status.startsWith('R') || status.startsWith('C');
    const oldPath = fields[i++];
    const newPath = renamed ? fields[i++] : oldPath;

    if (!kindOfPath(newPath) && !kindOfPath(oldPath)) {
      continue;
    }

    files.push({
      path: newPath,
      oldXml: status === 'A' ? null : show(base, oldPath),
      newXml: status === 'D' ? null : head ? show(head, newPath) : readFileSync(path.join(root, newPath), 'utf8'),
      oldLabel: base + (oldPath !== newPath ? ' · ' + oldPath : ''),
      newLabel: head || 'working tree'
    });
  }

  return files;
}

function show(revision, file) {
  return git([ 'show', revision + ':' + file ]).replace(/^﻿/, '');
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
}
