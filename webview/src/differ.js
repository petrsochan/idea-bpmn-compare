import { Differ } from 'bpmn-js-differ';
import { DiffPatcher } from 'diffpatch';

/*
 * bpmn-js-differ, with arrays of elements matched by id in linear time.
 *
 * The differ compares arrays with a longest common subsequence: a table of every item of one array
 * against every item of the other. For a process with a few thousand flow elements that is millions of
 * cells – seconds, and with 3 000 tasks more memory than the page has. Arrays whose items all carry
 * distinct ids need no subsequence: an item is in both arrays or it is not. Positions only tell
 * whether an item moved within the array, which bpmn-js-differ's change handler ignores, so the changes
 * come out the same. Anything else – values, items without ids, repeated ids – goes to the original filter.
 *
 * `createDiff` repeats bpmn-js-differ's (MIT, Copyright (c) 2024-present Camunda Services GmbH):
 * the same options and the same two moddle filters, copied as they are, as the library does not export
 * them. `diffpatch` is the library bpmn-js-differ bundles, in the version it depends on.
 */

class FastDiffer extends Differ {

  createDiff(a, b) {
    const diffpatcher = new DiffPatcher({
      objectHash: (obj) => obj.id || JSON.stringify(obj),
      propertyFilter: (name) => name !== '$instanceOf'
    });

    diffpatcher.processor.pipe('diff').after('trivial', moddleFilter);
    diffpatcher.processor.pipe('diff').after('objects', moddleDiffFilter);
    diffpatcher.processor.pipe('diff').before('arrays', arraysByIdDiffFilter);

    return diffpatcher.diff(a, b);
  }
}

/** Like bpmn-js-differ's `diff`: the changes from `a` (old) to `b` (new). */
export function diff(a, b, handler) {
  return new FastDiffer().diff(a, b, handler);
}

/**
 * The hashes of the items, or null when an item is not an object or two items share a hash – then
 * only a subsequence can say which items correspond.
 */
function distinctHashes(items, objectHash) {
  const hashes = new Map();

  for (let index = 0; index < items.length; index++) {
    const item = items[index];

    if (!item || typeof item !== 'object') {
      return null;
    }

    const hash = objectHash(item);

    if (hashes.has(hash)) {
      return null;
    }

    hashes.set(hash, index);
  }

  return hashes;
}

/**
 * The array diff of items with distinct ids: items only in the left array are removed, items only in the
 * right one added, and items in both are diffed with each other, under their index in the right array –
 * where the original filter puts them, whether it saw them moved or not.
 */
export function arraysByIdDiffFilter(context) {
  if (!context.leftIsArray) {
    return;
  }

  const objectHash = context.options && context.options.objectHash;

  if (!objectHash) {
    return;
  }

  let left, right;

  try {
    left = distinctHashes(context.left, objectHash);
    right = left && distinctHashes(context.right, objectHash);
  } catch (err) {

    // an item that cannot be hashed (JSON.stringify of a cycle): the original filter decides
    return;
  }

  if (!left || !right) {
    return;
  }

  const result = { _t: 'a' };
  let changed = false;

  for (const [ hash, index ] of left) {
    if (!right.has(hash)) {
      result['_' + index] = [ context.left[index], 0, 0 ];
      changed = true;
    }
  }

  for (const [ hash, index ] of right) {
    const leftIndex = left.get(hash);

    if (leftIndex === undefined) {
      result[index] = [ context.right[index] ];
      changed = true;
    } else {
      context.push(new context.constructor(context.left[leftIndex], context.right[index]), index);
    }
  }

  context.setResult(changed ? result : undefined).exit();
}

arraysByIdDiffFilter.filterName = 'arraysById';

// ---- copied from bpmn-js-differ 4.0.0 (MIT), see above ----------------------------------------------------

function moddleFilter(context) {
  if (context.left && context.left.$instanceOf) {
    context.leftType = 'moddle';
  }

  if (context.right && context.right.$instanceOf) {
    context.rightType = 'moddle';
  }
}

moddleFilter.filterName = 'moddle';

function moddleDiffFilter(context) {
  if (context.leftIsArray || context.leftType !== 'moddle') {
    return;
  }

  const DiffContext = context.constructor;
  const leftProperties = getModdleProperties(context.left);

  let property;
  let child;

  const propertyFilter = context.options.propertyFilter;

  if (context.left.$type !== context.right.$type) {
    child = new DiffContext(context.left.$type, context.right.$type);
    context.push(child, '$type');
  }

  for (property of leftProperties) {
    const { name, isVirtual, isMany, isReference } = property;

    if (isVirtual || (isMany && isReference)) {
      continue;
    }

    if (propertyFilter && !propertyFilter(name, context)) {
      continue;
    }

    child = new DiffContext(unref(context.left, name), unref(context.right, name));
    context.push(child, name);
  }

  const rightProperties = getModdleProperties(context.right);

  for (property of rightProperties) {
    const { name, isVirtual, isMany, isReference } = property;

    if (isVirtual || (isMany && isReference)) {
      continue;
    }

    if (propertyFilter && !propertyFilter(name, context)) {
      continue;
    }

    if (typeof context.left[name] === 'undefined') {
      child = new DiffContext(undefined, unref(context.right, name));
      context.push(child, name);
    }
  }

  if (!context.children || context.children.length === 0) {
    context.setResult(undefined).exit();
    return;
  }

  context.exit();
}

moddleDiffFilter.filterName = 'moddleDiff';

function unref(moddleElement, propertyName) {
  const { isGeneric, idProperty, propertiesByName } = moddleElement.$descriptor;
  const value = moddleElement[propertyName];

  if (isGeneric) {
    return value;
  }

  const property = propertiesByName[propertyName];

  if (property && !property.isMany && property.isReference) {
    return value && idProperty && `#ref:${value.get(idProperty.name)}`;
  }

  return value;
}

function createGenericProperties(genericModdleElement) {
  return Object.keys(genericModdleElement).flatMap((key) => (key !== '$type' ? { name: key } : []));
}

function getModdleProperties(moddleElement) {
  const { properties, isGeneric } = moddleElement.$descriptor;

  return isGeneric ? createGenericProperties(moddleElement) : properties;
}
