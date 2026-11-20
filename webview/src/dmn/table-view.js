import { decisionKindWord } from '../format.js';

/*
 * The merged view of one decision: the header line (name, hit policy, requirement changes) and below it the
 * merged table of both versions, or the literal expression old → new. Built from a DecisionChange of
 * compare.js; the DOM only, no state.
 */

const ELEMENT_TYPE_LABEL = {
  decision: 'Decision',
  inputData: 'Input data',
  businessKnowledgeModel: 'Business knowledge model',
  knowledgeSource: 'Knowledge source'
};

function el(tag, className, text) {
  const node = document.createElement(tag);

  if (className) {
    node.className = className;
  }

  if (text !== undefined && text !== null) {
    node.textContent = text;
  }

  return node;
}

/**
 * The value of a pair as the user reads it: one value when it did not change (or exists on one side only),
 * otherwise the old one struck through, an arrow and the new one.
 *
 * @param {{ old: string | null, new: string | null, changed: boolean }} pair
 * @returns {Node[]}
 */
function pairNodes(pair) {
  if (pair.changed && pair.old !== null && pair.new !== null) {
    return [ el('del', null, pair.old), document.createTextNode(' → '), el('ins', null, pair.new) ];
  }

  return [ document.createTextNode(pair.new ?? pair.old ?? '') ];
}

/** The pair of what a column header shows first: its label, else its expression (inputs) or name (outputs). */
function headerName(column) {
  const before = column.label.old ?? column.expression.old;
  const after = column.label.new ?? column.expression.new;

  // a column with neither (hand-written XML) is at least named by its id
  if (before === null && after === null) {
    return { old: column.id, new: column.id, changed: false };
  }

  return { old: before, new: after, changed: before !== after };
}

/** The name of a decision (or other DRG element) as shown in the header line and the change list. */
export function decisionName(change) {
  return change.name.new ?? change.name.old ?? change.id;
}

/**
 * Fills the header line: the decision's name (old → new when renamed), its kind of change, the hit policy
 * and whether rule order matters for it, and the requirements that were added or removed.
 *
 * @param {HTMLElement} container
 * @param {object | null} change DecisionChange, or null when there is nothing to show
 */
export function renderHeader(container, change) {
  container.textContent = '';

  if (!change) {
    return;
  }

  const name = el('span', 'dmn-name');
  name.append(...(change.name.old === null && change.name.new === null ? [ document.createTextNode(change.id) ] : pairNodes(change.name)));
  name.dataset.decisionId = change.id;
  container.append(name);

  container.append(el('span', 'dmn-type', ELEMENT_TYPE_LABEL[change.elementType] || change.elementType));

  if (change.kind !== 'unchanged') {
    container.append(el('span', 'dmn-kind ' + change.kind, decisionKindWord(change)));
  }

  const { table } = change;

  if (table) {
    const policy = el('span', 'dmn-policy');
    const hit = { ...table.hitPolicy };
    const aggregation = table.aggregation;

    if (aggregation.old || aggregation.new) {
      hit.old = hit.old && (hit.old + (aggregation.old ? ' ' + aggregation.old : ''));
      hit.new = hit.new && (hit.new + (aggregation.new ? ' ' + aggregation.new : ''));
      hit.changed = hit.old !== hit.new;
    }

    policy.append('Hit policy: ', ...pairNodes(hit), ' · ' + (table.orderMatters ? 'order matters' : 'order does not matter'));
    container.append(policy);
  }

  const requirements = [
    ...change.requirements.added.map((id) => 'requirement added: ' + id),
    ...change.requirements.removed.map((id) => 'requirement removed: ' + id)
  ];

  if (requirements.length) {
    container.append(el('span', 'dmn-requirements', requirements.join(', ')));
  }
}

/**
 * Fills the content area with the decision's logic: the merged table, the literal expression or a note.
 *
 * @param {HTMLElement} container
 * @param {object} change DecisionChange
 * @param {object} options
 * @param {boolean} options.onlyChanged show only rules with a change the filter shows
 * @param {string | null} options.selectedId the rule or column stepped to, highlighted
 * @param {(kinds: Set<string>) => boolean} options.isVisible whether the filter shows a rule with these kinds
 * @param {(id: string) => string} [options.classOf] extra classes of a rule's row or a column's header, by id:
 *   in a merge, whether both sides changed it
 */
