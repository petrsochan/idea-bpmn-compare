/*
 * Comparison of two DMN files: one DecisionChange per DRG element, in the order the user steps through
 * them, and the flat list of steps derived from that. Elements, columns and rules are matched by id.
 * Layout: a DRG element whose shape in the DRD moved or was resized by more than the tolerance of the BPMN view
 * is `moved`; the waypoints of the requirement edges are not compared.
 */
import { LAYOUT_TOLERANCE } from '../layout.js';
import { diffTable, normalizeText } from './table-diff.js';

const LOGIC_NOTE = 'Decision logic changed (not a table) – see the XML.';

const ELEMENT_TYPES = {
  'dmn:Decision': 'decision',
  'dmn:InputData': 'inputData',
  'dmn:BusinessKnowledgeModel': 'businessKnowledgeModel',
  'dmn:KnowledgeSource': 'knowledgeSource'
};

// Least to most important, so the last one present wins.
const KIND_RANK = ['layout', 'changed', 'removed', 'added'];

function pair(oldValue, newValue) {
  return { old: oldValue, new: newValue, changed: oldValue !== newValue };
}

/** DRG elements of a definitions object that the comparison knows, in document order. */
function drgElements(defs) {
  return (defs?.drgElement || []).filter((element) => ELEMENT_TYPES[element.$type]);
}

/** The id behind a moddle reference, which is either the resolved element or a bare `{ id }`. */
function refId(ref) {
  return typeof ref === 'string' ? ref : ref?.id;
}

/** Shape bounds by element id, taken from the first DRD that shows the element. */
function shapePositions(defs) {
  const positions = new Map();
  for (const diagram of defs?.dmnDI?.diagrams || []) {
    for (const element of diagram.diagramElements || []) {
      const id = refId(element.dmnElementRef);
      if (id && element.bounds && !positions.has(id)) {
        const { x = 0, y = 0, width = 0, height = 0 } = element.bounds;
        positions.set(id, { x, y, width, height });
      }
    }
  }
  return positions;
}

/** The shape moved or was resized by more than the tolerance; false when either side has no shape. */
function shapeMoved(oldBounds, newBounds) {
  if (!oldBounds || !newBounds) {
    return false;
  }
  return ['x', 'y', 'width', 'height'].some((key) => Math.abs(oldBounds[key] - newBounds[key]) > LAYOUT_TOLERANCE);
}

