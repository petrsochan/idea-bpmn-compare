import { KINDS } from '../changes.js';
import { addBadge, clearDecorations } from '../decorations.js';
import { dmnToMarkdown, oneLine } from '../export.js';
import { KIND_LABEL } from '../format.js';
import { sendToHost } from '../host.js';
import {
  NOT_TAKEN_TIP, STATE_LABEL, isNotTaken, isOpen, notTakenCount, notTakenNote, oneSidedStateLabel
} from '../merge-changes.js';
import { canvasOf, elementOf } from '../panes.js';
import { showTakeAll } from '../take-all.js';
import { setBarButtonState, setTip } from '../tooltips.js';
import { compareDmn, dmnSteps, indexIds, stepKinds } from './compare.js';
import { createDrdPane } from './drd-pane.js';
import { parseDmn } from './load.js';
import { bothCounts, mergeEntries, resultStates } from './merge.js';
import { renderDmnList, summaryOf } from './dmn-list.js';
import { decisionName, renderHeader, renderNote, renderTable } from './table-view.js';

/*
 * DMN mode: the DRD of the working copy as navigation on the left, the merged table of the decision shown on
 * the right, the change list grouped by decision. F7 steps through the steps of compare.js: per decision the
 * decision itself, its columns, its rules.
 *
 * A merge (the merge window, or a file in conflict in the editor tab) shows the changes of ours, theirs or the
 * result against the base, picked by a switch above the table; what both sides changed is marked as a conflict
 * or as changed by both, with where the result stands.
 */

const MERGE_VIEWS = [ 'ours', 'result', 'theirs' ];

const INVALID_RESULT = 'The result is not valid DMN right now – showing the last valid state.';

const ONLY_CHANGED_KEY = 'bpmnCompare.dmnOnlyChanged';

/**
 * @param {object} options
 * @param {Object<string, object>} options.panes the page's panes by side; the DRD pane `drd` is added on first use
 * @param {ReturnType<import('../zoom.js').createZoom>} options.zoom
 * @param {ReturnType<import('../filter.js').createFilter>} options.filter
 * @param {ReturnType<import('../change-list.js').createChangeList>} options.changeList
 * @param {() => void} options.onRendered after every render
 * @param {() => void} options.repaint
 * @param {(id: string) => void} [options.onPicked] the user picked a step, decision, rule or column - not the host
 * @param {(side: string, id: string, name: string, x: number, y: number) => void} [options.onElementMenu] a decision,
 *   rule or column of a side's file was right-clicked at x, y: the menu with its history
 */