export function renderTable(container, change, { onlyChanged, selectedId, isVisible, classOf = () => '' }) {
  container.textContent = '';

  if (change.table) {
    container.append(tableOf(change.table, { onlyChanged, selectedId, isVisible, classOf }));
  } else if (change.literal) {
    const literal = change.literal;
    const kind = literal.old === null ? 'added' : literal.new === null ? 'removed' : literal.changed ? 'changed' : '';
    const node = el('pre', 'dmn-literal ' + kind);

    node.append(...pairNodes(literal));
    container.append(node);
  }

  if (change.logicNote) {
    container.append(el('p', 'dmn-note', change.logicNote));
  } else if (!change.table && !change.literal) {
    container.append(el('p', 'dmn-note', change.elementType === 'decision' ? 'This decision has no logic.' : 'No decision logic.'));
  }
}

/** A note instead of the decision, e.g. when the two versions cannot be compared. */
export function renderNote(container, text) {
  container.textContent = '';
  container.append(el('p', 'dmn-note', text));
}

function tableOf(table, { onlyChanged, selectedId, isVisible, classOf }) {
  const node = el('table', 'dmn-rules');
  const head = el('tr');
  const firstOutput = table.columns.find((column) => column.type === 'output');

  /** Classes a header or body cell of a column carries: its type, kind and the input | output divider. */
  const columnClass = (column) => column.type + ' ' + column.kind + (column === firstOutput ? ' first-output' : '');
  const addClasses = (node, id) => {
    const extra = classOf(id);

    if (extra) {
      node.classList.add(...extra.split(' '));
    }
  };

  head.append(el('th', 'number', '#'));

  for (const column of table.columns) {
    const th = el('th', columnClass(column));
    const name = headerName(column);

    th.append(el('div', 'column-name'));
    th.firstChild.append(...pairNodes(name));

    // the expression (or output name) below the label, as Camunda Modeler shows it
    if (column.label.old !== null || column.label.new !== null) {
      const detail = el('div', 'column-expression');
      detail.append(...pairNodes(column.expression));

      if (column.typeRef.old !== null || column.typeRef.new !== null) {
        detail.append(' : ', ...pairNodes(column.typeRef));
      }

      th.append(detail);
    }

    th.dataset.columnId = column.id;
    th.classList.toggle('selected', column.id === selectedId);
    addClasses(th, column.id);
    head.append(th);
  }

  head.append(el('th', 'annotation', 'Annotation'));

  const thead = el('thead');
  thead.append(head);

  const tbody = el('tbody');
  const fragment = document.createDocumentFragment();

  for (const rule of table.rules) {
    if (onlyChanged && !(rule.kinds.size && isVisible(rule.kinds))) {
      continue;
    }

    const row = ruleRow(rule, table.columns, columnClass, selectedId);

    addClasses(row, rule.id);
    fragment.append(row);
  }

  if (!fragment.childNodes.length) {
    const empty = el('tr', 'empty');
    const td = el('td', null, table.rules.length ? 'No changed rules.' : 'No rules.');
    td.colSpan = table.columns.length + 2;
    empty.append(td);
    fragment.append(empty);
  }

  tbody.append(fragment);
  node.append(thead, tbody);

  return node;
}

function ruleRow(rule, columns, columnClass, selectedId) {
  const tr = el('tr', [ ...rule.kinds ].join(' '));
  const number = el('td', 'number', rule.number !== null ? String(rule.number) : '(was ' + rule.oldNumber + ')');

  if (rule.kinds.has('layout')) {
    number.append(el('span', 'note', 'from ' + rule.oldNumber));
  }

  tr.append(number);

  for (const column of columns) {
    const cell = rule.cells.get(column.id);
    const td = el('td', columnClass(column));

    td.append(...pairNodes(cell));
    tr.append(td);
  }

  const annotation = el('td', 'annotation');
  annotation.append(...pairNodes(rule.annotation));
  tr.append(annotation);

  tr.dataset.ruleId = rule.id;
  tr.classList.toggle('selected', rule.id === selectedId);

  return tr;
}