/** The ids of everything an element requires, without the '#'. */
function requirementIds(element) {
  const ids = new Set();
  const add = (list, ...props) => {
    for (const requirement of list || []) {
      for (const prop of props) {
        const href = requirement[prop]?.href;
        if (href) {
          ids.add(href.replace(/^#/, ''));
        }
      }
    }
  };
  add(element.informationRequirement, 'requiredDecision', 'requiredInput');
  add(element.knowledgeRequirement, 'requiredKnowledge');
  add(element.authorityRequirement, 'requiredDecision', 'requiredInput', 'requiredAuthority');
  return ids;
}

function logicOf(element) {
  return element.$type === 'dmn:Decision' ? element.decisionLogic ?? null : null;
}

/** Structural fingerprint of a moddle subtree, ignoring ids, for logic we only compare as a whole. */
function fingerprint(node) {
  try {
    return JSON.stringify(node, (key, value) => (key === 'id' || key.startsWith('$') ? undefined : value));
  } catch {
    return null; // not serializable (cycle): treated as different
  }
}

function sameLogic(a, b) {
  const fa = fingerprint(a);
  return a.$type === b.$type && fa !== null && fa === fingerprint(b);
}

/** Table, literal text pair and note for the logic of a decision present on at least one side. */
function compareLogic(oldLogic, newLogic) {
  const is = (type) => (logic) => !logic || logic.$type === type;
  const result = { table: null, literal: null, logicNote: null };

  if (!oldLogic && !newLogic) {
    return result;
  }
  if (is('dmn:DecisionTable')(oldLogic) && is('dmn:DecisionTable')(newLogic)) {
    result.table = diffTable(oldLogic, newLogic);
  } else if (is('dmn:LiteralExpression')(oldLogic) && is('dmn:LiteralExpression')(newLogic)) {
    result.literal = pair(
      oldLogic ? normalizeText(oldLogic.text) : null,
      newLogic ? normalizeText(newLogic.text) : null
    );
  } else if (!oldLogic || !newLogic || !sameLogic(oldLogic, newLogic)) {
    result.logicNote = LOGIC_NOTE;
  }
  return result;
}

function tableChanged(table) {
  return table.hitPolicy.changed || table.aggregation.changed
    || table.columns.some((column) => column.kind !== 'unchanged')
    || table.rules.some((rule) => rule.kinds.size > 0);
}

function compareElement(id, oldElement, newElement, moved) {
  const element = newElement ?? oldElement;
  const oldRequirements = oldElement ? requirementIds(oldElement) : new Set();
  const newRequirements = newElement ? requirementIds(newElement) : new Set();
  const requirements = {
    added: [...newRequirements].filter((r) => !oldRequirements.has(r)).sort(),
    removed: [...oldRequirements].filter((r) => !newRequirements.has(r)).sort()
  };
  const name = pair(
    oldElement ? normalizeText(oldElement.name) : null,
    newElement ? normalizeText(newElement.name) : null
  );
  const { table, literal, logicNote } = compareLogic(
    oldElement && logicOf(oldElement),
    newElement && logicOf(newElement)
  );

  let kind;
  if (!oldElement) {
    kind = 'added';
  } else if (!newElement) {
    kind = 'removed';
  } else {
    const changed = name.changed || requirements.added.length > 0 || requirements.removed.length > 0
      || (table && tableChanged(table)) || literal?.changed || logicNote;
    kind = changed ? 'changed' : moved ? 'layout' : 'unchanged';
  }

  return {
    id, elementType: ELEMENT_TYPES[element.$type], kind, moved: !!moved && !!oldElement && !!newElement,
    name, requirements, table, literal, logicNote
  };
}

/**
 * Compares two DMN definitions. A null side means the file is absent there, so everything is added or removed.
 * The result is in step order: the new elements with a shape in the DRD from top to bottom and left to right,
 * then the other new elements in document order, then the removed ones in the old document order.
 *
 * @param {object | null} oldDefs dmn:Definitions of the old version
 * @param {object | null} newDefs dmn:Definitions of the new version
 * @returns {object[]} DecisionChange[]
 */
export function compareDmn(oldDefs, newDefs) {
  const oldElements = new Map(drgElements(oldDefs).map((element) => [element.id, element]));
  const newList = drgElements(newDefs);
  const newElements = new Map(newList.map((element) => [element.id, element]));
  const positions = shapePositions(newDefs);
  const oldPositions = shapePositions(oldDefs);

  const placed = newList
    .filter((element) => positions.has(element.id))
    .sort((a, b) => {
      const pa = positions.get(a.id);
      const pb = positions.get(b.id);
      return pa.y - pb.y || pa.x - pb.x;
    });
  const unplaced = newList.filter((element) => !positions.has(element.id));
  const removed = [...oldElements.keys()].filter((id) => !newElements.has(id));

  return [
    ...placed.map((element) => element.id),
    ...unplaced.map((element) => element.id),
    ...removed
  ].map((id) => compareElement(id, oldElements.get(id), newElements.get(id),
    shapeMoved(oldPositions.get(id), positions.get(id))));
}

/**
 * The kinds a step shows as: a rule's own kinds (it may be changed and moved), a decision changed and moved both,
 * anything else its one kind.
 *
 * @param {object} step of {@link dmnSteps}
 * @param {object} change the DecisionChange of the step's decision
 */
export function stepKinds(step, change) {
  if (step.target === 'rule') {
    return change.table.rules.find((rule) => rule.id === step.id).kinds;
  }
  if (step.target === 'decision' && change.moved && step.kind === 'changed') {
    return new Set(['changed', 'layout']);
  }
  return new Set([step.kind]);
}

function topKind(kinds) {
  return KIND_RANK.findLast((kind) => kinds.has(kind));
}

/**
 * The flat list of things to step through: per decision first the decision itself (when it is added or
 * removed, something outside the columns and rules changed, or its shape moved - then `layout` when nothing else
 * changed), then its changed columns, then its changed rules.
 *
 * @param {object[]} changes DecisionChange[] in step order
 * @returns {{decisionId: string, target: 'decision' | 'column' | 'rule', id: string, kind: string}[]}
 */
export function dmnSteps(changes) {
  const steps = [];
  for (const change of changes) {
    const { table } = change;
    const addedOrRemoved = change.kind === 'added' || change.kind === 'removed';
    const decisionChanged = addedOrRemoved
      || change.name.changed
      || (table && (table.hitPolicy.changed || table.aggregation.changed))
      || change.requirements.added.length > 0 || change.requirements.removed.length > 0
      || change.literal?.changed || change.logicNote;
    if (decisionChanged || change.moved) {
      steps.push({
        decisionId: change.id,
        target: 'decision',
        id: change.id,
        kind: addedOrRemoved ? change.kind : decisionChanged ? 'changed' : 'layout'
      });
    }
    for (const column of table?.columns || []) {
      if (column.kind !== 'unchanged') {
        steps.push({ decisionId: change.id, target: 'column', id: column.id, kind: column.kind });
      }
    }
    for (const rule of table?.rules || []) {
      if (rule.kinds.size > 0) {
        steps.push({ decisionId: change.id, target: 'rule', id: rule.id, kind: topKind(rule.kinds) });
      }
    }
  }
  return steps;
}

/**
 * Where every id of a file lives, for following the editor caret: decisions, columns, rules and the
 * entries of a rule (which map to the rule and to the column at the same position).
 *
 * @param {object} defs dmn:Definitions
 * @returns {Map<string, {decisionId: string, ruleId?: string, columnId?: string}>}
 */
export function indexIds(defs) {
  const index = new Map();
  for (const element of drgElements(defs)) {
    index.set(element.id, { decisionId: element.id });
    const table = logicOf(element);
    if (table?.$type !== 'dmn:DecisionTable') {
      continue;
    }
    const inputs = table.input || [];
    const outputs = table.output || [];
    for (const column of [...inputs, ...outputs]) {
      if (column.id) {
        index.set(column.id, { decisionId: element.id, columnId: column.id });
        if (column.inputExpression?.id) {
          index.set(column.inputExpression.id, { decisionId: element.id, columnId: column.id });
        }
      }
    }
    for (const rule of table.rule || []) {
      if (!rule.id) {
        continue;
      }
      index.set(rule.id, { decisionId: element.id, ruleId: rule.id });
      const entries = [
        ...(rule.inputEntry || []).map((entry, i) => [entry, inputs[i]]),
        ...(rule.outputEntry || []).map((entry, i) => [entry, outputs[i]])
      ];
      for (const [entry, column] of entries) {
        if (entry.id) {
          index.set(entry.id, column?.id
            ? { decisionId: element.id, ruleId: rule.id, columnId: column.id }
            : { decisionId: element.id, ruleId: rule.id });
        }
      }
    }
  }
  return index;
}
