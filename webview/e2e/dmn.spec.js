import { expect, test } from '@playwright/test';

import {
  DMN_CURRENT, DMN_REVISION, callHost, changeListIds, element, openView, selectedChange, sentToHost, showDiagrams, showDmn
} from './view.js';

/*
 * The DMN mode: the DRD of the working copy as navigation, the merged table of the decision shown, the change
 * list grouped by decision. The fixtures' changes and step order are listed at the top of dmn-current.dmn.
 */

/** The steps of the fixtures, in F7 order: per decision the decision itself, its columns, its rules. */
const STEPS = [
  'Decision_Approve', 'In_Region', 'R5', 'R2', 'R3', 'R4',
  'In_Score', 'Out_Risk',
  'Decision_Limit', 'Decision_Bonus', 'Input_Customer', 'Decision_Fee'
];

const DMN_15 = 'https://www.omg.org/spec/DMN/20230324/MODEL/';

async function openDmn(page, payload) {
  await openView(page);
  await showDmn(page, payload);
}

function row(page, ruleId) {
  return page.locator('#dmn-table tr[data-rule-id="' + ruleId + '"]');
}

/**
 * The DRD's shapes, connections and badges that are not wholly inside the visible area of its pane, with
 * where they are: empty when the whole DRD can be seen.
 */
function outsideDrdPane(page) {
  return page.evaluate(() => {
    const pane = document.querySelector('#pane-drd .canvas').getBoundingClientRect();
    const parts = [
      ...document.querySelectorAll('#pane-drd .djs-element:not(.djs-root) > .djs-visual'),
      ...document.querySelectorAll('#pane-drd .diff-badge')
    ];

    return parts.map((part) => {
      const box = part.getBoundingClientRect();
      const inside = box.left >= pane.left && box.top >= pane.top && box.right <= pane.right && box.bottom <= pane.bottom;
      const owner = part.closest('[data-element-id], [data-container-id]');
      const id = owner ? owner.dataset.elementId || owner.dataset.containerId : '?';

      return inside ? null : id + ' ' + [ box.left, box.top, box.right, box.bottom ].map(Math.round).join(',')
        + ' / pane ' + [ pane.left, pane.top, pane.right, pane.bottom ].map(Math.round).join(',');
    }).filter(Boolean);
  });
}

function withoutDi(xml) {
  return xml.replace(/<dmndi:DMNDI>[\s\S]*<\/dmndi:DMNDI>/, '');
}

/** A decision of `n` rules; with `changed` every 10th rule's output differs. */
function bigTable(n, { changed = false } = {}) {
  const rules = [];

  for (let i = 1; i <= n; i++) {
    rules.push('<rule id="Big_' + i + '"><inputEntry id="Big_' + i + '_in"><text>' + i + '</text></inputEntry>'
      + '<outputEntry id="Big_' + i + '_out"><text>"' + (changed && i % 10 === 0 ? 'b' : 'a') + i + '"</text></outputEntry></rule>');
  }

  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="Defs_Big" name="Big" namespace="http://example.com">'
    + '<decision id="Decision_Big" name="Big"><decisionTable id="Table_Big">'
    + '<input id="Big_In" label="Value"><inputExpression id="Big_In_expr" typeRef="number"><text>value</text></inputExpression></input>'
    + '<output id="Big_Out" label="Result" name="result" typeRef="string" />'
    + rules.join('')
    + '</decisionTable></decision></definitions>';
}

