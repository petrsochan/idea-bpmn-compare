/*
 * Diff of one decision table.
 *
 * Columns and rules are matched by id, never by position, so that a reordered column or a rule that
 * moved does not turn every row into a change. A rule's entry i belongs to input[i] (or output[i]) of
 * its own table, and cells are compared per column id for the same reason. Works on moddle objects or
 * on plain objects of the same shape.
 */

const ORDERED_POLICIES = new Set(['FIRST', 'PRIORITY', 'RULE ORDER', 'OUTPUT ORDER']);

/**
 * Cell text as shown and compared: trimmed, whitespace runs collapsed to one space, so whitespace noise
 * is no change. An empty entry and a lone dash both read as '-'.
 *
 * @param {string | undefined} text
 * @returns {string}
 */
export function normalizeCell(text) {
  return String(text ?? '').trim().replace(/\s+/g, ' ') || '-';
}

/** Header-like text (label, expression, type): collapsed whitespace, empty is null. */
export function normalizeText(text) {
  const normalized = String(text ?? '').trim().replace(/\s+/g, ' ');
  return normalized === '' ? null : normalized;
}

function pair(oldValue, newValue) {
  return { old: oldValue, new: newValue, changed: oldValue !== newValue };
}

/**
 * Merges two id lists into the display order: the new order, with each removed id placed right after the
 * id that preceded it in the old list (which may itself be a removed one).
 */
function mergeOrder(oldIds, newIds) {
  const inNew = new Set(newIds);
  const result = [...newIds];
  oldIds.forEach((id, i) => {
    if (inNew.has(id)) {
      return;
    }
    const anchor = i === 0 ? -1 : result.indexOf(oldIds[i - 1]);
    result.splice(anchor + 1, 0, id);
  });
  return result;
}

/**
 * The ids common to both orders that are not part of a longest common subsequence: the smallest set
 * that has to move for the rest to keep their relative order. Quadratic, which is fine for a table of a
 * few hundred rules.
 */
function movedIds(oldIds, newIds) {
  const inNew = new Set(newIds);
  const inOld = new Set(oldIds);
  const a = oldIds.filter((id) => inNew.has(id));
  const b = newIds.filter((id) => inOld.has(id));
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const lcs = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * width + j] = a[i] === b[j]
        ? lcs[(i + 1) * width + j + 1] + 1
        : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
    }
  }
  const kept = new Set();
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) {
      kept.add(a[i]);
      i++;
      j++;
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      i++;
    } else {
      j++;
    }
  }
  return new Set(a.filter((id) => !kept.has(id)));
}

/** Columns of one kind as `{ id, index, label, expression, typeRef }` keyed by id. */
function readColumns(table, type) {
  const list = (type === 'input' ? table?.input : table?.output) || [];
  const columns = new Map();
  list.forEach((column, index) => {
    const id = column.id ?? `${type}#${index}`;
    columns.set(id, {
      id,
      index,
      label: normalizeText(column.label),
      expression: normalizeText(type === 'input' ? column.inputExpression?.text : column.name),
      typeRef: normalizeText(type === 'input' ? column.inputExpression?.typeRef : column.typeRef)
    });
  });
  return columns;
}

function diffColumns(oldTable, newTable, type) {
  const oldCols = readColumns(oldTable, type);
  const newCols = readColumns(newTable, type);

  return mergeOrder([...oldCols.keys()], [...newCols.keys()]).map((id) => {
    const o = oldCols.get(id);
    const n = newCols.get(id);
    const label = pair(o ? o.label : null, n ? n.label : null);
    const expression = pair(o ? o.expression : null, n ? n.expression : null);
    const typeRef = pair(o ? o.typeRef : null, n ? n.typeRef : null);
    const kind = !o ? 'added' : !n ? 'removed'
      : label.changed || expression.changed || typeRef.changed ? 'changed' : 'unchanged';
    return { id, type, kind, label, expression, typeRef, oldIndex: o?.index, newIndex: n?.index };
  });
}

/** Rules keyed by id; a rule without an id is keyed by its position among the id-less rules. */
function readRules(table) {
  const rules = new Map();
  let idless = 0;
  (table?.rule || []).forEach((rule, index) => {
    const key = rule.id ?? `rule-without-id#${idless++}`;
    rules.set(key, { rule, number: index + 1 });
  });
  return rules;
}

/** The normalized text of entry `index` of a rule; a missing entry reads as '-'. */
function entryText(rule, type, index) {
  const entries = type === 'input' ? rule.inputEntry : rule.outputEntry;
  return normalizeCell(entries?.[index]?.text);
}

/**
 * Compares two decision tables. A null side means the table is absent there.
 *
 * @param {object | null} oldTable dmn:DecisionTable of the old version
 * @param {object | null} newTable dmn:DecisionTable of the new version
 * @returns {{hitPolicy: object, aggregation: object, orderMatters: boolean, columns: object[], rules: object[]}}
 */
export function diffTable(oldTable, newTable) {
  const hit = (table) => (table ? table.hitPolicy || 'UNIQUE' : null);
  const aggregation = (table) => (table ? table.aggregation || null : null);
  const hitPolicy = pair(hit(oldTable), hit(newTable));
  const orderMatters = ORDERED_POLICIES.has(hitPolicy.new ?? hitPolicy.old);

  const columns = [
    ...diffColumns(oldTable, newTable, 'input'),
    ...diffColumns(oldTable, newTable, 'output')
  ];

  const oldRules = readRules(oldTable);
  const newRules = readRules(newTable);
  const moved = movedIds([...oldRules.keys()], [...newRules.keys()]);

  const rules = mergeOrder([...oldRules.keys()], [...newRules.keys()]).map((id) => {
    const o = oldRules.get(id);
    const n = newRules.get(id);
    const kinds = new Set();
    if (!o) {
      kinds.add('added');
    } else if (!n) {
      kinds.add('removed');
    }

    const cells = new Map();
    for (const column of columns) {
      const oldText = o && column.oldIndex !== undefined ? entryText(o.rule, column.type, column.oldIndex) : null;
      const newText = n && column.newIndex !== undefined ? entryText(n.rule, column.type, column.newIndex) : null;
      const cell = pair(oldText, newText);
      cells.set(column.id, cell);
      // Only columns both versions have make a rule changed; an added or removed column is one change of its own.
      if (o && n && column.kind !== 'added' && column.kind !== 'removed' && cell.changed) {
        kinds.add('changed');
      }
    }

    const annotation = pair(
      o ? normalizeText(o.rule.description) : null,
      n ? normalizeText(n.rule.description) : null
    );
    if (o && n && annotation.changed) {
      kinds.add('changed');
    }
    if (moved.has(id)) {
      kinds.add('layout');
    }

    return {
      id,
      number: n ? n.number : null,
      oldNumber: o ? o.number : null,
      kinds,
      cells,
      annotation
    };
  });

  return {
    hitPolicy,
    aggregation: pair(aggregation(oldTable), aggregation(newTable)),
    orderMatters,
    columns: columns.map(({ oldIndex, newIndex, ...column }) => column),
    rules
  };
}
