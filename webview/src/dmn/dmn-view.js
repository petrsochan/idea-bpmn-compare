import DrdNavigatedViewer from 'dmn-js-drd/lib/NavigatedViewer';

import { KINDS } from '../changes.js';
import { addBadge, clearDecorations } from '../decorations.js';
import { dmnToMarkdown } from '../export.js';
import { KIND_LABEL } from '../format.js';
import { sendToHost } from '../host.js';
import { canvasOf, createPane, elementOf, showMessage, viewOf } from '../panes.js';
import { setBarButtonState, setTip } from '../tooltips.js';
import { compareDmn, dmnSteps, indexIds } from './compare.js';
import { parseDmn } from './load.js';
import { decisionName, renderHeader, renderNote, renderTable } from './table-view.js';

/*
 * DMN mode: the DRD of the working copy as navigation on the left, the merged table of the decision shown on
 * the right, the change list grouped by decision. F7 steps through the steps of compare.js: per decision the
 * decision itself, its columns, its rules.
 */

const ONLY_CHANGED_KEY = 'bpmnCompare.dmnOnlyChanged';

const NO_DRD = 'This file has no DRD (no diagram information) – the change list steps through its decisions.';

const TYPE_LABEL = {
  decision: 'Decision',
  inputData: 'Input data',
  businessKnowledgeModel: 'Knowledge model',
  knowledgeSource: 'Knowledge source'
};

/**
 * The DRD viewer of dmn-js, standalone: it is a diagram-js Diagram that draws given definitions with
 * `open(definitions)`. Its drill-down buttons would open the table editor of dmn-js, which this page does not
 * have (the merged table replaces it), so they are switched off. A plain function returning the viewer, so
 * createPane can construct it with `new` like the bpmn-js viewer.
 */
function DrdViewer(options) {
  return new DrdNavigatedViewer({ ...options, drillDown: { enabled: false } });
}

/**
 * @param {object} options
 * @param {Object<string, object>} options.panes the page's panes by side; the DRD pane `drd` is added on first use
 * @param {ReturnType<import('../zoom.js').createZoom>} options.zoom
 * @param {ReturnType<import('../filter.js').createFilter>} options.filter
 * @param {ReturnType<import('../change-list.js').createChangeList>} options.changeList
 * @param {() => void} options.onRendered after every render
 * @param {() => void} options.repaint
 */
