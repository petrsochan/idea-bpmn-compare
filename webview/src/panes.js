import { setTip } from './tooltips.js';

/*
 * The diagram panes, kept in an object by side in the order they appear on the page.
 *
 * Diff mode:  left = current working copy ("new" side), right = selected Git revision ("old" side).
 * Merge mode: ours, result, base, theirs - of result and base only one is shown at a time.
 *
 * A pane takes part in synchronization, navigation and zoom while it is shown and has a diagram.
 */

/**
 * @param {string} side e.g. `left`, matching the `pane-<side>` section of the page
 * @param {Function} Viewer the bpmn-js viewer class; passed in, so this module loads without bpmn-js
 */
export function createPane(side, Viewer) {
  const root = document.getElementById('pane-' + side);
  const canvasEl = root.querySelector('.canvas');
  const viewer = new Viewer({ container: canvasEl });

  rememberSize(viewer, canvasEl);
  rememberContentBounds(viewer);

  return {
    side,
    root,
    canvasEl,
    labelEl: root.querySelector('.label'),
    messageEl: root.querySelector('.message'),
    ghostEl: root.querySelector('.ghost-cursor'),
    viewer,
    loaded: false,
    shown: true
  };
}

/** Priority of the listener that forgets the remembered size; above the default of diagram-js (1000). */
export const RESIZED_FIRST = 3000;

/**
 * The canvas reads the size of its container whenever the view moves – and right after markers changed,
 * that read makes the browser lay out every diagram on the page before it can answer: for large diagrams
 * the better part of a second, once per pane and step. The size is kept instead until the container is
 * resized; a hidden pane (no size) is not remembered.
 */
function rememberSize(viewer, container) {
  const canvas = viewer.get('canvas');
  const measure = canvas.getSize.bind(canvas);
  let size = null;

  canvas.getSize = () => {
    if (size) {
      return { ...size };
    }

    const measured = measure();

    if (measured.width && measured.height) {
      size = measured;
    }

    return measured;
  };

  const forget = () => {
    size = null;
  };

  // before anyone else hears of the resize, so whoever fits or scrolls then measures the new size
  viewer.get('eventBus').on('canvas.resized', RESIZED_FIRST, forget);

  // it also reports the first size it sees, and sizes that did not change: only a different one counts.
  // A container resized by the page's own layout (not the window) is a resize of the canvas too: diagram-js
  // keeps a cached viewbox until it is told.
  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver((entries) => {
      const { width, height } = entries[entries.length - 1].contentRect;

      if (size && (Math.round(width) !== size.width || Math.round(height) !== size.height)) {
        canvas.resized();
      }
    }).observe(container);
  }
}

/**
 * After every pan or zoom the canvas measures everything drawn on the shown plane (`getBBox` of its
 * layer) – for thousands of elements a forced layout and a walk over all of them, each time the view moves.
 * A viewer's drawing changes only when a diagram is imported or cleared, so the bounds are kept per layer
 * until then. Markers do not count: they change colours and strokes, which the bounds leave out.
 */
function rememberContentBounds(viewer) {
  const canvas = viewer.get('canvas');
  const getActiveLayer = canvas.getActiveLayer.bind(canvas);
  let drawing = 0;

  canvas.getActiveLayer = () => {
    const layer = getActiveLayer();

    if (layer && !layer.boundsRemembered) {
      let bounds = null;
      let measuredFor = -1;

      layer.boundsRemembered = true;
      layer.getBBox = function() {
        if (!bounds || measuredFor !== drawing) {
          bounds = SVGGraphicsElement.prototype.getBBox.call(this);
          measuredFor = drawing;
        }

        return bounds;
      };
    }

    return layer;
  };

  const redrawn = () => {
    drawing++;
  };

  for (const event of [ 'diagram.clear', 'import.done', 'elements.changed' ]) {
    viewer.get('eventBus').on(event, redrawn);
  }
}

/** Panes that are shown and have a diagram, in page order. */
export function activePanes(panes) {
  return Object.values(panes).filter((pane) => pane.shown && pane.loaded);
}

/** The other active panes. */
export function othersOf(panes, pane) {
  return activePanes(panes).filter((p) => p !== pane);
}

