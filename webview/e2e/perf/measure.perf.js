import { test } from '@playwright/test';

/*
 * Measures the view on generated diagrams of 200, 1 000 and 3 000 tasks (or SIZES=…): how long until a
 * host call is rendered and the next frame painted. `npm run perf`; not part of the tests.
 */
import { openView } from '../view.js';
import { generate } from './generate.js';

/** Runs a host call in the page and returns ms until its render finished and the next frame was painted. */
function timed(page, name, ...args) {
  return page.evaluate(async ([ n, a ]) => {
    const before = Number(document.body.dataset.renders || 0);
    const start = performance.now();
    window.bpmnCompare[n](...a);
    if (n !== 'goToChange') {
      while (Number(document.body.dataset.renders || 0) <= before) {
        await new Promise((r) => setTimeout(r, 5));
      }
    }
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    return Math.round(performance.now() - start);
  }, [ name, args ]);
}

for (const n of (process.env.SIZES || '200,1000,3000').split(',').map(Number)) {
  test('measure ' + n, async ({ page }) => {
    test.setTimeout(300000);
    await openView(page);
    const left = generate(n, { changed: true }), right = generate(n);
    const diff = await timed(page, 'setDiagrams', { left: { xml: left }, right: { xml: right } });
    const edited = left.replace('name="Task 1"', 'name="Task 1 edited"');
    const again = await timed(page, 'setDiagrams', { left: { xml: edited }, right: { xml: right }, preserveView: true });
    const f7diff = await timed(page, 'goToChange', 1);
    const merge = await timed(page, 'setMerge', { ours: { xml: left }, base: { xml: right }, theirs: { xml: left.replaceAll('Renamed task', 'Theirs task') }, result: { xml: right } });
    const result = await timed(page, 'setMergeResult', { xml: left });
    const f7merge = await timed(page, 'goToChange', 1);
    console.log(`N=${n} diff=${diff} again=${again} f7=${f7diff} | merge=${merge} result=${result} f7=${f7merge} (ms)`);
  });
}
