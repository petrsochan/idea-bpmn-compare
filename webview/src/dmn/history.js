import { KINDS } from '../changes.js';
import { KIND_LABEL } from '../format.js';
import { BROKEN, chunkWith, historyEntry, predecessorBy } from '../history.js';
import { compareDmn, dmnSteps } from './compare.js';
import { parseDmn } from './load.js';

/*
 * The element history of a DMN file: what one commit did to a decision (or other DRG element), a rule or a column.
 * Runs the comparison of the DMN view, so a commit is listed exactly when the diff it opens shows the element as
 * changed. A decision counts as changed by any change of its own table - a rule or a column - as its row in the
 * change list does. No DOM here; tested in ../../test/dmn/history.test.js.
 */

/**
 * @param {string} id a DRG element, rule or column
 * @param {object | null} oldDefs dmn:Definitions before the commit, null when the file did not exist
 * @param {object | null} newDefs after it, null when the commit deleted the file
 * @returns {{ kinds: string[], summary: string } | null} null when the commit did not touch the element
 */
export function dmnCommitChange(id, oldDefs, newDefs) {
  if (!oldDefs && !newDefs) {
    return null;
  }

  const changes = compareDmn(oldDefs, newDefs);
  const steps = dmnSteps(changes);
  const decision = changes.find((change) => change.id === id);

  if (decision) {
    return decisionEntry(decision, steps.filter((step) => step.decisionId === id));
  }

  const step = steps.find((s) => s.id === id);

  if (!step) {
    return null;
  }

  const change = changes.find((c) => c.id === step.decisionId);

  return step.target === 'rule' ? ruleEntry(change, id) : columnEntry(change, id);
}

/**
 * The commits of one chunk that changed the element, as {@link chunkChanges} of the BPMN history - a decision is
 * followed across a change of its id too.
 */
export function dmnChunkChanges(id, blobs, commits) {
  return chunkWith(id, blobs, commits, parse, dmnCommitChange, predecessorBy(drgElementsById));
}

/** The DRG elements of a version by id. */
function drgElementsById(defs) {
  return Object.fromEntries((defs.drgElement || []).map((element) => [ element.id, element ]));
}

async function parse(xml) {
  try {
    return (await parseDmn(xml)).definitions;
  } catch (err) {
    return BROKEN;
  }
}

function decisionEntry(change, own) {
  if (change.kind === 'unchanged' || !own.length) {
    return null;
  }

  if (change.kind === 'added' || change.kind === 'removed') {
    return historyEntry([ change.kind ], []);
  }

  const details = [];

  if (change.name.changed) {
    details.push('name: ' + arrow(change.name));
  }

  if (change.table && change.table.hitPolicy.changed) {
    details.push('hit policy: ' + arrow(change.table.hitPolicy));
  }

  details.push(...change.requirements.added.map((r) => 'requirement added: ' + r));
  details.push(...change.requirements.removed.map((r) => 'requirement removed: ' + r));

  if (change.literal && change.literal.changed) {
    details.push('expression: ' + arrow(change.literal));
  }

  if (change.logicNote) {
    details.push('decision logic changed');
  }

  details.push(...countsOf(own, 'rule', 'rule', 'rules'), ...countsOf(own, 'column', 'column', 'columns'));

  const changed = change.kind === 'changed';

  return historyEntry([ ...(changed ? [ 'changed' ] : []), ...(change.moved ? [ 'layout' ] : []) ], details);
}

/** E.g. `2 rules changed`, `1 rule added`: the steps of one target by kind, in the order of the kinds. */
function countsOf(steps, target, one, many) {
  const parts = [];

  for (const kind of KINDS) {
    const count = steps.filter((step) => step.target === target && step.kind === kind).length;

    if (count) {
      parts.push(count + ' ' + (count === 1 ? one : many) + ' ' + KIND_LABEL[kind].toLowerCase());
    }
  }

  return parts;
}

function ruleEntry(change, id) {
  const rule = change.table.rules.find((r) => r.id === id);
  const kinds = KINDS.filter((kind) => rule.kinds.has(kind));
  const details = [];

  if (rule.kinds.has('changed')) {
    for (const column of change.table.columns) {
      const cell = rule.cells.get(column.id);

      if (cell.changed && cell.old !== null && cell.new !== null) {
        details.push(columnName(column) + ': ' + arrow(cell));
      }
    }

    if (rule.annotation.changed) {
      details.push('annotation: ' + arrow(rule.annotation));
    }
  }

  if (rule.kinds.has('layout')) {
    details.push('rule ' + rule.oldNumber + ' → ' + rule.number);
  }

  return historyEntry(kinds, details);
}

function columnEntry(change, id) {
  const column = change.table.columns.find((c) => c.id === id);
  const details = column.kind !== 'changed' ? [] : [
    [ 'label', column.label ], [ column.type === 'input' ? 'expression' : 'name', column.expression ], [ 'type', column.typeRef ]
  ].filter(([ , pair ]) => pair.changed).map(([ what, pair ]) => what + ': ' + arrow(pair));

  return historyEntry([ column.kind ], details);
}

function arrow(pair) {
  return (pair.old ?? '∅') + ' → ' + (pair.new ?? '∅');
}

function columnName(column) {
  return column.label.new ?? column.label.old ?? column.expression.new ?? column.expression.old ?? column.id;
}
