import { KINDS } from '../changes.js';
import { KIND_LABEL, decisionKindWord } from '../format.js';
import { NOT_TAKEN_TIP } from '../merge-changes.js';
import { setTip } from '../tooltips.js';
import { decisionName } from './table-view.js';

/*
 * The DMN change list: the DOM of the side list in DMN mode, grouped by decision, and the words for each step.
 * It reuses the row markup of change-list.js (kind, name, type, attrs) so both modes look alike.
 */

const TYPE_LABEL = {
  decision: 'Decision',
  inputData: 'Input data',
  businessKnowledgeModel: 'Knowledge model',
  knowledgeSource: 'Knowledge source'
};

/** E.g. `1 added, 1 removed, 1 changed, 1 moved, 1 column added`: rules by kind, then columns. */
export function summaryOf(change, own) {
  const parts = [];

  for (const kind of KINDS) {
    const rules = own.filter((step) => step.target === 'rule' && step.kinds.has(kind)).length;

    if (rules) {
      parts.push(rules + ' ' + KIND_LABEL[kind].toLowerCase());
    }
  }

  for (const kind of KINDS) {
    const columns = own.filter((step) => step.target === 'column' && step.kind === kind).length;

    if (columns) {
      parts.push(columns + (columns === 1 ? ' column ' : ' columns ') + KIND_LABEL[kind].toLowerCase());
    }
  }

  return parts.length ? parts.join(', ') : decisionKindWord(change);
}

/**
 * Fills the change list: a row per decision with what changed in it, a row per step under it, in step order.
 *
 * @param {HTMLElement} list the `#change-list` element
 * @param {object} options
 * @param {object[]} options.shown the steps the filter shows, each with its `kinds`
 * @param {string} options.empty the text of the list when no step is shown
 * @param {Map<string, object>} options.byId DecisionChange by id
 * @param {Set<string>} options.visibleKinds the kinds the filter shows, for the colour of a step's kind
 * @param {(id: string) => void} options.onSelect a row was clicked: the decision's or the step's id
 * @param {(step) => ({ className?: string, text?: string, state?: string, notTaken?: boolean } | null)} [options.tagOf]
 *   in a merge, what the kind column
 *   says instead of the kind - a conflict, a change of both sides
 */
export function renderDmnList(list, { shown, empty, byId, visibleKinds, onSelect, tagOf = () => null }) {
  list.textContent = '';

  if (!shown.length) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = empty;
    list.appendChild(li);
    return;
  }

  let group = null;

  for (const step of shown) {
    const change = byId.get(step.decisionId);

    if (group !== change) {
      group = change;
      list.appendChild(groupRow(change, shown.filter((s) => s.decisionId === change.id), onSelect));
    }

    list.appendChild(stepRow(step, change, visibleKinds, onSelect, tagOf(step)));
  }
}

function groupRow(change, own, onSelect) {
  const li = document.createElement('li');
  li.className = 'group';
  li.dataset.decisionId = change.id;

  const name = document.createElement('span');
  name.className = 'group-name';
  name.textContent = decisionName(change) + ' – ' + summaryOf(change, own);
  setTip(name, change.id);

  li.append(name);
  li.addEventListener('click', () => onSelect(change.id));

  return li;
}

function stepRow(step, change, visibleKinds, onSelect, tag) {
  const li = document.createElement('li');
  li.className = 'step';

  const kind = document.createElement('span');
  const kinds = KINDS.filter((k) => step.kinds.has(k)).map((k) => KIND_LABEL[k]).join(' + ');

  if (tag && tag.text) {
    kind.className = 'kind ' + tag.className;
    kind.textContent = tag.text;
    setTip(kind, kinds);
  } else {
    kind.className = 'kind ' + KINDS.find((k) => step.kinds.has(k) && visibleKinds.has(k));
    kind.textContent = kinds;
  }

  // a change of one side: its kinds, then where the result stands
  if (tag && tag.state) {
    kind.textContent += ' · ' + tag.state;
    kind.classList.toggle('not-taken', !!tag.notTaken);

    if (tag.notTaken) {
      setTip(kind, NOT_TAKEN_TIP);
    }
  }

  const { name, type, details } = describeStep(step, change);

  const nameEl = document.createElement('span');
  nameEl.textContent = name;
  setTip(nameEl, step.id);

  const typeEl = document.createElement('span');
  typeEl.className = 'type';
  typeEl.textContent = type;

  li.append(kind, nameEl, typeEl);

  if (details) {
    const attrs = document.createElement('span');
    attrs.className = 'attrs';
    attrs.textContent = details;
    li.append(document.createElement('span'), attrs);
  }

  li.dataset.changeId = step.id;
  li.addEventListener('click', () => onSelect(step.id));

  return li;
}

/** Name, type and the detail line of a step's row in the change list. */
function describeStep(step, change) {
  if (step.target === 'column') {
    const column = change.table.columns.find((c) => c.id === step.id);
    const details = [ [ 'label', column.label ], [ column.type === 'input' ? 'expression' : 'name', column.expression ],
      [ 'type', column.typeRef ] ]
      .filter(([ , pair ]) => step.kind === 'changed' && pair.changed)
      .map(([ what, pair ]) => what + ': ' + arrow(pair));

    return { name: columnName(column), type: column.type === 'input' ? 'Input column' : 'Output column', details: details.join('\n') };
  }

  if (step.target === 'rule') {
    const rule = change.table.rules.find((r) => r.id === step.id);
    const name = rule.number !== null
      ? 'Rule ' + rule.number + (rule.kinds.has('layout') ? ' (from ' + rule.oldNumber + ')' : '')
      : 'Rule (was ' + rule.oldNumber + ')';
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

    return { name, type: 'Rule', details: details.join('\n') };
  }

  const details = [];

  if (step.kind === 'changed') {
    if (change.name.changed) {
      details.push('name: ' + arrow(change.name));
    }

    if (change.table && change.table.hitPolicy.changed) {
      details.push('hit policy: ' + arrow(change.table.hitPolicy));
    }

    if (change.table && change.table.aggregation.changed) {
      details.push('aggregation: ' + arrow(change.table.aggregation));
    }

    details.push(...change.requirements.added.map((id) => 'requirement added: ' + id));
    details.push(...change.requirements.removed.map((id) => 'requirement removed: ' + id));

    if (change.literal && change.literal.changed) {
      details.push('expression: ' + arrow(change.literal));
    }

    if (change.logicNote) {
      details.push(change.logicNote);
    }
  }

  return { name: decisionName(change), type: TYPE_LABEL[change.elementType] || change.elementType, details: details.join('\n') };
}

function arrow(pair) {
  return (pair.old ?? '∅') + ' → ' + (pair.new ?? '∅');
}

function columnName(column) {
  return column.label.new ?? column.label.old ?? column.expression.new ?? column.expression.old ?? column.id;
}
