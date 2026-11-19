import DrdNavigatedViewer from 'dmn-js-drd/lib/NavigatedViewer';

import { KINDS } from '../changes.js';
import { addBadge, clearDecorations } from '../decorations.js';
import { dmnToMarkdown } from '../export.js';
import { KIND_LABEL } from '../format.js';
import { sendToHost } from '../host.js';
import { RESIZED_FIRST, canvasOf, createPane, elementOf, showMessage, viewOf } from '../panes.js';
import { setBarButtonState, setTip } from '../tooltips.js';
import { fitWithMargin } from '../zoom.js';
import { compareDmn, dmnSteps, indexIds } from './compare.js';
import { parseDmn } from './load.js';
import { renderDmnList, summaryOf } from './dmn-list.js';
import { decisionName, renderHeader, renderNote, renderTable } from './table-view.js';

/*
 * DMN mode: the DRD of the working copy as navigation on the left, the merged table of the decision shown on
 * the right, the change list grouped by decision. F7 steps through the steps of compare.js: per decision the
 * decision itself, its columns, its rules.
 */

const ONLY_CHANGED_KEY = 'bpmnCompare.dmnOnlyChanged';

const NO_DRD = 'This file has no DRD (no diagram information) – the change list steps through its decisions.';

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

  /**
   * The DRD shows the fit of its pane, and follows the pane's size with a new fit until the user pans or
   * zooms; `fitting` while this view moves it itself.
   */
  let fitted = false;
  let fitting = false;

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

  /** The file is in conflict: `unavailable` is the host's message saying so. */
  let inConflict = false;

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
    pane.fit = fit;
    panes.drd = pane;
    zoom.attach(pane);

    const eventBus = pane.viewer.get('eventBus');
    eventBus.on('canvas.viewbox.changing', repaint);
    eventBus.on('canvas.viewbox.changing', () => {
      if (!fitting) {
        fitted = false;
      }
    });

    // the window, the change list or the pane's own resize corner changed its size: still a fit if it was
    // one - before diagram-js scrolls the selection back into view, which would count as the user's move
    eventBus.on('canvas.resized', RESIZED_FIRST - 1, () => {
      if (fitted) {
        fit();
      }
    });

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

  /** Fits the DRD into its pane, with room for the strokes and badges at the edges. */
  function fit() {
    if (!pane || !pane.loaded || !pane.shown) {
      return;
    }

    fitting = true;

    try {
      fitWithMargin(canvasOf(pane));
    } finally {
      fitting = false;
    }

    fitted = true;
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

    // drawing anew moves the view; whether it was a fit counts from before
    const wasFitted = fitted;

    labels = {
      left: payload.left && payload.left.label || 'current',
      right: payload.right && payload.right.label || 'revision'
    };

    const [ newSide, oldSide ] = await Promise.all([ readSide(payload.left || {}), readSide(payload.right || {}) ]);
    const comparable = (newSide.defs || newSide.missing) && (oldSide.defs || oldSide.missing) && (newSide.defs || oldSide.defs);

    // a file in conflict has no DMN to read: the host says so instead of sending it
    const conflict = [ newSide, oldSide ].find((side) => side.conflict);

    newReadable = !!newSide.defs;
    inConflict = !!conflict;
    unavailable = conflict ? conflict.message : comparable ? '' : notAvailable(newSide, oldSide);
    changes = comparable && !conflict ? compareDmn(oldSide.defs, newSide.defs) : [];
    byId = new Map(changes.map((change) => [ change.id, change ]));
    steps = dmnSteps(changes).map((step) => ({ ...step, kinds: kindsOf(step) }));
    index = new Map([ ...(oldSide.defs ? indexIds(oldSide.defs) : []), ...(newSide.defs ? indexIds(newSide.defs) : []) ]);

    await drawDrd(newSide, oldSide);

    if (pane.loaded) {
      const canvas = canvasOf(pane);
      fitted = false;
      canvas.resized();

      // the user's own view stays while the file is edited; a fit is fitted to what is drawn now
      if (previousView && !wasFitted) {
        canvas.viewbox(previousView);
      } else {
        fit();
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
        conflict: !!spec.conflict,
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

    // with nothing drawn, the pane shows the message of the side the label names
    const messageSide = newSide.missing ? oldSide : newSide;

    pane.drawsNew = drawn === newSide;
    pane.labelEl.textContent = (drawn || messageSide).label || '';
    setTip(pane.labelEl, pane.labelEl.textContent);

    // the side that is not drawn but could not be read says so above the DRD
    notice.textContent = drawn && other.isError ? (other.label ? other.label + ': ' : '') + other.message : '';
    setTip(notice, notice.textContent);

    if (!drawn) {
      pane.viewer.clear();
      pane.loaded = false;
      showMessage(pane, messageSide.message, newSide.isError || oldSide.isError);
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

  /**
   * The counts of the chips: steps by kind, whatever the filter shows. A step counts under each of its kinds -
   * a rule that is changed and moved under both - as each chip alone shows it.
   */
  function renderSummary() {
    const counts = { added: 0, removed: 0, changed: 0, layout: 0 };

    for (const step of steps) {
      for (const kind of step.kinds) {
        counts[kind]++;
      }
    }

    for (const kind of KINDS) {
      document.querySelector('.chip.' + kind + ' b').textContent = counts[kind];
    }

    const note = document.getElementById('summary-note');

    note.textContent = inConflict ? unavailable
      : unavailable ? 'Comparison not available'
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

  /** The change list: a row per decision with what changed in it, a row per step under it. */
  function renderList() {
    renderDmnList(list, {
      shown: visibleSteps(),
      empty: unavailable || (steps.length ? 'All changes are hidden by the filter.' : 'No changes.'),
      byId,
      visibleKinds: filter.kinds,
      onSelect: select
    });
    changeList.markSelected(selectedId);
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
