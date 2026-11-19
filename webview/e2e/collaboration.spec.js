import { expect, test } from '@playwright/test';

import {
  COLLAB_CURRENT, COLLAB_REVISION, badge, changeListIds, element, openView, selectedChange, showDiagrams, showMerge
} from './view.js';

/** The collaboration fixtures (or the given ones) in the two-pane view, with the change list open. */
async function openCollaboration(page, current = COLLAB_CURRENT, revision = COLLAB_REVISION) {
  await openView(page);
  await showDiagrams(page, {
    left: { xml: current, label: 'working copy' },
    right: { xml: revision, label: 'HEAD' }
  });
  await page.locator('#toggle-changes').click();
}

/** Adds participants and message flows to the collaboration, and their shapes to the diagram. */
function withParticipants(xml, semantic, shapes) {
  return xml
    .replace('</bpmn:collaboration>', semantic + '</bpmn:collaboration>')
    .replace('</bpmndi:BPMNPlane>', shapes + '</bpmndi:BPMNPlane>');
}

/** A collapsed pool (a black box: no process) below the Shop, with a message flow from the Shop to it. */
function withBlackBox(xml, { name = 'Bank', flow = true } = {}) {
  return withParticipants(xml,
    '<bpmn:participant id="Participant_Bank" name="' + name + '" />'
      + (flow ? '<bpmn:messageFlow id="MF_Pay" name="payment" sourceRef="Task_Receive" targetRef="Participant_Bank" />' : ''),
    '<bpmndi:BPMNShape id="Participant_Bank_di" bpmnElement="Participant_Bank" isHorizontal="true">'
      + '<dc:Bounds x="120" y="580" width="700" height="60" /></bpmndi:BPMNShape>'
      + (flow ? '<bpmndi:BPMNEdge id="MF_Pay_di" bpmnElement="MF_Pay"><di:waypoint x="440" y="365" /><di:waypoint x="440" y="580" /></bpmndi:BPMNEdge>' : ''));
}

/** The same diagram with vertical pools and lanes: every coordinate mirrored along the diagonal. */
function vertical(xml) {
  return xml
    .replaceAll('isHorizontal="true"', 'isHorizontal="false"')
    .replace(/<dc:Bounds x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g, '<dc:Bounds x="$2" y="$1" width="$4" height="$3"')
    .replace(/<di:waypoint x="(\d+)" y="(\d+)"/g, '<di:waypoint x="$2" y="$1"');
}

test.describe('collaborations: pools, lanes and message flows', () => {

  test('both pools and their lanes are drawn on both sides', async ({ page }) => {
    await openCollaboration(page);

    for (const side of [ 'left', 'right' ]) {
      for (const id of [ 'Participant_Customer', 'Participant_Shop', 'Lane_Sales', 'Lane_Warehouse', 'MF_Order' ]) {
        await expect(element(page, side, id)).toHaveCount(1);
      }

      await expect(element(page, side, 'Participant_Shop').locator('.djs-visual text')).toHaveAttribute('transform', /./);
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

  test('a collapsed pool and a message flow to it are added', async ({ page }) => {
    await openCollaboration(page, withBlackBox(COLLAB_CURRENT));

    await expect(element(page, 'left', 'Participant_Bank')).toHaveClass(/diff-added/);
    await expect(element(page, 'left', 'MF_Pay')).toHaveClass(/diff-added/);
    expect(await changeListIds(page)).toEqual(expect.arrayContaining([ 'Participant_Bank', 'MF_Pay' ]));
  });

  test('a renamed collapsed pool is changed', async ({ page }) => {
    await openCollaboration(page, withBlackBox(COLLAB_CURRENT, { name: 'Payment provider' }), withBlackBox(COLLAB_REVISION));

    await expect(element(page, 'left', 'Participant_Bank')).toHaveClass(/diff-changed/);
    await expect(page.locator('#change-list li[data-change-id="Participant_Bank"] .attrs'))
      .toHaveText('name: "Bank" → "Payment provider"');
    // the unchanged message flow to it is not a change
    expect(await changeListIds(page)).not.toContain('MF_Pay');
  });

  test('a removed collapsed pool is removed with its message flow', async ({ page }) => {
    await openCollaboration(page, COLLAB_CURRENT, withBlackBox(COLLAB_REVISION));

    await expect(element(page, 'right', 'Participant_Bank')).toHaveClass(/diff-removed/);
    await expect(element(page, 'right', 'MF_Pay')).toHaveClass(/diff-removed/);
    await expect(element(page, 'left', 'Participant_Bank')).toHaveCount(0);
  });

  test('vertical pools and lanes are drawn upright', async ({ page }) => {
    await openCollaboration(page, vertical(COLLAB_CURRENT), vertical(COLLAB_REVISION));

    for (const side of [ 'left', 'right' ]) {
      const pool = await element(page, side, 'Participant_Shop').boundingBox();
      expect(pool.height).toBeGreaterThan(pool.width);

      // a horizontal pool writes its name rotated along its left edge, a vertical one upright across its top
      const label = element(page, side, 'Participant_Shop').locator('.djs-visual text');
      await expect(label).not.toHaveAttribute('transform', /./);
    }
  });

  test('vertical pools have the same changes as horizontal ones', async ({ page }) => {
    await openCollaboration(page, vertical(COLLAB_CURRENT), vertical(COLLAB_REVISION));

    expect((await changeListIds(page)).sort()).toEqual([
      'C_F2', 'C_F3', 'End_Customer', 'MF_Confirm', 'Participant_Shop', 'S_F2', 'S_F3', 'Task_Pack', 'Task_Wait'
    ]);
    await expect(page.locator('#change-list li[data-change-id="Task_Pack"] .attrs')).toHaveText('lane: "Warehouse" → "Sales"');
  });
});
