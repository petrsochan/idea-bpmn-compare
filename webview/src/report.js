import { BpmnModdle } from 'bpmn-moddle';
import { diff } from './differ.js';

import { toChangeList } from './changes.js';
import { compareDmn, dmnSteps } from './dmn/compare.js';
import { parseDmn } from './dmn/load.js';
import { changesToMarkdown, dmnToMarkdown } from './export.js';
import { elementsById } from './history.js';
import { dropMinorLayoutChanges } from './layout.js';

/*
 * The changes of diagram files as Markdown, outside of the IDE - for a pull request. The same pipeline as the
 * view: the differ with the layout tolerance and the Camunda / Zeebe extensions for BPMN, the DMN view's
 * comparison for DMN, and the export of the view's change list. No DOM; tested in ../test/report.test.js.
 */

/** The comment marker by which a report posted to a pull request is found and replaced. */
export const REPORT_MARKER = '<!-- bpmn-compare-report -->';

/** `bpmn`, `dmn` or null, by the file name - as the plugin tells them apart. */
export function kindOfPath(path) {
  const name = path.toLowerCase();

  if (/\.(bpmn|bpmn2|bpmn20\.xml)$/.test(name)) {
    return 'bpmn';
  }

  return /\.(dmn|dmn11\.xml)$/.test(name) ? 'dmn' : null;
}

/**
 * What one file's change did, as Markdown.
 *
 * @param {{ path: string, oldXml: string|null, newXml: string|null, oldLabel: string, newLabel: string }} file
 *   null XML is a side where the file does not exist
 * @returns {Promise<{ path: string, count: number, unit: string, markdown: string, error?: string }>} `count`
 *   is the number of changed `unit`s: elements for BPMN, decisions (and other DRG elements) for DMN
 */
export async function fileReport({ path, oldXml, newXml, oldLabel, newLabel }) {
  const labels = { left: newLabel, right: oldLabel };

  try {
    if (kindOfPath(path) === 'dmn') {
      const [ oldDefs, newDefs ] = await Promise.all([ dmnDefs(oldXml), dmnDefs(newXml) ]);
      const changes = compareDmn(oldDefs, newDefs);

      const changed = new Set(dmnSteps(changes).map((step) => step.decisionId));

      return { path, count: changed.size, unit: 'decision', markdown: dmnToMarkdown(changes, labels) };
    }

    const moddle = new BpmnModdle();
    const [ oldDefs, newDefs ] = await Promise.all([ bpmnDefs(moddle, oldXml), bpmnDefs(moddle, newXml) ]);
    const changes = bpmnChanges(oldDefs, newDefs);

    return { path, count: changes.length, unit: 'element', markdown: changesToMarkdown(changes, labels) };
  } catch (err) {
    const error = err && err.message || String(err);

    return { path, count: 0, unit: 'element', markdown: 'Cannot compare: ' + error, error };
  }
}

/**
 * The report of several files, for a pull request comment: a line per file with its number of changes, the details
 * of each folded below it.
 *
 * @param {Array<{ path: string, count: number, unit: string, markdown: string, error?: string }>} reports
 */
export function combinedReport(reports, { title = 'Diagram changes' } = {}) {
  const lines = [ REPORT_MARKER, '## ' + title, '' ];

  if (!reports.length) {
    lines.push('No BPMN or DMN file changed.');

    return lines.join('\n');
  }

  for (const report of reports) {
    const what = report.error ? 'cannot be compared'
      : report.count + ' ' + report.unit + (report.count === 1 ? '' : 's') + ' changed';

    lines.push('<details><summary><code>' + escapeHtml(report.path) + '</code> – ' + what + '</summary>', '');
    lines.push(demoteHeadings(report.markdown), '', '</details>', '');
  }

  lines.push('<sub>Compared like the <a href="https://github.com/petrsochan/idea-bpmn-compare">BPMN Compare</a> '
    + 'IntelliJ plugin compares them.</sub>');

  return lines.join('\n');
}

function bpmnChanges(oldDefs, newDefs) {
  if (oldDefs && newDefs) {
    return toChangeList(dropMinorLayoutChanges(diff(oldDefs, newDefs), oldDefs, newDefs),
      elementsById(newDefs), elementsById(oldDefs));
  }

  // a file added or deleted: everything in it is added or removed, as in the view
  const present = newDefs || oldDefs;
  const elements = elementsById(present);
  const changes = { _added: {}, _removed: {}, _changed: {}, _layoutChanged: {} };

  changes[newDefs ? '_added' : '_removed'] = elements;

  return toChangeList(changes, newDefs ? elements : {}, newDefs ? {} : elements);
}

async function bpmnDefs(moddle, xml) {
  if (xml == null) {
    return null;
  }

  const { rootElement, warnings } = await moddle.fromXML(xml);

  if (!rootElement) {
    throw new Error(warnings && warnings[0] && warnings[0].message || 'not a BPMN file');
  }

  return rootElement;
}

async function dmnDefs(xml) {
  return xml == null ? null : (await parseDmn(xml)).definitions;
}

/** The file's own headings one level down, below the file's summary line. */
function demoteHeadings(markdown) {
  return markdown.replace(/^(#{2,5}) /gm, '#$1 ');
}

function escapeHtml(text) {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
