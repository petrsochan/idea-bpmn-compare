/*
 * Large generated diagrams for measuring the view: one process with `n` tasks in rows of 20, each
 * connected to the next by a sequence flow. The changed version renames every 20th task, moves every 25th
 * by 40 px, removes every 50th (with its flows) and adds a task for every 50.
 */

const PER_ROW = 20;

function header() {
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" '
    + 'xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" '
    + 'xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Definitions_Large" targetNamespace="http://bpmn.io/schema/bpmn">\n';
}

function position(i) {
  return { x: 100 + (i % PER_ROW) * 160, y: 100 + Math.floor(i / PER_ROW) * 140 };
}

/**
 * @param {number} n number of tasks
 * @param {{ changed?: boolean }} [options] `changed` for the changed version
 */
export function generate(n, { changed = false } = {}) {
  const removed = (i) => changed && i % 50 === 7;
  const tasks = [];

  for (let i = 0; i < n; i++) {
    if (removed(i)) {
      continue;
    }

    const { x, y } = position(i);
    const renamed = changed && i % 20 === 0;
    const moved = changed && i % 25 === 0;

    tasks.push({ id: 'Task_' + i, name: (renamed ? 'Renamed task ' : 'Task ') + i, x: x + (moved ? 40 : 0), y, i });
  }

  if (changed) {
    for (let j = 0; j < Math.floor(n / 50); j++) {
      const { x, y } = position(n + j);
      tasks.push({ id: 'Added_' + j, name: 'Added ' + j, x, y, i: -1 });
    }
  }

  const byIndex = new Map(tasks.filter((t) => t.i >= 0).map((t) => [ t.i, t ]));
  const flows = [];

  for (let i = 0; i + 1 < n; i++) {
    const a = byIndex.get(i), b = byIndex.get(i + 1);

    if (a && b) {
      flows.push({ id: 'Flow_' + i, a, b });
    }
  }

  let xml = header() + '  <bpmn:process id="Process_Large" isExecutable="true">\n';

  for (const t of tasks) {
    xml += '    <bpmn:task id="' + t.id + '" name="' + t.name + '" />\n';
  }

  for (const f of flows) {
    xml += '    <bpmn:sequenceFlow id="' + f.id + '" sourceRef="' + f.a.id + '" targetRef="' + f.b.id + '" />\n';
  }

  xml += '  </bpmn:process>\n  <bpmndi:BPMNDiagram id="Diagram_Large">\n    <bpmndi:BPMNPlane id="Plane_Large" bpmnElement="Process_Large">\n';

  for (const t of tasks) {
    xml += '      <bpmndi:BPMNShape id="' + t.id + '_di" bpmnElement="' + t.id + '"><dc:Bounds x="' + t.x + '" y="' + t.y
      + '" width="100" height="80" /></bpmndi:BPMNShape>\n';
  }

  for (const f of flows) {
    xml += '      <bpmndi:BPMNEdge id="' + f.id + '_di" bpmnElement="' + f.id + '"><di:waypoint x="' + (f.a.x + 100) + '" y="'
      + (f.a.y + 40) + '" /><di:waypoint x="' + f.b.x + '" y="' + (f.b.y + 40) + '" /></bpmndi:BPMNEdge>\n';
  }

  return xml + '    </bpmndi:BPMNPlane>\n  </bpmndi:BPMNDiagram>\n</bpmn:definitions>\n';
}