export function createDmnView({ panes, zoom, filter, changeList, onRendered, repaint }) {
  const list = document.getElementById('change-list');
  const title = document.querySelector('#dmn-table .dmn-title');
  const content = document.querySelector('#dmn-table .dmn-content');
  const onlyChangedBox = document.getElementById('dmn-only-changed');

  let pane = null;

  /** DecisionChange[] in step order, and by id. */
  let changes = [];
  let byId = new Map();

  /** The steps, each with the kinds it shows as (a rule may be changed and moved). */
  let steps = [];

  /** Where every id of both files lives, the working copy's winning. */
  let index = new Map();

  let labels = { left: '', right: '' };

  /** Whether the two sides could be compared; when not, why. */
  let unavailable = '';

  /** The working copy could be read: only then is there an XML document to open at an id. */
  let newReadable = false;

  /** The decision whose table is shown, and the step (or rule / column / decision) selected in it. */
  let shownDecisionId = null;
  let selectedId = null;

  let onlyChanged = loadOnlyChanged();
  onlyChangedBox.checked = onlyChanged;

  function ensurePane() {
    if (pane) {
      return;
    }

    pane = createPane('drd', DrdViewer);
    pane.shown = document.body.dataset.mode === 'dmn';
    panes.drd = pane;
    zoom.attach(pane);

    const eventBus = pane.viewer.get('eventBus');
    eventBus.on('canvas.viewbox.changing', repaint);

    // a click on the empty canvas is a click on the root element - that selects nothing
    eventBus.on('element.click', (event) => {
      const id = drgIdOf(event.element);

      if (id) {
        select(id);
      }
    });

    // a past revision has no document to open: only the working copy's DRD answers a double-click
    eventBus.on('element.dblclick', (event) => {
      const id = drgIdOf(event.element);

      if (id && newReadable && pane.drawsNew) {
        sendToHost({ command: 'openXml', id });
      }
    });
  }

  function drgIdOf(element) {
    const id = element && element.parent && element.businessObject && element.businessObject.id;

    return id && index.has(id) && index.get(id).decisionId === id ? id : null;
  }

  /** Renders `{ left, right, preserveView? }`, each side like a side of setDiagrams. */
  async function setDmn(payload) {
    ensurePane();
    pane.shown = true;

    const previousView = payload.preserveView && pane.loaded ? viewOf(pane) : null;

    labels = {
      left: payload.left && payload.left.label || 'current',
      right: payload.right && payload.right.label || 'revision'
    };

    const [ newSide, oldSide ] = await Promise.all([ readSide(payload.left || {}), readSide(payload.right || {}) ]);
    const comparable = (newSide.defs || newSide.missing) && (oldSide.defs || oldSide.missing) && (newSide.defs || oldSide.defs);

    newReadable = !!newSide.defs;
    unavailable = comparable ? '' : notAvailable(newSide, oldSide);
    changes = comparable ? compareDmn(oldSide.defs, newSide.defs) : [];
    byId = new Map(changes.map((change) => [ change.id, change ]));
    steps = dmnSteps(changes).map((step) => ({ ...step, kinds: kindsOf(step) }));
    index = new Map([ ...(oldSide.defs ? indexIds(oldSide.defs) : []), ...(newSide.defs ? indexIds(newSide.defs) : []) ]);

    await drawDrd(newSide, oldSide);

    if (pane.loaded) {
      const canvas = canvasOf(pane);
      canvas.resized();

      if (previousView) {
        canvas.viewbox(previousView);
      } else {
        canvas.zoom('fit-viewport', 'auto');
      }
    }

    // a new file starts at its first change; an edit of the same one keeps the place
    if (!payload.preserveView || !byId.has(shownDecisionId)) {
      shownDecisionId = (steps[0] && steps[0].decisionId) || (changes[0] && changes[0].id) || null;
      selectedId = null;
    } else if (!index.has(selectedId) && !byId.has(selectedId)) {
      selectedId = null;
    }

    renderSummary();
    redraw();
    selectInDrd(shownDecisionId, false);
    onRendered();
  }

  async function readSide(spec) {
    if (!spec.xml) {
      return {
        defs: null,
        missing: !!spec.missing,
        label: spec.label,
        message: spec.error || spec.message || 'Nothing to show',
        isError: !!spec.error
      };
    }

    try {
      const { definitions } = await parseDmn(spec.xml);

      return { defs: definitions, label: spec.label };
    } catch (err) {
      return { defs: null, label: spec.label, message: err && err.message || String(err), isError: true };
    }
  }

  function notAvailable(newSide, oldSide) {
    const unreadable = [ [ newSide, labels.left ], [ oldSide, labels.right ] ].filter(([ side ]) => !side.defs && !side.missing);

    return 'The comparison is not available'
      + (unreadable.length ? ': ' + unreadable.map(([ , label ]) => label).join(' and ') + ' cannot be read.' : '.');
  }

  /** The working copy's DRD, or the revision's when the working copy is missing or unreadable. */
  async function drawDrd(newSide, oldSide) {
    const drawn = newSide.defs ? newSide : oldSide.defs ? oldSide : null;
    const other = drawn === newSide ? oldSide : newSide;
    const notice = pane.root.querySelector('.notice');

    pane.drawsNew = drawn === newSide;
    pane.labelEl.textContent = drawn ? drawn.label || '' : '';
    setTip(pane.labelEl, pane.labelEl.textContent);

    // the side that is not drawn but could not be read says so above the DRD
    notice.textContent = drawn && other.isError ? (other.label ? other.label + ': ' : '') + other.message : '';
    setTip(notice, notice.textContent);

    if (!drawn) {
      pane.viewer.clear();
      pane.loaded = false;
      showMessage(pane, newSide.missing ? oldSide.message : newSide.message, newSide.isError || oldSide.isError);
      return;
    }

    try {
      await pane.viewer.open(drawn.defs);
      pane.loaded = true;
      showMessage(pane, '');
    } catch (err) {
      pane.viewer.clear();
      pane.loaded = false;

      const message = err && err.message || String(err);
      showMessage(pane, /dmndi|no diagram/i.test(message) ? NO_DRD : 'Cannot render the DRD:\n' + message, false);
    }
  }

  /** The kinds a step shows as: a rule's own kinds, otherwise its one kind. */
  function kindsOf(step) {
    if (step.target === 'rule') {
      const rule = byId.get(step.decisionId).table.rules.find((r) => r.id === step.id);

      return rule.kinds;
    }

    return new Set([ step.kind ]);
  }

  function isVisible(kinds) {
    return [ ...kinds ].some((kind) => filter.kinds.has(kind));
  }

  function visibleSteps() {
    return steps.filter((step) => isVisible(step.kinds));
  }

  /** The counts of the chips: steps by kind, whatever the filter shows. */
  function renderSummary() {
    const counts = { added: 0, removed: 0, changed: 0, layout: 0 };

    for (const step of steps) {
      counts[step.kind]++;
    }

    for (const kind of KINDS) {
      document.querySelector('.chip.' + kind + ' b').textContent = counts[kind];
    }

    document.getElementById('summary-note').textContent = unavailable ? 'Comparison not available'
      : steps.length ? '' : 'No differences';
  }

  /** Everything that depends on the filter: DRD markers, change list, table, the step buttons. */
  function redraw() {
    decorate();
    renderList();
    renderShown();
    updateButtons();
  }

  function decorate() {
    if (!pane || !pane.loaded) {
      return;
    }

    clearDecorations({ drd: pane });

    const visible = visibleSteps();
    const canvas = canvasOf(pane);

    for (const change of changes) {
      const own = visible.filter((step) => step.decisionId === change.id);

      if (change.kind === 'unchanged' || !own.length) {
        continue;
      }

      const element = elementOf(pane, change.id);

      if (element) {
        canvas.addMarker(element, 'diff-' + change.kind);
        addBadge(pane, change.id, change.kind, KIND_LABEL[change.kind] + ': ' + decisionName(change)
          + '\n\n' + summaryOf(change, own));
      }
    }
  }

  /** E.g. `1 added, 1 removed, 1 changed, 1 moved, 1 column added`: rules by kind, then columns. */
  function summaryOf(change, own) {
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

    return parts.length ? parts.join(', ') : change.kind;
  }

  /** The change list: a row per decision with what changed in it, a row per step under it. */
  function renderList() {
    list.textContent = '';

    const shown = visibleSteps();

    if (!shown.length) {
      const li = document.createElement('li');
      li.className = 'empty';
      li.textContent = unavailable || (steps.length ? 'All changes are hidden by the filter.' : 'No changes.');
      list.appendChild(li);
      return;
    }

    let group = null;

    for (const step of shown) {
      const change = byId.get(step.decisionId);

      if (group !== change) {
        group = change;
        list.appendChild(groupRow(change, shown.filter((s) => s.decisionId === change.id)));
      }

      list.appendChild(stepRow(step, change));
    }

    changeList.markSelected(selectedId);
  }

  function groupRow(change, own) {
    const li = document.createElement('li');
    li.className = 'group';
    li.dataset.decisionId = change.id;

    const name = document.createElement('span');
    name.className = 'group-name';
    name.textContent = decisionName(change) + ' – ' + summaryOf(change, own);
    setTip(name, change.id);

    li.append(name);
    li.addEventListener('click', () => select(change.id));

    return li;
  }

  function stepRow(step, change) {
    const li = document.createElement('li');
    li.className = 'step';

    const kind = document.createElement('span');
    kind.className = 'kind ' + KINDS.find((k) => step.kinds.has(k) && filter.kinds.has(k));
    kind.textContent = KINDS.filter((k) => step.kinds.has(k)).map((k) => KIND_LABEL[k]).join(' + ');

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
    li.addEventListener('click', () => select(step.id));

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

  /** The header line and the table (or note) of the decision shown. */
  function renderShown() {
    if (unavailable) {
      renderHeader(title, null);
      renderNote(content, unavailable);
      return;
    }

    const change = byId.get(shownDecisionId);

    renderHeader(title, change || null);

    if (change) {
      renderTable(content, change, { onlyChanged, selectedId, isVisible });
    } else {
      renderNote(content, changes.length ? 'Select a decision in the DRD or in the change list.' : 'No decisions.');
    }
  }

  /**
   * Selects a decision, column or rule - or anything inside one, like an input entry the editor's caret is
   * in: shows its decision, highlights it and scrolls it into view.
   */
  function select(id) {
    const where = index.get(id);

    if (!where) {
      return;
    }

    const target = where.ruleId || where.columnId || where.decisionId;

    selectedId = target;

    if (byId.has(where.decisionId) && where.decisionId !== shownDecisionId) {
      shownDecisionId = where.decisionId;
      renderShown();
      content.scrollTop = 0;
    } else {
      markInTable(target);
    }

    changeList.markSelected(target);
    selectInDrd(where.decisionId, true);
    revealInTable(target);
    repaint();
  }

  function markInTable(target) {
    for (const node of content.querySelectorAll('.selected')) {
      node.classList.remove('selected');
    }

    const node = tableNodeOf(target);

    if (node) {
      node.classList.add('selected');
    }
  }

  function tableNodeOf(id) {
    if (!id) {
      return null;
    }

    return content.querySelector('[data-rule-id="' + CSS.escape(id) + '"], th[data-column-id="' + CSS.escape(id) + '"]');
  }

  function revealInTable(id) {
    const node = tableNodeOf(id);

    if (node) {
      node.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  /** Selects the decision in the DRD and, when `reveal`, brings it into view if it is outside. */
  function selectInDrd(decisionId, reveal) {
    if (!pane || !pane.loaded) {
      return;
    }

    const element = decisionId && elementOf(pane, decisionId);

    pane.viewer.get('selection').select(element || null);

    if (!element || !reveal) {
      return;
    }

    const canvas = canvasOf(pane);
    const box = canvas.viewbox();
    const inside = element.x >= box.x && element.y >= box.y
      && element.x + element.width <= box.x + box.width && element.y + element.height <= box.y + box.height;

    if (!inside) {
      canvas.viewbox({
        x: element.x + element.width / 2 - box.width / 2,
        y: element.y + element.height / 2 - box.height / 2,
        width: box.width,
        height: box.height
      });
    }
  }

  /** Steps to the next (+1) or previous (-1) visible step, wrapping around. */
  function goToChange(step) {
    const visible = visibleSteps();

    if (!visible.length) {
      return;
    }

    const current = visible.findIndex((s) => s.id === selectedId);
    const next = current < 0
      ? (step > 0 ? 0 : visible.length - 1)
      : (current + step + visible.length) % visible.length;

    select(visible[next].id);
  }

  function updateButtons() {
    const inactive = !visibleSteps().length;

    setBarButtonState('change-prev', inactive, 'Previous change (Shift+F7)', 'No change to step to');
    setBarButtonState('change-next', inactive, 'Next change (F7)', 'No change to step to');
  }

  /** The DMN changes as Markdown, the rules and columns the filter hides left out. */
  function markdown() {
    const shown = changes.map((change) => (change.table ? {
      ...change,
      table: {
        ...change.table,
        columns: change.table.columns.filter((c) => c.kind === 'unchanged' || filter.kinds.has(c.kind)),
        rules: change.table.rules.filter((r) => !r.kinds.size || isVisible(r.kinds))
      }
    } : change));

    return dmnToMarkdown(shown, labels);
  }

  function inDmn() {
    return document.body.dataset.mode === 'dmn';
  }

  // the BPMN navigation has nothing to step through in this mode, so these buttons are this view's then
  document.getElementById('change-prev').addEventListener('click', () => inDmn() && goToChange(-1));
  document.getElementById('change-next').addEventListener('click', () => inDmn() && goToChange(1));

  onlyChangedBox.addEventListener('change', () => {
    onlyChanged = onlyChangedBox.checked;
    saveOnlyChanged(onlyChanged);
    renderShown();
    revealInTable(selectedId);
  });

  content.addEventListener('click', (event) => {
    const node = event.target.closest('tr[data-rule-id], th[data-column-id]');

    if (node) {
      select(node.dataset.ruleId || node.dataset.columnId);
    }
  });

  // a removed rule is only in the revision, which has no document to open
  content.addEventListener('dblclick', (event) => {
    const row = event.target.closest('tr[data-rule-id]');

    if (row && newReadable && !row.classList.contains('removed')) {
      sendToHost({ command: 'openXml', id: row.dataset.ruleId });
    }
  });

  title.addEventListener('dblclick', (event) => {
    const name = event.target.closest('[data-decision-id]');
    const change = name && byId.get(name.dataset.decisionId);

    if (change && newReadable && change.kind !== 'removed') {
      sendToHost({ command: 'openXml', id: change.id });
    }
  });

  return {
    setDmn,
    goToChange,
    selectElement: select,
    focusElement: select,
    redraw,
    markdown,
    get steps() {
      return steps;
    },
    get changes() {
      return changes;
    },
    get labels() {
      return labels;
    }
  };
}

function arrow(pair) {
  return (pair.old ?? '∅') + ' → ' + (pair.new ?? '∅');
}

function columnName(column) {
  return column.label.new ?? column.label.old ?? column.expression.new ?? column.expression.old ?? column.id;
}

function loadOnlyChanged() {
  try {
    return localStorage.getItem(ONLY_CHANGED_KEY) === 'true';
  } catch (err) {

    // storage unavailable - all rules are shown
    return false;
  }
}

function saveOnlyChanged(value) {
  try {
    localStorage.setItem(ONLY_CHANGED_KEY, String(value));
  } catch (err) {

    // not remembered, the toggle still works for this page
  }
}