export function createDmnView({
  panes, zoom, filter, changeList, onRendered, repaint, onPicked = () => {}, onElementMenu = () => {}
}) {
  const list = document.getElementById('change-list');
  const title = document.querySelector('#dmn-table .dmn-title');
  const content = document.querySelector('#dmn-table .dmn-content');
  const onlyChangedBox = document.getElementById('dmn-only-changed');
  const viewButtons = document.querySelectorAll('[data-dmn-view]');

  const drd = createDrdPane({
    panes,
    zoom,
    repaint,
    isDecision: (id) => index.has(id) && index.get(id).decisionId === id,
    onClick: (id) => pick(id),
    onContextMenu: (id, side, event) => elementMenu(side, id, event),

    // a past revision has no document to open: only the working copy's DRD answers a double-click
    onDblClick: (id) => {
      if (newReadable) {
        sendToHost({ command: 'openXml', id });
      }
    }
  });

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

  /**
   * The merge shown, or null outside of one: the sides as read, their labels, the entries of merge.js and the
   * states of the result. `view` is the side whose changes against the base are shown.
   */
  let merge = null;

  /** What the user picked in the switch; a merge without a result cannot show the result. */
  let preferredView = 'ours';

  /** Renders `{ left, right, preserveView? }`, each side like a side of setDiagrams. */
  async function setDmn(payload) {
    drd.ensure();
    setMerge(null);

    labels = {
      left: payload.left && payload.left.label || 'current',
      right: payload.right && payload.right.label || 'revision'
    };

    const [ newSide, oldSide ] = await Promise.all([ readSide(payload.left || {}), readSide(payload.right || {}) ]);

    await show(newSide, oldSide, !!payload.preserveView);

    // a diff window opened from the element history shows the element it was opened for
    if (payload.focus) {
      select(payload.focus);
    }
  }

  /** Compares old → new and renders it. */
  async function show(newSide, oldSide, preserveView) {
    const comparable = (newSide.defs || newSide.missing) && (oldSide.defs || oldSide.missing) && (newSide.defs || oldSide.defs);

    newReadable = !!newSide.defs;
    unavailable = comparable ? '' : notAvailable(newSide, oldSide);
    changes = comparable ? compareDmn(oldSide.defs, newSide.defs) : [];
    byId = new Map(changes.map((change) => [ change.id, change ]));
    steps = dmnSteps(changes).map((step) => ({ ...step, kinds: kindsOf(step) }));
    index = new Map([ ...(oldSide.defs ? indexIds(oldSide.defs) : []), ...(newSide.defs ? indexIds(newSide.defs) : []) ]);

    await drd.draw(newSide, oldSide, { preserveView });

    // a new file starts at its first change; an edit of the same one keeps the place
    if (!preserveView || !byId.has(shownDecisionId)) {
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

  // ---------------------------------------------------------------------------------------------------------------
  // merge
  // ---------------------------------------------------------------------------------------------------------------

  /** Leaves (null) or enters merge mode: the switch, the conflict chip. */
  function setMerge(value) {
    merge = value;
    document.body.dataset.dmnMerge = String(!!merge);
  }

  /**
   * Renders a merge: `{ ours, base, theirs, result }`, each like a side of setDmn. Without a result (a file in
   * conflict outside the merge window) the switch offers ours and theirs only.
   */
  async function setDmnMerge(payload) {
    drd.ensure();

    const [ ours, base, theirs, result ] = await Promise.all(
      [ 'ours', 'base', 'theirs', 'result' ].map((side) => readSide(payload[side] || {})));
    const withResult = !!(payload.result && (payload.result.xml || payload.result.error || payload.result.message));

    setMerge({
      sides: { ours, base, theirs, result: withResult ? result : null },
      labels: {
        ours: ours.label || 'Ours',
        base: base.label || 'Base',
        theirs: theirs.label || 'Theirs',
        result: result.label || 'Result'
      },
      withResult,
      resultNotice: withResult && !result.defs ? INVALID_RESULT : '',
      entries: base.defs ? mergeEntries(base.defs, ours.defs, theirs.defs) : new Map(),
      states: new Map(),
      view: 'ours'
    });
    document.body.dataset.mergeResult = String(withResult);
    updateStates();

    merge.view = withResult || preferredView !== 'result' ? preferredView : 'ours';
    await showMergeView(false);
  }

  /** Replaces the result, keeping the last valid one while the result does not parse. */
  async function setDmnMergeResult(spec) {
    if (!merge || !merge.withResult) {
      return;
    }

    const result = await readSide(spec || {});

    if (result.defs) {
      merge.sides.result = result;
      merge.resultNotice = '';
    } else {
      merge.resultNotice = INVALID_RESULT;
    }

    updateStates();

    if (merge.view === 'result') {
      await showMergeView(true);
    } else {
      renderSummary();
      redraw();
      onRendered();
    }
  }

  function updateStates() {
    const { sides, entries } = merge;
    const result = sides.result && sides.result.defs;

    merge.states = result && sides.base.defs
      ? resultStates(entries, sides.base.defs, sides.ours.defs, sides.theirs.defs, result)
      : new Map();
  }

  /** Shows the changes of the side picked in the switch against the base. */
  async function showMergeView(preserveView) {
    const { view, sides } = merge;

    labels = { left: merge.labels[view], right: merge.labels.base };

    for (const button of viewButtons) {
      const which = button.dataset.dmnView;

      button.setAttribute('aria-pressed', String(which === view));
      setTip(button, 'Changes of ' + merge.labels[which] + ' against ' + merge.labels.base);
    }

    await show(sides[view], sides.base, preserveView);
  }

  /** The merge entry of a step, when the step is one ours or theirs made. */
  function entryOf(id) {
    return merge ? merge.entries.get(id) || null : null;
  }

  /**
   * The class a rule, column or decision carries for the merge, as in the BPMN merge: an open conflict is loud,
   * once the result has taken a side it drops to the quieter look of a change both sides made.
   */
  function mergeClass(id) {
    const entry = entryOf(id);

    if (!entry || entry.side !== 'both') {
      return '';
    }

    return entry.conflict && isOpen(entry, merge.states) ? 'merge-conflict' : 'merge-both';
  }

  /**
   * The kind column of a step's row in a merge: a both-sided step shows that, and where the result stands; a
   * one-sided step its kinds and whether the result took it.
   */
  function mergeTag(step) {
    const entry = entryOf(step.id);

    if (!entry) {
      return null;
    }

    if (entry.side !== 'both') {
      const state = merge.withResult ? oneSidedStateLabel(entry, merge.states) : '';

      return state ? { state, notTaken: isNotTaken(entry, merge.states) } : null;
    }

    const text = (entry.conflict ? 'Conflict' : 'Both changed')
      + (merge.withResult ? ' · ' + STATE_LABEL[merge.states.get(entry.id) || 'open'] : '');

    return { className: entry.conflict ? 'conflict' : 'both', text };
  }

  for (const button of viewButtons) {
    button.addEventListener('click', () => {
      const which = button.dataset.dmnView;

      if (!merge || which === merge.view || (which === 'result' && !merge.withResult)) {
        return;
      }

      preferredView = which;
      merge.view = which;
      showMergeView(true).catch((err) => console.error('[bpmn-compare] DMN merge view failed', err));
    });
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

  /** The kinds a step shows as, see stepKinds. */
  function kindsOf(step) {
    return stepKinds(step, byId.get(step.decisionId));
  }

  function isVisible(kinds) {
    return [ ...kinds ].some((kind) => filter.kinds.has(kind));
  }

  /** In a merge, a step both sides made is shown by the conflict chip, any other one by its kinds. */
  function isStepVisible(step) {
    const entry = entryOf(step.id);

    return entry && entry.side === 'both' ? filter.kinds.has('conflict') : isVisible(step.kinds);
  }

  function visibleSteps() {
    return steps.filter(isStepVisible);
  }

  /**
   * The counts of the chips: steps by kind, whatever the filter shows. A step counts under each of its kinds -
   * a rule that is changed and moved under both - as each chip alone shows it.
   */
  function renderSummary() {
    const counts = { added: 0, removed: 0, changed: 0, layout: 0 };

    for (const step of steps) {
      const entry = entryOf(step.id);

      // counted by the conflict chip
      if (entry && entry.side === 'both') {
        continue;
      }

      for (const kind of step.kinds) {
        counts[kind]++;
      }
    }

    for (const kind of KINDS) {
      document.querySelector('.chip.' + kind + ' b').textContent = counts[kind];
    }

    const note = document.getElementById('summary-note');

    if (merge) {
      const { both, open } = bothCounts(merge.entries, merge.states);
      const whose = merge.view === 'result' ? 'the result' : merge.view;

      document.querySelector('.chip.conflict b').textContent = open + ' / ' + both + ' open';
      const notTaken = notTakenCount(merge.entries.values(), merge.states);

      note.textContent = [ merge.resultNotice || (!merge.sides.base.defs
        ? 'The base is not available – the changes cannot be classified.'
        : unavailable ? 'Comparison not available'
          : steps.length ? 'Changes of ' + whose + ' against the base' : 'No changes of ' + whose + ' against the base'),
      notTakenNote(notTaken) ].filter(Boolean).join(' · ');
      setTip(note, notTaken ? NOT_TAKEN_TIP : '');
      showTakeAll(notTaken);
      return;
    }

    note.textContent = unavailable ? 'Comparison not available' : steps.length ? '' : 'No differences';
    setTip(note, '');
  }

  /** Everything that depends on the filter: DRD markers, change list, table, the step buttons. */
  function redraw() {
    decorate();
    renderList();
    renderShown();
    updateButtons();
  }

  function decorate() {
    const pane = drd.loaded;

    if (!pane) {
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

        // the strongest merge marker of the decision and everything in it
        const marker = own.map((step) => mergeClass(step.id)).sort(byStrength)[0];

        if (marker) {
          canvas.addMarker(element, marker);
        }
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
      onSelect: pick,
      tagOf: merge ? mergeTag : () => null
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
      renderTable(content, change, { onlyChanged, selectedId, isVisible, classOf: mergeClass });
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

  function selectInDrd(decisionId, reveal) {
    drd.select(decisionId, reveal);
  }

  /** The user picked an id: select it, and tell whoever follows the selection. */
  function pick(id) {
    select(id);

    if (selectedId) {
      onPicked(selectedId);
    }
  }

  /**
   * The element menu of a decision, rule or column; not in a merge, which has no single file to read the history
   * of. A removed element only exists in the revision, the other side.
   */
  function elementMenu(side, id, event) {
    if (merge) {
      return;
    }

    const where = index.get(id);

    if (where) {
      onElementMenu(side, id, nameOf(id, where), event.clientX, event.clientY);
    }
  }

  /** How the element menu names an element: a decision by its name, a rule by its number, a column by its header. */
  function nameOf(id, where) {
    const change = byId.get(where.decisionId);

    if (where.decisionId === id) {
      return change ? decisionName(change) : id;
    }

    const table = change && change.table;
    const rule = table && table.rules.find((r) => r.id === id);
    const column = table && table.columns.find((c) => c.id === id);

    if (rule) {
      return 'Rule ' + (rule.number ?? rule.oldNumber);
    }

    if (column) {
      return column.label.new ?? column.label.old ?? column.expression.new ?? column.expression.old ?? id;
    }

    return id;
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

    pick(visible[next].id);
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

    const text = dmnToMarkdown(shown, labels);

    return merge ? text + mergeMarkdown() : text;
  }

  /** The elements both sides changed and the one-sided changes the result has not taken, for the Markdown of a merge. */
  function mergeMarkdown() {
    return bothMarkdown() + notTakenMarkdown();
  }

  /** The one-sided changes the result has not taken: what is left to do besides the conflicts. */
  function notTakenMarkdown() {
    const notTaken = [ ...merge.entries.values() ].filter((entry) => isNotTaken(entry, merge.states));

    if (!notTaken.length) {
      return '';
    }

    const lines = [ '', '', '### Not taken by the result (' + notTaken.length + ')', '' ];

    for (const entry of notTaken) {
      const where = entry.decisionId === entry.id ? '' : ' in `' + entry.decisionId + '`';

      lines.push('- `' + oneLine(entry.id) + '`' + where + ' – ' + entry.side);
    }

    return lines.join('\n');
  }

  function bothMarkdown() {
    const both = [ ...merge.entries.values() ].filter((entry) => entry.side === 'both' && filter.kinds.has('conflict'));

    if (!both.length) {
      return '';
    }

    const lines = [ '', '', '### Changed by both sides', '' ];

    for (const entry of both) {
      const state = merge.withResult ? ', ' + STATE_LABEL[merge.states.get(entry.id) || 'open'] : '';
      const where = entry.decisionId === entry.id ? '' : ' in `' + entry.decisionId + '`';

      lines.push('- `' + oneLine(entry.id) + '`' + where + ' – ' + (entry.conflict ? 'conflict' : 'same change') + state);
    }

    return lines.join('\n');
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
      pick(node.dataset.ruleId || node.dataset.columnId);
    }
  });

  content.addEventListener('contextmenu', (event) => {
    const node = event.target.closest('tr[data-rule-id], th[data-column-id]');

    event.preventDefault();

    if (node) {
      elementMenu(node.classList.contains('removed') ? 'right' : 'left', node.dataset.ruleId || node.dataset.columnId, event);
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
    setDmnMerge,
    setDmnMergeResult,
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

/** Open conflicts first, then the changes of both sides, no marker last. */
function byStrength(a, b) {
  const rank = (marker) => (marker === 'merge-conflict' ? 0 : marker ? 1 : 2);

  return rank(a) - rank(b);
}
