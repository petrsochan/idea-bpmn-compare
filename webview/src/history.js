import { BpmnModdle } from 'bpmn-moddle';
import { diff } from './differ.js';

import { KINDS, toChangeList } from './changes.js';
import { KIND_LABEL, describeAttrs } from './format.js';
import { diByElementId, dropMinorLayoutChanges } from './layout.js';

/*
 * What one commit did to one element, for the element history. Runs the same pipeline as the view -
 * differ, extension elements, layout tolerance - so a commit is listed exactly when the diff it opens
 * shows the element as changed. No DOM here; tested in ../test/history.test.js.
 */

const SUMMARY_MAX = 120;

/**
 * @param {string} id element id
 * @param {string|null} before the file in the commit's first parent, null if it did not exist
 * @param {string|null} after the file in the commit, null if the commit deleted it
 * @returns {Promise<{ kinds: string[], summary: string } | null>} null when the commit did not touch the
 *   element, or when a side does not parse - one broken version must not end the whole history
 */
export async function commitChange(id, before, after, moddle = new BpmnModdle()) {
  const oldDefs = before == null ? null : await parse(moddle, before);
  const newDefs = after == null ? null : await parse(moddle, after);

  return oldDefs === BROKEN || newDefs === BROKEN ? null : changeBetween(id, oldDefs, newDefs);
}

/**
 * The commits of one chunk that changed the element, in their order.
 *
 * Versions travel once per chunk, by blob id: in a linear history a commit's `before` is the next
 * commit's `after`, so sending and parsing them per commit would double both. Each version is parsed
 * once and shared by the commits that use it - the differ does not modify the definitions it reads.
 *
 * The element is followed across a change of its id: a commit that seems to add it, while it removes one element
 * of the same type and name, gave that element the new id - it is listed as `Id changed`, and the commits before
 * it are asked about the old id. Each entry carries the id it is about; the entry of the id change carries the id
 * followed from then on as `previousId`.
 *
 * @param {Object<string, string>} blobs blob id -> BPMN XML
 * @param {Array<{ hash: string, before: string|null, after: string|null }>} commits blob ids, null = absent,
 *   newest first
 * @returns {Promise<Array<{ hash: string, kinds: string[], summary: string, id: string, previousId?: string }>>}
 */
export function chunkChanges(id, blobs, commits, moddle = new BpmnModdle()) {
  return chunkWith(id, blobs, commits, (xml) => parse(moddle, xml), changeBetween, predecessor);
}

/**
 * The commits of one chunk whose change `between` reports, in their order - {@link chunkChanges} for any kind of
 * file: `parse` reads a version (resolving to {@link BROKEN} when it cannot), `between` tells what one commit did
 * to an id, `predecessorOf` which element of the old version the commit gave this id, if any.
 *
 * @param {(xml: string) => Promise<object>} parseXml
 * @param {(id: string, oldDefs: object|null, newDefs: object|null) => ({ kinds: string[], summary: string } | null)} between
 * @param {(id: string, oldDefs: object, newDefs: object) => (string | null)} [predecessorOf]
 */
export async function chunkWith(id, blobs, commits, parseXml, between, predecessorOf = () => null) {
  const parsed = new Map();
  const version = (blobId) => {
    if (blobId == null) {
      return null;
    }

    if (!parsed.has(blobId)) {
      // a blob the host could not read counts as broken
      parsed.set(blobId, typeof blobs[blobId] === 'string' ? parseXml(blobs[blobId]) : BROKEN);
    }

    return parsed.get(blobId);
  };
  const entries = [];
  let current = id;

  for (const commit of commits) {
    const oldDefs = await version(commit.before);
    const newDefs = await version(commit.after);
    const change = oldDefs === BROKEN || newDefs === BROKEN ? null : between(current, oldDefs, newDefs);

    if (!change) {
      continue;
    }

    const previous = oldDefs && newDefs && change.kinds.includes('added') ? predecessorOf(current, oldDefs, newDefs) : null;

    if (previous) {
      entries.push({ hash: commit.hash, ...idChange(previous, current), id: current, previousId: previous });
      current = previous;
    } else {
      entries.push({ hash: commit.hash, ...change, id: current });
    }
  }

  return entries;
}

/** The entry of a commit that gave an element a new id. */
function idChange(previous, current) {
  return historyEntry([ 'changed' ], [ 'id: ' + previous + ' → ' + current ]);
}

/**
 * The element of `oldDefs` that the commit replaced by `id`: the only one removed by it that has the type and the
 * (non-empty) name of `id` in `newDefs`. Null when there is no such element or more than one.
 *
 * @param {(defs: object) => Object<string, object>} elementsOf the elements of a version by id
 */
export function predecessorBy(elementsOf) {
  return (id, oldDefs, newDefs) => {
    const newElements = elementsOf(newDefs);
    const element = newElements[id];
    const name = element && (element.name || '').trim();

    if (!name) {
      return null;
    }

    const candidates = Object.entries(elementsOf(oldDefs)).filter(([ oldId, old ]) =>
      !(oldId in newElements) && old.$type === element.$type && (old.name || '').trim() === name);

    return candidates.length === 1 ? candidates[0][0] : null;
  };
}

const predecessor = predecessorBy(elementsById);

/** Marks a version that does not parse: one broken commit must not end the whole history. */
export const BROKEN = Symbol('broken');

async function parse(moddle, xml) {
  try {
    return (await moddle.fromXML(xml)).rootElement;
  } catch (err) {
    return BROKEN;
  }
}

function changeBetween(id, oldDefs, newDefs) {
  if (!oldDefs || !newDefs) {
    const present = oldDefs || newDefs;

    return present && elementsById(present)[id] ? result([ newDefs ? 'added' : 'removed' ], null) : null;
  }

  const changes = toChangeList(dropMinorLayoutChanges(diff(oldDefs, newDefs), oldDefs, newDefs),
    elementsById(newDefs), elementsById(oldDefs));
  const change = changes.find((c) => c.id === id);

  return change ? result(KINDS.filter((k) => change.kinds.has(k)), change.attrs) : null;
}

/** Every element drawn in the diagram, by id - what the view collects from its element registry. */
export function elementsById(defs) {
  const result = {};

  for (const [ id, di ] of diByElementId(defs)) {
    result[id] = di.bpmnElement;
  }

  return result;
}

function result(kinds, attrs) {
  const details = kinds.includes('changed') && attrs && Object.keys(attrs).length
    ? describeAttrs(attrs).split('\n')
    : [];

  return historyEntry(kinds, details);
}

/** An entry of the history: its kinds, and a summary like `Changed: name: "a" → "b"; type: …`, cut to fit a row. */
export function historyEntry(kinds, details) {
  let summary = kinds.map((k) => KIND_LABEL[k]).join(' + ');

  if (details.length) {
    summary += ': ' + details.join('; ');
  }

  return { kinds, summary: summary.length > SUMMARY_MAX ? summary.slice(0, SUMMARY_MAX - 1) + '…' : summary };
}
