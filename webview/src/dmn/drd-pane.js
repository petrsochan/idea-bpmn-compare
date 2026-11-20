import DrdNavigatedViewer from 'dmn-js-drd/lib/NavigatedViewer';

import { RESIZED_FIRST, canvasOf, createPane, elementOf, showMessage, viewOf } from '../panes.js';
import { setTip } from '../tooltips.js';
import { fitWithMargin } from '../zoom.js';

/*
 * The DRD pane of DMN mode: the decision requirements diagram of one side, drawn by the DRD viewer of dmn-js,
 * fitted into its pane while the user has not moved it, with the decision shown in the table selected.
 */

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
 * @param {Object<string, object>} options.panes the page's panes by side; the pane `drd` is added on first use
 * @param {ReturnType<import('../zoom.js').createZoom>} options.zoom
 * @param {() => void} options.repaint
 * @param {(id: string) => boolean} options.isDecision whether an id is a DRG element the view knows
 * @param {(id: string) => void} options.onClick a DRG element was clicked
 * @param {(id: string) => void} options.onDblClick a DRG element of the working copy was double-clicked
 * @param {(id: string, side: string, event: MouseEvent) => void} [options.onContextMenu] a DRG element was
 *   right-clicked; `side` is the side drawn - `left` the working copy, `right` the revision
 */
export function createDrdPane({ panes, zoom, repaint, isDecision, onClick, onDblClick, onContextMenu = () => {} }) {
  let pane = null;

  /**
   * The DRD shows the fit of its pane, and follows the pane's size with a new fit until the user pans or
   * zooms; `fitting` while this view moves it itself.
   */
  let fitted = false;
  let fitting = false;

  /** Creates the pane on first use - the BPMN view never needs it. */
  function ensure() {
    if (pane) {
      return pane;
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
        onClick(id);
      }
    });

    eventBus.on('element.contextmenu', (event) => {
      const id = drgIdOf(event.element);

      if (event.originalEvent) {
        event.originalEvent.preventDefault();
      }

      if (id && event.originalEvent) {
        onContextMenu(id, pane.drawsNew ? 'left' : 'right', event.originalEvent);
      }
    });

    eventBus.on('element.dblclick', (event) => {
      const id = drgIdOf(event.element);

      if (id && pane.drawsNew) {
        onDblClick(id);
      }
    });

    return pane;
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

    return id && isDecision(id) ? id : null;
  }

  /**
   * Draws the working copy's DRD, or the revision's when the working copy is missing or unreadable; each side
   * as the view read it: `{ defs, missing, label, message, isError }`.
   */
  async function draw(newSide, oldSide, { preserveView = false } = {}) {
    ensure();
    pane.shown = true;

    const previousView = preserveView && pane.loaded ? viewOf(pane) : null;

    // drawing anew moves the view; whether it was a fit counts from before
    const wasFitted = fitted;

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
      showMessage(pane, messageSide.message, !!(newSide.isError || oldSide.isError));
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
  }

  /** Selects the decision in the DRD and, when `reveal`, brings it into view if it is outside. */
  function select(decisionId, reveal) {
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

  return {
    ensure,
    draw,
    fit,
    select,

    /** The pane, once created and drawn; null otherwise. */
    get loaded() {
      return pane && pane.loaded ? pane : null;
    }
  };
}
