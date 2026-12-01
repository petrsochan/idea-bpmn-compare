import { sendToHost } from './host.js';
import { setTip } from './tooltips.js';

/*
 * "Take all" beside the count of the one-sided changes the result has not taken: asks the IDE to run the text
 * merge's own Apply All Non-Conflicting Changes, so the text merge counts them as processed too. Offered only in a
 * merge whose host said it can (`canTakeAll`), and only while something is not taken.
 */

let available = false;

const button = document.getElementById('take-all');

setTip(button, 'Apply all non-conflicting changes in the text merge – the changes only one side made');
button.addEventListener('click', () => sendToHost({ command: 'takeAllNotTaken' }));

/** Whether the host of the merge shown can apply the changes; false outside a merge. */
export function setTakeAllAvailable(value) {
  available = !!value;
  showTakeAll(0);
}

/** Shows the button while the result has not taken `notTaken` one-sided changes. */
export function showTakeAll(notTaken) {
  button.hidden = !(available && notTaken > 0);
}
