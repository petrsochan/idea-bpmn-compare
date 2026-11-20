import { expect, test } from '@playwright/test';

import { DMN_CURRENT, DMN_REVISION, callHost, openView, sentToHost, showDmn, showDmnMerge } from './view.js';

/*
 * The element history of a DMN file: right-click a decision in the DRD, or a rule or column in the table. The
 * fixtures' changes are listed at the top of dmn-revision.dmn.
 */

const item = (page) => page.locator('#element-history');

async function openDmn(page) {
  await openView(page);
  await showDmn(page);
  await callHost(page, 'setHistoryAvailable', {
    left: { available: true, reason: '' },
    right: { available: true, reason: '' }
  });
}

test.describe('DMN element history', () => {

  test('a rule of the table offers its history', async ({ page }) => {
    await openDmn(page);

    await page.locator('#dmn-table tr[data-rule-id="R2"]').click({ button: 'right' });

    await expect(item(page)).toHaveText('History of "Rule 3"');
    await item(page).click();

    expect(await sentToHost(page, 'elementHistory')).toEqual([
      expect.objectContaining({ id: 'R2', name: 'Rule 3', side: 'left' })
    ]);
  });

  test('a removed rule is read from the revision', async ({ page }) => {
    await openDmn(page);

    await page.locator('#dmn-table tr[data-rule-id="R3"]').click({ button: 'right' });
    await item(page).click();

    expect(await sentToHost(page, 'elementHistory')).toEqual([ expect.objectContaining({ id: 'R3', side: 'right' }) ]);
  });

  test('a column header and a decision in the DRD offer theirs', async ({ page }) => {
    await openDmn(page);

    await page.locator('#dmn-table th[data-column-id="In_Region"]').click({ button: 'right' });
    await expect(item(page)).toHaveText('History of "Region"');
    await page.keyboard.press('Escape');

    await page.locator('#pane-drd .djs-element[data-element-id="Decision_Approve"]').click({ button: 'right' });
    await expect(item(page)).toHaveText('History of "Approve loan"');
  });

  test('a merge has no element menu', async ({ page }) => {
    await openDmn(page);
    await showDmnMerge(page);

    await page.locator('#dmn-table tr[data-rule-id="R2"]').click({ button: 'right' });

    await expect(page.locator('#element-menu')).toBeHidden();
  });

  test('computeHistory of a DMN file compares it as DMN', async ({ page }) => {
    await openView(page);
    await callHost(page, 'computeHistory', {
      token: 't1',
      id: 'R2',
      kind: 'dmn',
      blobs: { old: DMN_REVISION, new: DMN_CURRENT },
      commits: [ { hash: 'c2', before: 'new', after: 'new' }, { hash: 'c1', before: 'old', after: 'new' } ]
    });

    const [ answer ] = await sentToHost(page, 'historyChunk');
    const entries = answer.entries.split('\u001e').map((entry) => entry.split('\u001f'));

    expect(entries).toEqual([ [ 'c1', 'changed', 'Changed: Amount: [3000..10000] → [3000..20000]', 'R2' ] ]);
  });

  test('a diff opened from the history selects the element', async ({ page }) => {
    await openView(page);
    await showDmn(page, { focus: 'S1' });

    await expect(page.locator('#dmn-table .dmn-title')).toContainText('Score');
    await expect(page.locator('#dmn-table tr[data-rule-id="S1"]')).toHaveClass(/selected/);
  });
});
