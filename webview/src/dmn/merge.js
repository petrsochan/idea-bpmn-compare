import { isOpen } from '../merge-changes.js';
import { compareDmn, dmnSteps } from './compare.js';

/*
 * A three-way merge of a DMN file in terms of its steps - decisions, columns and rules: what ours and theirs each
 * changed against the base, which of those both sides changed, whether that is a conflict, and where the result
 * stands. Pure; the per-side steps are exactly those the two-pane DMN view would step through.
 */

export { isOpen };

/**
 * The steps of old → new by id, each with the kinds it shows as: a rule its own kinds (it may be changed and
 * moved), anything else its one kind.
 *
 * @param {object | null} oldDefs
 * @param {object | null} newDefs
 * @returns {Map<string, { decisionId: string, target: string, id: string, kind: string, kinds: Set<string> }>}
 */
export function stepsById(oldDefs, newDefs) {
  const changes = compareDmn(oldDefs, newDefs);
  const rules = new Map();

  for (const change of changes) {
    for (const rule of change.table?.rules || []) {
      rules.set(rule.id, rule);
    }
  }

  return new Map(dmnSteps(changes).map((step) => [ step.id, {
    ...step,
    kinds: step.target === 'rule' ? rules.get(step.id).kinds : new Set([ step.kind ])
  } ]));
}

/**
 * One entry per step either side made: which side made it, and for both sides whether they disagree. Both sides
 * disagree when ours' and theirs' versions differ in more than the position of a rule - two different edits of
 * a cell, or an edit on one side and a removal on the other; the same edit on both sides is no conflict.
 *
 * @param {object | null} base dmn:Definitions of the base; null when the base is not available
 * @param {object | null} ours
 * @param {object | null} theirs
 * @returns {Map<string, { id: string, decisionId: string, side: 'ours'|'theirs'|'both', conflict: boolean }>}
 */
export function mergeEntries(base, ours, theirs) {
  const fromOurs = ours ? stepsById(base, ours) : new Map();
  const fromTheirs = theirs ? stepsById(base, theirs) : new Map();
  const between = ours && theirs ? stepsById(ours, theirs) : new Map();
  const entries = new Map();

  for (const id of new Set([ ...fromOurs.keys(), ...fromTheirs.keys() ])) {
    const o = fromOurs.get(id);
    const t = fromTheirs.get(id);
    const side = o && t ? 'both' : o ? 'ours' : 'theirs';
    const differ = between.get(id);

    entries.set(id, {
      id,
      decisionId: (o || t).decisionId,
      side,
      conflict: side === 'both' && !!differ && [ ...differ.kinds ].some((kind) => kind !== 'layout')
    });
  }

  return entries;
}

/**
 * Where the result stands for each entry, with the states of the BPMN merge: taken from `ours`, from `theirs`,
 * from `both` (the sides agree), still `base`, or `other` (edited by hand, or combining the sides).
 *
 * @param {Map<string, object>} entries from {@link mergeEntries}
 * @param {object | null} result dmn:Definitions of the result; null leaves every state unknown
 * @returns {Map<string, string>} by step id
 */
export function resultStates(entries, base, ours, theirs, result) {
  const states = new Map();

  if (!result) {
    return states;
  }

  const fromBase = stepsById(base, result);
  const fromOurs = ours ? stepsById(ours, result) : null;
  const fromTheirs = theirs ? stepsById(theirs, result) : null;

  for (const entry of entries.values()) {
    const eqOurs = !!fromOurs && !fromOurs.has(entry.id);
    const eqTheirs = !!fromTheirs && !fromTheirs.has(entry.id);
    const eqBase = !fromBase.has(entry.id);
    let state;

    if (entry.side === 'ours') {
      state = eqOurs ? 'ours' : eqBase ? 'base' : 'other';
    } else if (entry.side === 'theirs') {
      state = eqTheirs ? 'theirs' : eqBase ? 'base' : 'other';
    } else if (eqOurs && eqTheirs) {
      state = 'both';
    } else if (eqOurs) {
      state = 'ours';
    } else if (eqTheirs) {
      state = 'theirs';
    } else {
      state = eqBase ? 'base' : 'other';
    }

    states.set(entry.id, state);
  }

  return states;
}

/** Counts for the conflict chip: the entries both sides changed, and how many of them are still open. */
export function bothCounts(entries, states) {
  let both = 0;
  let open = 0;

  for (const entry of entries.values()) {
    if (entry.side === 'both') {
      both++;
      open += isOpen(entry, states) ? 1 : 0;
    }
  }

  return { both, open };
}