export function canvasOf(pane) {
  return pane.viewer.get('canvas');
}

/** The element `id` of a loaded pane, or undefined. */
export function elementOf(pane, id) {
  return pane.loaded ? pane.viewer.get('elementRegistry').get(id) : undefined;
}

export function showMessage(pane, text, isError) {
  pane.messageEl.textContent = text || '';
  pane.messageEl.classList.toggle('error', !!isError);
}

/**
 * Shows one side of the diff.
 *
 * @param spec `{ label, xml }`, or without `xml` an `error` or `message` to show instead
 * @param {{ keepSame?: boolean }} [options] `keepSame`: XML the pane shows already is not imported again -
 *   while the working copy is edited, the revision beside it stays the same, and drawing a large diagram
 *   anew takes the better part of a second
 * @returns the definitions of the imported diagram, or null when there is none
 */
export async function importInto(pane, spec, { keepSame = false } = {}) {
  pane.labelEl.textContent = spec.label || '';
  setTip(pane.labelEl, spec.label || '');

  if (!spec.xml) {
    pane.viewer.clear();
    pane.loaded = false;
    pane.xml = null;
    showMessage(pane, spec.error || spec.message || 'Nothing to show', !!spec.error);
    return null;
  }

  if (keepSame && pane.loaded && pane.xml === spec.xml) {
    return pane.viewer.getDefinitions();
  }

  try {
    pane.xml = null;
    await pane.viewer.importXML(spec.xml);
    pane.loaded = true;
    pane.xml = spec.xml;
    showMessage(pane, '');
    return pane.viewer.getDefinitions();
  } catch (err) {
    pane.viewer.clear();
    pane.loaded = false;
    showMessage(pane, 'Cannot render diagram:\n' + (err && err.message || err), true);
    return null;
  }
}

/**
 * Like {@link importInto}, but XML that does not parse leaves the diagram that is shown in place - for
 * content that is being edited, which is invalid for a moment between keystrokes.
 *
 * bpmn-js parses before it touches the canvas, so a parse error leaves the shown diagram and its
 * definitions as they were; the XML is parsed only once.
 *
 * @returns `{ defs, warnings, kept }` - `kept` when the XML did not parse and the shown diagram stayed
 */
export async function importKeepingLast(pane, spec) {
  if (!spec.xml) {
    return { defs: await importInto(pane, spec), warnings: [], kept: false };
  }

  const shown = pane.loaded ? pane.viewer.getDefinitions() : null;

  try {
    // what importInto would keep is unknown once the viewer was handed other XML
    pane.xml = null;
    const { warnings } = await pane.viewer.importXML(spec.xml);
    pane.loaded = true;
    setLabel(pane, spec.label);
    showMessage(pane, '');
    return { defs: pane.viewer.getDefinitions(), warnings: warnings || [], kept: false };
  } catch (err) {
    if (shown && pane.viewer.getDefinitions() === shown) {
      return { defs: shown, warnings: [], kept: true };
    }

    pane.viewer.clear();
    pane.loaded = false;
    setLabel(pane, spec.label);
    showMessage(pane, 'Cannot render diagram:\n' + (err && err.message || err), true);
    return { defs: null, warnings: [], kept: false };
  }
}

function setLabel(pane, label) {
  pane.labelEl.textContent = label || '';
  setTip(pane.labelEl, label || '');
}

/** Business objects of every drawn element except the planes and labels, by id. */
export function collectFlowElements(pane) {
  const result = {};

  pane.viewer.get('elementRegistry').forEach((element) => {
    if (element.businessObject && element.type !== 'label' && element.parent) {
      result[element.id] = element.businessObject;
    }
  });

  return result;
}

/** Viewbox plus the plane it belongs to, to come back to after a re-render. */
export function viewOf(pane) {
  const canvas = canvasOf(pane);

  return { ...canvas.viewbox(), rootId: canvas.getRootElement().id };
}

/** Two panes show the same plane, so the same coordinates mean the same place. */
export function onSamePlane(a, b) {
  return canvasOf(a).getRootElement().id === canvasOf(b).getRootElement().id;
}

export function resizeAll(panes) {
  for (const pane of activePanes(panes)) {
    canvasOf(pane).resized();
  }
}
