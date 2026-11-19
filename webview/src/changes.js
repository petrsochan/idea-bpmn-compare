import { compareExtensions } from './extensions.js';
import { displayName } from './format.js';

/**
 * Change kinds in the order the filter chips use; also the sort order of the change list.
 * An element reported by several buckets is labelled with the first kind it matches here.
 */
export const KINDS = [ 'added', 'removed', 'changed', 'layout' ];

/**
 * Flattens a bpmn-js-differ result into one list of changes.
 *
 * Each entry is `{ id, kinds, model, attrs, kind }`. An element can legitimately land in several
 * buckets - typically changed *and* moved - so it becomes a single entry that keeps every kind in
 * `kinds`; otherwise the chip counts would disagree with the list. `kind` is the first matching
 * {@link KINDS} entry and decides how the element is drawn.
 */
export function toChangeList(changes, newElements = {}, oldElements = {}) {
  if (!changes) {
    return [];
  }

  const byId = new Map();

  function entry(id, model) {
    let e = byId.get(id);

    if (!e) {
      e = { id, kinds: new Set(), model, attrs: null };
      byId.set(id, e);
    }

    e.model = e.model || model;

    return e;
  }

  for (const [ id, model ] of Object.entries(changes._added || {})) {
    entry(id, model).kinds.add('added');
  }

  for (const [ id, model ] of Object.entries(changes._removed || {})) {
    entry(id, model).kinds.add('removed');
  }

  for (const [ id, change ] of Object.entries(changes._changed || {})) {
    const e = entry(id, change.model);
    e.kinds.add('changed');
    // bpmn-js-differ 4+ reports oldValue from the revision and newValue from the current file, as diff(old, new)
    e.attrs = { ...change.attrs };
  }

  for (const [ id, model ] of Object.entries(changes._layoutChanged || {})) {
    entry(id, model).kinds.add('layout');
  }

  addExtensionChanges(byId, entry, newElements, oldElements);
  addLaneChanges(byId, entry, newElements, oldElements);

  const list = [ ...byId.values() ];

  for (const e of list) {
    e.kind = KINDS.find((k) => e.kinds.has(k));
  }

  list.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || displayName(a).localeCompare(displayName(b)));

  return list;
}

/**
 * Adds what bpmn-js-differ cannot see: differences inside extensionElements.
 *
 * An element present on both sides gets its extension differences merged into its attributes - and
 * becomes a `changed` entry even when the differ reported nothing about it at all, which is the case
 * for a pure Camunda or Zeebe edit. An element only on one side is already reported as added or
 * removed, so its extensions add no information there.
 */
function addExtensionChanges(byId, entry, newElements, oldElements) {
  for (const [ id, newElement ] of Object.entries(newElements)) {
    const oldElement = oldElements[id];

    if (!oldElement) {
      continue;
    }

    const extensionAttrs = compareExtensions(oldElement, newElement);

    if (!Object.keys(extensionAttrs).length) {
      continue;
    }

    const e = entry(id, newElement);
    e.kinds.add('changed');
    // oriented like the differ's attributes: old = revision, new = current
    e.attrs = Object.assign(e.attrs || {}, extensionAttrs);
  }
}

/**
 * Adds what bpmn-js-differ does not see either: an element moved to another lane. The differ compares an
 * element's own properties, and lane membership is kept on the lanes (`flowNodeRef`), so a task moved from
 * one lane to another - a change of who does it - would only show as moved. It becomes a `changed` entry
 * with a `lane` attribute, e.g. `lane: "Warehouse" → "Sales"`.
 */
function addLaneChanges(byId, entry, newElements, oldElements) {
  const newLanes = lanesOf(newElements);
  const oldLanes = lanesOf(oldElements);

  if (!newLanes.size && !oldLanes.size) {
    return;
  }

  for (const [ id, newElement ] of Object.entries(newElements)) {
    if (!oldElements[id] || isLane(newElement)) {
      continue;
    }

    const oldLane = oldLanes.get(id);
    const newLane = newLanes.get(id);

    if (oldLane !== newLane) {
      const e = entry(id, newElement);
      e.kinds.add('changed');
      e.attrs = Object.assign(e.attrs || {}, { lane: { oldValue: oldLane, newValue: newLane } });
    }
  }
}

function isLane(element) {
  return element && element.$type === 'bpmn:Lane';
}

/**
 * The lane each flow node is in, by node id, named from the outermost lane in: `Shop / Packing`. A lane
 * without a name is called by its id.
 */
function lanesOf(elements) {
  const lanes = Object.values(elements).filter(isLane);
  const parent = new Map();

  for (const lane of lanes) {
    for (const child of (lane.childLaneSet && lane.childLaneSet.lanes) || []) {
      parent.set(child, lane);
    }
  }

  const path = (lane) => {
    const names = [];

    for (let l = lane; l; l = parent.get(l)) {
      names.unshift((l.name || '').trim() || l.id);
    }

    return names;
  };

  const result = new Map();
  const depth = new Map();

  for (const lane of lanes) {
    const names = path(lane);

    for (const node of lane.flowNodeRef || []) {
      const id = node && node.id;

      // a node is listed by its lane and may be by the lanes around it too - the innermost one names it
      if (id && names.length > (depth.get(id) || 0)) {
        result.set(id, names.join(' / '));
        depth.set(id, names.length);
      }
    }
  }

  return result;
}
