import { expect, test } from '@playwright/test';

import {
  COLLAB_CURRENT, COLLAB_REVISION, badge, changeListIds, element, openView, selectedChange, showDiagrams, showMerge
} from './view.js';

/** The collaboration fixtures in the two-pane view, with the change list open. */
async function openCollaboration(page) {
  await openView(page);
  await showDiagrams(page, {
    left: { xml: COLLAB_CURRENT, label: 'working copy' },
    right: { xml: COLLAB_REVISION, label: 'HEAD' }
  });
  await page.locator('#toggle-changes').click();
}

test.describe('collaborations: pools, lanes and message flows', () => {

  test('both pools and their lanes are drawn on both sides', async ({ page }) => {
    await openCollaboration(page);

    for (const side of [ 'left', 'right' ]) {
      for (const id of [ 'Participant_Customer', 'Participant_Shop', 'Lane_Sales', 'Lane_Warehouse', 'MF_Order' ]) {
        await expect(element(page, side, id)).toHaveCount(1);
      }
    }
  });

  test('the change list has every change, in both pools', async ({ page }) => {
    await openCollaboration(page);

    expect((await changeListIds(page)).sort()).toEqual([
      'C_F2', 'C_F3', 'End_Customer', 'MF_Confirm', 'Participant_Shop', 'S_F2', 'S_F3', 'Task_Pack', 'Task_Wait'
    ]);
  });

  test('a task moved to another lane is changed, and says to which lane', async ({ page }) => {
    await openCollaboration(page);

    const row = page.locator('#change-list li[data-change-id="Task_Pack"]');
    await expect(row.locator('.kind')).toHaveText('Changed + Moved');
    await expect(row.locator('.attrs')).toHaveText('lane: "Warehouse" → "Sales"');
    await expect(badge(page, 'left', 'Task_Pack')).toHaveClass(/changed/);
  });

  test('a renamed pool is changed', async ({ page }) => {
    await openCollaboration(page);

    await expect(element(page, 'left', 'Participant_Shop')).toHaveClass(/diff-changed/);
    await expect(page.locator('#change-list li[data-change-id="Participant_Shop"] .attrs')).toHaveText('name: "Shop" → "Online shop"');
  });

  test('a new message flow between the pools is added', async ({ page }) => {
    await openCollaboration(page);

    await expect(element(page, 'left', 'MF_Confirm')).toHaveClass(/diff-added/);
    await expect(badge(page, 'left', 'MF_Confirm')).toHaveClass(/added/);
    await expect(element(page, 'right', 'MF_Confirm')).toHaveCount(0);
  });

  test('F7 steps through the changes of both pools', async ({ page }) => {
    await openCollaboration(page);
    await page.locator('#pane-left header').click();
    const ids = await changeListIds(page);

    for (const id of ids) {
      await page.keyboard.press('F7');
      expect(await selectedChange(page)).toEqual([ id ]);
    }
  });

  test('hovering an element in a pool highlights it on the other side', async ({ page }) => {
    await openCollaboration(page);

    await element(page, 'left', 'Task_Receive').hover();

    await expect(element(page, 'right', 'Task_Receive')).toHaveClass(/sync-hover/);
  });

  test('in a merge, moving a task to another lane against renaming it is both changed', async ({ page }) => {
    await openView(page);
    const theirs = COLLAB_REVISION
      .replace('name="Pack goods"', 'name="Pack parcel"')
      .replace('name="Shop" processRef', 'name="Web shop" processRef');

    await showMerge(page, {
      ours: { xml: COLLAB_CURRENT, label: 'Ours' },
      base: { xml: COLLAB_REVISION, label: 'Base' },
      theirs: { xml: theirs, label: 'Theirs' },
      result: { xml: COLLAB_REVISION, label: 'Result' }
    });

    await expect(element(page, 'ours', 'Task_Pack')).toHaveClass(/merge-both/);
    await expect(element(page, 'ours', 'Task_Pack')).not.toHaveClass(/merge-conflict/);
    // both renamed the Shop pool, differently
    await expect(element(page, 'ours', 'Participant_Shop')).toHaveClass(/merge-conflict/);
    await expect(page.locator('#summary .chip.conflict')).toHaveText(/Conflicts\s*2 \/ 2 open/);
  });
});