test.describe('DMN', () => {

  test('the DRD of the working copy is drawn, changed decisions marked', async ({ page }) => {
    await openDmn(page);

    await expect(page.locator('body')).toHaveAttribute('data-mode', 'dmn');
    await expect(element(page, 'drd', 'Decision_Approve')).toHaveClass(/diff-changed/);
    await expect(element(page, 'drd', 'Decision_Bonus')).toHaveClass(/diff-added/);
    await expect(element(page, 'drd', 'Decision_Score')).not.toHaveClass(/diff-/);
    await expect(page.locator('#pane-drd .djs-overlays[data-container-id="Decision_Approve"] .diff-badge')).toHaveCount(1);
    await expect(page.locator('#pane-left')).toBeHidden();
  });

  test('clicking a decision shows its merged table', async ({ page }) => {
    await openDmn(page);

    await element(page, 'drd', 'Decision_Risk').click();

    await expect(page.locator('#dmn-table header')).toContainText('Risk');
    const removed = page.locator('#dmn-table th[data-column-id="In_Score"]');
    await expect(removed).toHaveClass(/removed/);
    expect(await removed.evaluate((th) => getComputedStyle(th).textDecorationLine)).toContain('line-through');
    await expect(page.locator('#dmn-table th[data-column-id="Out_Risk"]')).toContainText('Risk level');
    await expect(page.locator('#dmn-table th[data-column-id="Out_Risk"]')).toContainText('Risk class');
  });

  test('a changed cell shows old and new', async ({ page }) => {
    await openDmn(page);

    const cell = row(page, 'R2').locator('td:has(del)');

    await expect(cell).toHaveCount(1);
    await expect(cell.locator('del')).toHaveText('[3000..10000]');
    await expect(cell).toContainText('[3000..20000]');
    await expect(page.locator('#dmn-table header')).toContainText('UNIQUE');
    await expect(page.locator('#dmn-table header')).toContainText('FIRST');
    await expect(page.locator('#dmn-table header')).toContainText('order matters');
  });

  test('added, removed and moved rules', async ({ page }) => {
    await openDmn(page);

    await expect(row(page, 'R4')).toHaveClass(/added/);
    await expect(row(page, 'R3')).toHaveClass(/removed/);
    await expect(row(page, 'R3')).toContainText('(was 3)');
    await expect(row(page, 'R5')).toHaveClass(/layout/);
    await expect(row(page, 'R5')).toContainText('from 4');

    const order = await page.locator('#dmn-table tr[data-rule-id]').evaluateAll((rows) => rows.map((r) => r.dataset.ruleId));
    expect(order).toEqual([ 'R5', 'R1', 'R2', 'R3', 'R4' ]);
  });

  test('F7 steps decision by decision, rules in order', async ({ page }) => {
    await openDmn(page);
    const ids = await changeListIds(page);

    expect(ids).toEqual(STEPS);

    const visited = [];

    for (let i = 0; i < ids.length; i++) {
      await page.keyboard.press('F7');
      visited.push(...await selectedChange(page));
    }

    expect(visited).toEqual(ids);

    await page.keyboard.press('Shift+F7');
    expect(await selectedChange(page)).toEqual([ ids[ids.length - 2] ]);
  });

  test('the change list groups by decision and a row click scrolls to the rule', async ({ page }) => {
    await openDmn(page);
    await page.locator('#toggle-changes').click();

    const groups = page.locator('#change-list li.group');
    await expect(groups).toHaveCount(6);
    await expect(groups.first()).toContainText('Approve loan – 1 added, 1 removed, 1 changed, 1 moved');

    await element(page, 'drd', 'Decision_Risk').click();
    await page.locator('#change-list li[data-change-id="R2"]').click();

    await expect(page.locator('#dmn-table header')).toContainText('Approve loan');
    await expect(row(page, 'R2')).toHaveClass(/selected/);
    await expect(row(page, 'R2')).toBeInViewport();
    expect(await selectedChange(page)).toEqual([ 'R2' ]);
  });

  test('filter chips count the steps and hide moved rules', async ({ page }) => {
    await openDmn(page);

    await expect(page.locator('.chip.added b')).toHaveText('3');
    await expect(page.locator('.chip.removed b')).toHaveText('3');
    await expect(page.locator('.chip.changed b')).toHaveText('5');
    await expect(page.locator('.chip.layout b')).toHaveText('1');

    await page.locator('.chip.layout').click();

    const ids = await changeListIds(page);
    expect(ids).toEqual(STEPS.filter((id) => id !== 'R5'));

    const visited = [];

    for (let i = 0; i < ids.length; i++) {
      await page.keyboard.press('F7');
      visited.push(...await selectedChange(page));
    }

    expect(visited).not.toContain('R5');
  });

  test('Only changed rules hides unchanged rows and survives a re-render and a reload', async ({ page }) => {
    await openDmn(page);

    await page.locator('#dmn-only-changed').check();

    await expect(row(page, 'R1')).toHaveCount(0);
    await expect(row(page, 'R2')).toHaveCount(1);

    await showDmn(page);

    await expect(page.locator('#dmn-only-changed')).toBeChecked();
    await expect(row(page, 'R1')).toHaveCount(0);
    await expect(row(page, 'R5')).toHaveCount(1);

    // remembered in the page's storage, like the filter chips
    await page.reload();
    await showDmn(page);

    await expect(page.locator('#dmn-only-changed')).toBeChecked();
    await expect(row(page, 'R1')).toHaveCount(0);
    await expect(row(page, 'R2')).toHaveCount(1);
  });

  test('a rule both changed and moved counts under both chips', async ({ page }) => {
    // R5 is moved to the top in the working copy; changing its output makes it changed as well
    const current = DMN_CURRENT.replace('<outputEntry id="R5_out1"><text>"reject"</text>', '<outputEntry id="R5_out1"><text>"deny"</text>');

    await openDmn(page, { left: { xml: current, label: 'working copy' } });

    await expect(row(page, 'R5')).toHaveClass(/changed/);
    await expect(row(page, 'R5')).toHaveClass(/layout/);
    await expect(page.locator('.chip.changed b')).toHaveText('6');
    await expect(page.locator('.chip.layout b')).toHaveText('1');
    expect((await changeListIds(page)).filter((id) => id === 'R5')).toHaveLength(1);
  });

  test('Export copies the DMN Markdown', async ({ page }) => {
    await openDmn(page);

    await page.locator('#export').click();
    await page.locator('#export-menu li[data-command="copyMarkdown"]').click();

    const [ message ] = await sentToHost(page, 'copyMarkdown');
    expect(message.payload.startsWith('## DMN changes')).toBe(true);
    expect(message.payload).toContain('`working copy` vs `HEAD`');
  });

  test('the DRD is exported as SVG', async ({ page }) => {
    await openDmn(page);

    await page.locator('#export').click();
    await expect(page.locator('#export-menu li[data-command="saveSvg"]')).toHaveText('Save DRD as SVG…', { useInnerText: true });
    await expect(page.locator('#export-menu li[data-command="savePng"]')).toHaveText('Save DRD as PNG…', { useInnerText: true });
    await page.locator('#export-menu li[data-command="saveSvg"]').click();

    await expect.poll(async () => (await sentToHost(page, 'saveSvg')).length).toBe(1);
    const [ svg ] = await sentToHost(page, 'saveSvg');
    expect(svg.payload).toContain('<svg');
  });

  test('double-clicking a rule asks the host to open its XML', async ({ page }) => {
    await openDmn(page);

    await row(page, 'R2').dblclick();
    await element(page, 'drd', 'Decision_Limit').dblclick();

    expect(await sentToHost(page, 'openXml')).toEqual([
      { command: 'openXml', id: 'R2' },
      { command: 'openXml', id: 'Decision_Limit' }
    ]);
  });

  test('selectElement with an input entry id selects its rule', async ({ page }) => {
    await openDmn(page);

    await callHost(page, 'selectElement', 'R2_in1');

    await expect(row(page, 'R2')).toHaveClass(/selected/);
    expect(await selectedChange(page)).toEqual([ 'R2' ]);

    // a rule that did not change, in another decision
    await callHost(page, 'selectElement', 'RR1_in1');

    await expect(page.locator('#dmn-table header')).toContainText('Risk');
    await expect(row(page, 'RR1')).toHaveClass(/selected/);
    await expect(element(page, 'drd', 'Decision_Risk')).toHaveClass(/selected/);
  });

  test('a file without DRD DI still lists and steps through its decisions', async ({ page }) => {
    await openDmn(page, {
      left: { xml: withoutDi(DMN_CURRENT), label: 'working copy' },
      right: { xml: withoutDi(DMN_REVISION), label: 'HEAD' }
    });

    expect(await changeListIds(page)).toEqual(STEPS);
    await expect(page.locator('#pane-drd .message')).toContainText('no DRD');

    await page.keyboard.press('F7');
    await page.keyboard.press('F7');

    expect(await selectedChange(page)).toEqual([ 'In_Region' ]);
    await expect(page.locator('#dmn-table th[data-column-id="In_Region"]')).toHaveClass(/selected/);
  });

  test('an unsupported DMN version is reported on its side', async ({ page }) => {
    await openDmn(page, {
      right: { xml: DMN_REVISION.replace('https://www.omg.org/spec/DMN/20191111/MODEL/', DMN_15), label: 'HEAD' }
    });

    await expect(page.locator('#pane-drd')).toContainText('Unsupported DMN version (namespace ' + DMN_15 + ')');
    await expect(page.locator('#dmn-table')).toContainText('comparison is not available');
    await expect(element(page, 'drd', 'Decision_Approve')).toHaveCount(1);
    await expect(element(page, 'drd', 'Decision_Approve')).not.toHaveClass(/diff-/);
  });

  test('a removed decision is reached from the change list and shows its logic removed', async ({ page }) => {
    await openDmn(page);
    await page.locator('#toggle-changes').click();

    await page.locator('#change-list li[data-change-id="Decision_Fee"]').click();

    await expect(page.locator('#dmn-table header')).toContainText('Fee');
    await expect(page.locator('#dmn-table .dmn-literal.removed')).toHaveText('amount * 0.01');
  });

  test('a literal expression decision shows its text old → new instead of a table', async ({ page }) => {
    await openDmn(page);

    await callHost(page, 'selectElement', 'Decision_Limit');

    await expect(page.locator('#dmn-table .dmn-literal del')).toHaveText('amount * 2');
    await expect(page.locator('#dmn-table .dmn-literal')).toContainText('amount * 3');
    await expect(page.locator('#dmn-table table')).toHaveCount(0);
  });

  test('a table of 300 rules renders', async ({ page }) => {
    await openDmn(page, {
      left: { xml: bigTable(300, { changed: true }) },
      right: { xml: bigTable(300) }
    });

    expect(await page.locator('#dmn-table tr').count()).toBeGreaterThanOrEqual(300);
    expect(await changeListIds(page)).toHaveLength(30);
  });

  test('a side with a message shows it in the DRD pane', async ({ page }) => {
    await openDmn(page);
    await expect(row(page, 'R1')).toBeVisible();

    await showDmn(page, { left: { label: 'working copy', message: 'Loading working copy…' }, right: { label: 'HEAD', message: '' } });

    await expect(page.locator('#pane-drd .message')).toContainText('Loading working copy…');
    await expect(page.locator('#dmn-table tr[data-rule-id]')).toHaveCount(0);
  });

  test('a file in conflict says so in the DRD pane, the table area and the summary', async ({ page }) => {
    const conflict = 'This file is in conflict. Resolve it in the merge window.';

    await openDmn(page);
    await showDmn(page, {
      left: { label: 'working copy · loan.dmn', message: conflict, conflict: true },
      right: { label: null, message: '' }
    });

    await expect(page.locator('#pane-drd .message')).toHaveText(conflict);
    await expect(page.locator('#pane-drd .label')).toHaveText('working copy · loan.dmn');
    await expect(page.locator('#dmn-table .dmn-content')).toHaveText(conflict);
    await expect(page.locator('#summary-note')).toHaveText(conflict);
    await expect(page.locator('#dmn-table tr[data-rule-id]')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('cannot be read');
    await expect(page.locator('body')).not.toContainText('not available');
  });

  test('the DRD fits into its pane, also after the change list is toggled', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await openDmn(page);

    expect(await outsideDrdPane(page)).toEqual([]);

    await page.locator('#toggle-changes').click();
    await expect(page.locator('#changes')).toBeVisible();
    await expect.poll(() => outsideDrdPane(page)).toEqual([]);

    await page.locator('#toggle-changes').click();
    await expect.poll(() => outsideDrdPane(page)).toEqual([]);
  });

  test('a resize keeps the DRD fitted unless the user moved the view', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 800 });
    await openDmn(page);

    await page.setViewportSize({ width: 1100, height: 600 });
    await expect.poll(() => outsideDrdPane(page)).toEqual([]);

    // the pane's own resize corner: no window resize, only the pane's size changes
    await page.locator('#pane-drd').evaluate((pane) => {
      pane.style.width = '260px';
      pane.style.flex = '0 0 260px';
    });
    await expect.poll(() => outsideDrdPane(page)).toEqual([]);

    // a zoom of the user's own is kept
    await page.locator('#zoom-in').click();
    const zoomed = await page.locator('#zoom-reset').textContent();
    await page.setViewportSize({ width: 1300, height: 700 });
    await page.waitForTimeout(200);
    await expect(page.locator('#zoom-reset')).toHaveText(zoomed);

    // Fit fits again, with the margin
    await page.locator('#zoom-fit').click();
    expect(await outsideDrdPane(page)).toEqual([]);
  });

  test('the step buttons have one click listener each', async ({ page }) => {
    await openDmn(page);

    const client = await page.context().newCDPSession(page);
    const counts = [];

    for (const id of [ 'change-prev', 'change-next' ]) {
      const { result } = await client.send('Runtime.evaluate', { expression: 'document.getElementById("' + id + '")' });
      const { listeners } = await client.send('DOMDebugger.getEventListeners', { objectId: result.objectId });
      counts.push(listeners.filter((l) => l.type === 'click').length);
    }

    expect(counts).toEqual([ 1, 1 ]);

    await page.locator('#change-next').click();
    expect(await selectedChange(page)).toEqual([ STEPS[0] ]);
    await page.locator('#change-next').click();
    expect(await selectedChange(page)).toEqual([ STEPS[1] ]);
    await page.locator('#change-prev').click();
    expect(await selectedChange(page)).toEqual([ STEPS[0] ]);
  });

  test('a missing revision shows everything added', async ({ page }) => {
    await openDmn(page, { right: { missing: true, message: 'Not in HEAD' } });

    await expect(element(page, 'drd', 'Decision_Approve')).toHaveClass(/diff-added/);
    await expect(row(page, 'R1')).toHaveClass(/added/);
  });

  test('switching back to a BPMN diff shows the BPMN panes again', async ({ page }) => {
    await openDmn(page);

    await showDiagrams(page);

    await expect(page.locator('#pane-left')).toBeVisible();
    await expect(page.locator('#pane-drd')).toBeHidden();
    await expect(page.locator('#dmn-table')).toBeHidden();
    expect(await changeListIds(page)).toContain('Task_Check');

    await page.locator('#export').click();
    await expect(page.locator('#export-menu li[data-command="saveSvg"]')).toHaveText('Save left diagram as SVG…', { useInnerText: true });
  });
});
