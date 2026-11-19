import { expect, test } from '@playwright/test';

import { generate } from './perf/generate.js';
import { changeListIds, openView, rendered, selectedChange } from './view.js';

/*
 * Large diagrams: a process of 3 000 tasks. Before the differ matched elements by id, its comparison
 * of the 6 000 flow elements ran out of memory and the change list stayed empty.
 */

const N = 3000;

test.describe('a diagram of 3 000 tasks', () => {
  test.setTimeout(120000);

  test('is compared completely', async ({ page }) => {
    await openView(page);
    await rendered(page, () => page.evaluate(([ l, r ]) => window.bpmnCompare.setDiagrams({ left: { xml: l }, right: { xml: r } }),
      [ generate(N, { changed: true }), generate(N) ]));

    const ids = await changeListIds(page);

    // every 20th task renamed, every 25th moved, every 50th removed with its two flows, one added per 50
    expect(ids.filter((id) => id.startsWith('Added_'))).toHaveLength(N / 50);
    expect(ids).toContain('Task_7');
    expect(ids).toContain('Flow_6');
    expect(ids).toContain('Task_20');
    expect(ids).toContain('Task_25');
    expect(ids).not.toContain('Task_1');
  });

  test('F7 steps through its changes', async ({ page }) => {
    await openView(page);
    await rendered(page, () => page.evaluate(([ l, r ]) => window.bpmnCompare.setDiagrams({ left: { xml: l }, right: { xml: r } }),
      [ generate(N, { changed: true }), generate(N) ]));
    const ids = await changeListIds(page);

    await page.locator('#pane-left header').click();
    await page.keyboard.press('F7');
    await page.keyboard.press('F7');

    expect(await selectedChange(page)).toEqual([ ids[1] ]);
  });
});
