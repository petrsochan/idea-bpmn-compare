import { DmnModdle } from 'dmn-moddle';
import { migrateDiagram } from '@bpmn-io/dmn-migrate';

const NS_11 = 'http://www.omg.org/spec/DMN/20151101/dmn.xsd';
const NS_12 = 'http://www.omg.org/spec/DMN/20180521/MODEL/';
const NS_13 = 'https://www.omg.org/spec/DMN/20191111/MODEL/';

/**
 * Reads the namespace of the root element, whether it is bound as the default
 * namespace or through a prefix (`<dmn:definitions xmlns:dmn="...">`). A regex
 * is enough here and keeps a version we cannot handle from reaching the
 * parser. Returns undefined when there is no complete root start tag, so the
 * parser reports the malformed input itself, and 'none' when the root has no
 * namespace at all.
 */
function rootNamespace(xml) {
  const body = xml.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?[\s\S]*?\?>/g, '');
  const tag = /<(?:([\w.-]+):)?[\w.-]+(?=[\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(body);
  if (!tag) {
    return undefined;
  }
  const attr = tag[1] ? `xmlns:${tag[1]}` : 'xmlns';
  const ns = new RegExp(String.raw`\s${attr}\s*=\s*(["'])(.*?)\1`).exec(tag[0]);
  return ns ? ns[2] : 'none';
}

/**
 * Parses DMN XML into a moddle tree. DMN 1.1 and 1.2 are migrated to 1.3
 * first, so the rest of the comparison only ever deals with one model.
 *
 * @param {string} xml
 * @returns {Promise<{definitions: object, warnings: object[], migratedFrom: '1.1' | '1.2' | null}>}
 */
export async function parseDmn(xml) {
  const ns = rootNamespace(xml);
  let migratedFrom = null;

  if (ns === NS_11 || ns === NS_12) {
    migratedFrom = ns === NS_11 ? '1.1' : '1.2';
    xml = await migrateDiagram(xml);
  } else if (ns !== undefined && ns !== NS_13) {
    throw new Error(`Unsupported DMN version (namespace ${ns})`);
  }

  const { rootElement, warnings } = await new DmnModdle().fromXML(xml, 'dmn:Definitions');
  return { definitions: rootElement, warnings, migratedFrom };
}
