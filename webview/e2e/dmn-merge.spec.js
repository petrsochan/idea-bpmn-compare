import { expect, test } from '@playwright/test';

import {
  DMN_CURRENT, callHost, changeListIds, openView, rendered, sentToHost, showDiagrams, showDmn, showDmnMerge
} from './view.js';

/*
 * A DMN merge: the changes of ours, the result or theirs against the base in the merged table, with what both
 * sides changed marked. Base dmn-revision.dmn, ours dmn-current.dmn, theirs dmn-theirs.dmn (its changes are
 * listed at its top): R2 and R3 are conflicts, Decision_Limit both sides changed the same way.
 */

function row(page, ruleId) {
  return page.locator('#dmn-table tr[data-rule-id="' + ruleId + '"]');
}

function view(page, which) {
  return page.locator('.dmn-merge-switch [data-dmn-view="' + which + '"]');
}

function kindOf(page, id) {
  return page.locator('#change-list li[data-change-id="' + id + '"] .kind');
}

function setResult(page, xml) {
  return rendered(page, () => callHost(page, 'setDmnMergeResult', { xml, label: 'Result' }));
}

test.describe('DMN merge', () => {

  test('shows ours against the base, the conflicts marked', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);

    await expect(view(page, 'ours')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.chip.conflict')).toBeVisible();
    await expect(page.locator('.chip.conflict b')).toHaveText('3 / 3 open');
    await expect(page.locator('#summary-note')).toHaveText('Changes of ours against the base · 11 one-sided changes not taken');

    await expect(row(page, 'R2')).toHaveClass(/merge-conflict/);
    await expect(row(page, 'R3')).toHaveClass(/merge-conflict/);
    await expect(row(page, 'R4')).not.toHaveClass(/merge-/);

    await expect(kindOf(page, 'R2')).toHaveText('Conflict · open');
    await expect(kindOf(page, 'R2')).toHaveClass(/conflict/);

    // a decision with an open conflict inside is outlined in the DRD
    await expect(page.locator('#pane-drd .djs-element[data-element-id="Decision_Approve"]')).toHaveClass(/merge-conflict/);
  });

  test('the switch shows theirs and the result against the base', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);

    await view(page, 'theirs').click();
    await expect(view(page, 'theirs')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#summary-note')).toHaveText('Changes of theirs against the base · 11 one-sided changes not taken');
    expect(await changeListIds(page)).toEqual([ 'R1', 'R2', 'R3', 'Decision_Limit', 'S1' ]);
    await expect(kindOf(page, 'Decision_Limit')).toHaveText('Both changed · open');

    // the result still is the base: no change of its own
    await view(page, 'result').click();
    await expect(page.locator('#summary-note')).toHaveText('No changes of the result against the base · 11 one-sided changes not taken');
  });

  test('a result that takes a side resolves the conflict', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);

    // ours, with theirs' R2
    await setResult(page, DMN_CURRENT.replace('<text>[3000..20000]</text>', '<text>[3000..15000]</text>'));

    await expect(page.locator('.chip.conflict b')).toHaveText('0 / 3 open');
    // the conflicts are done, the changes only theirs made are still not in the result
    await expect(page.locator('#summary-note')).toHaveText('Changes of ours against the base · 2 one-sided changes not taken');
    await expect(kindOf(page, 'R2')).toHaveText('Conflict · resolved – theirs');
    await expect(kindOf(page, 'R3')).toHaveText('Conflict · resolved – ours');
    await expect(row(page, 'R2')).toHaveClass(/merge-both/);
  });

  test('the change list says whether the result took a one-sided change', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);
    await setResult(page, DMN_CURRENT);

    // the result is ours: theirs' own R1 and S1 are not in it
    await view(page, 'theirs').click();
    await expect(kindOf(page, 'R1')).toHaveText('Changed · not taken');
    await expect(kindOf(page, 'R1')).toHaveClass(/not-taken/);
    await expect(kindOf(page, 'R1')).toHaveAttribute('data-tip', /ignored in the text merge/);
    await expect(page.locator('#summary-note')).toHaveAttribute('data-tip', /ignored in the text merge/);
    await expect(kindOf(page, 'S1')).toHaveText('Changed · not taken');

    await view(page, 'ours').click();
    await expect(kindOf(page, 'R4')).toHaveText(/ · taken$/);
    await expect(kindOf(page, 'R4')).not.toHaveClass(/not-taken/);
  });

  test('a result that does not parse keeps the last valid one and says so', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);

    await setResult(page, '<definitions');

    await expect(page.locator('#summary-note')).toHaveText(/not valid DMN right now/);
    await expect(page.locator('.chip.conflict b')).toHaveText('3 / 3 open');
  });

  test('Take all asks the text merge to apply what the result has not taken', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page, { canTakeAll: true });

    await page.locator('#take-all').click();

    expect(await sentToHost(page, 'takeAllNotTaken')).toHaveLength(1);

    // a plain DMN diff has nothing to take
    await showDmn(page);
    await expect(page.locator('#take-all')).toBeHidden();
  });

  test('a conflict without a result offers ours and theirs only', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page, { result: null });

    await expect(view(page, 'ours')).toBeVisible();
    await expect(view(page, 'theirs')).toBeVisible();
    await expect(view(page, 'result')).toBeHidden();
    await expect(kindOf(page, 'R2')).toHaveText('Conflict');
  });

  test('the conflict chip hides what both sides changed', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);

    await page.locator('.chip.conflict').click();

    const ids = await changeListIds(page);
    expect(ids).not.toContain('R2');
    expect(ids).not.toContain('R3');
    expect(ids).toContain('R4');

    await page.locator('.chip.conflict').click();
  });

  test('stepping asks the host to show the element in the result', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);

    await page.locator('#change-next').click();

    const reveals = await sentToHost(page, 'revealInResult');
    expect(reveals.map((m) => m.id)).toEqual([ 'Decision_Approve' ]);

    // the host moving the caret selects, but is not sent back
    await callHost(page, 'selectElement', 'R2');
    expect((await sentToHost(page, 'revealInResult')).length).toBe(1);
  });

  test('the export lists what both sides changed', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);

    await page.locator('#export').click();
    await page.locator('#export-menu [data-command="copyMarkdown"]').click();

    const [ message ] = await sentToHost(page, 'copyMarkdown');
    expect(message.payload).toContain('### Changed by both sides');
    expect(message.payload).toContain('- `R2` in `Decision_Approve` – conflict, open');
    expect(message.payload).toContain('- `Decision_Limit` – same change, open');
    // the result is the base: none of the one-sided changes is in it
    expect(message.payload).toMatch(/### Not taken by the result \(\d+\)/);
    expect(message.payload).toContain('- `R1` in `Decision_Approve` – theirs');
    expect(message.payload).toContain('- `S1` in `Decision_Score` – theirs');
  });

  test('a plain DMN diff and a BPMN diff afterwards leave the merge', async ({ page }) => {
    await openView(page);
    await showDmnMerge(page);
    await showDmn(page);

    await expect(page.locator('.dmn-merge-switch')).toBeHidden();
    await expect(page.locator('.chip.conflict')).toBeHidden();
    await expect(page.locator('#dmn-table tr.merge-conflict')).toHaveCount(0);

    await showDiagrams(page);
    await expect(page.locator('.chip.conflict')).toBeHidden();
  });
});
