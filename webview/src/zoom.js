import { activePanes, canvasOf } from './panes.js';
import { setBarButtonState } from './tooltips.js';

const ZOOM_STEP = 1.2;
const ZOOM_MIN = 0.2;
const ZOOM_MAX = 4;

/** Screen pixels left free around a fitted diagram, for outer strokes and the badges beside the shapes. */
const FIT_MARGIN = 24;

/**
 * Fits the diagram into the viewport like diagram-js's `fit-viewport`, centred, never above 100 % - but with
 * `margin` screen pixels free on every side. `fit-viewport` fits the drawn bounds exactly, so half of the outer
 * strokes and the badges (HTML overlays beside the shapes) would be cut off at the edges.
 *
 * A canvas without size (a hidden pane) or without anything drawn is left as it is.
 */
export function fitWithMargin(canvas, margin = FIT_MARGIN) {
  const outer = canvas.getSize();

  if (!outer.width || !outer.height) {
    return;
  }

  const { inner } = canvas.viewbox();
  const width = outer.width - 2 * margin;
  const height = outer.height - 2 * margin;

  if (!inner.width || !inner.height || width <= 0 || height <= 0) {
    canvas.zoom('fit-viewport', 'auto');
    return;
  }

  const scale = Math.min(1, width / inner.width, height / inner.height);

  canvas.viewbox({
    x: inner.x + inner.width / 2 - outer.width / scale / 2,
    y: inner.y + inner.height / 2 - outer.height / scale / 2,
    width: outer.width / scale,
    height: outer.height / scale
  });
}

const ZOOM_TITLES = {
  'zoom-out': 'Zoom out',
  'zoom-in': 'Zoom in',
  'zoom-reset': 'Reset zoom to 100%',
  'zoom-fit': 'Fit the diagram into the window'
};

/**
 * The zoom buttons of the top bar.
 *
 * @param {Object<string, object>} panes by side; panes added later are wired with `attach`
 * @param {ReturnType<import('./sync.js').createSync>} sync
 */
export function createZoom(panes, sync) {

  /**
   * Runs a zoom action on the diagrams. With sync on and both sides on the same plane, zooming one side
   * is enough - the other follows, so both keep showing the same region; otherwise each side zooms
   * around its own centre.
   */
  function applyZoom(action) {
    const loaded = activePanes(panes);

    if (!loaded.length) {
      return;
    }

    const together = sync.linked();
    const targets = together ? loaded.slice(0, 1) : loaded;

    for (const pane of targets) {
      action(canvasOf(pane), pane);
    }

    if (together) {
      sync.copyViewboxToOthers(targets[0]);
    }

    updateControls();
  }

  function zoomBy(factor) {
    applyZoom((canvas) => {
      const level = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, canvas.zoom() * factor));

      // no centre argument -> diagram-js zooms around the middle of the viewport
      canvas.zoom(level);
    });
  }

  /** Zoom level shown in the toolbar - the left pane leads, the right one stands in when it is empty. */
  function currentZoom() {
    const pane = activePanes(panes)[0];

    return pane ? canvasOf(pane).zoom() : null;
  }

  function updateControls() {
    const zoom = currentZoom();

    document.getElementById('zoom-reset').textContent = zoom ? Math.round(zoom * 100) + '%' : '—';

    for (const [ id, title ] of Object.entries(ZOOM_TITLES)) {
      setBarButtonState(id, !zoom, title, 'No diagram loaded');
    }
  }

  document.getElementById('zoom-out').addEventListener('click', () => zoomBy(1 / ZOOM_STEP));
  document.getElementById('zoom-in').addEventListener('click', () => zoomBy(ZOOM_STEP));
  document.getElementById('zoom-reset').addEventListener('click', () => applyZoom((canvas) => canvas.zoom(1)));
  // a pane may bring its own fit (the DRD's: with a margin, and re-fitted on resize until the user moves it)
  document.getElementById('zoom-fit').addEventListener('click', () => applyZoom((canvas, pane) => (pane.fit
    ? pane.fit()
    : canvas.zoom('fit-viewport', 'auto'))));

  function attach(pane) {
    pane.viewer.get('eventBus').on('canvas.viewbox.changed', () => updateControls());
  }

  Object.values(panes).forEach(attach);

  updateControls();

  return { updateControls, attach };
}
