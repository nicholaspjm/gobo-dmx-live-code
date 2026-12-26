/**
 * Just enough XML to read a fixture file.
 *
 * QLC+ and GDTF files are plain elements, attributes and text. DOMParser would
 * do for the browser, but the script that builds the bundled library runs in
 * Node, which has none, and both have to read a file the same way.
 */

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  /** The text directly inside this element, entities resolved. */
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'",
};

function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (whole, code: string) => {
    if (code[0] !== '#') return Object.hasOwn(ENTITIES, code) ? ENTITIES[code] : whole;
    const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  });
}

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=>/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** The root element. Throws when the text is not XML. */
export function parseXml(source: string): XmlNode {
  const top: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const open: XmlNode[] = [top];
  TOKEN.lastIndex = 0;
  let at = source.charCodeAt(0) === 0xfeff ? 1 : 0;
  TOKEN.lastIndex = at;
  for (let m = TOKEN.exec(source); m !== null; m = TOKEN.exec(source)) {
    if (m.index !== at) throw new Error('not a valid XML file');
    at = TOKEN.lastIndex;
    const [, cdata, close, name, attrs, selfClosing, text] = m;
    const here = open[open.length - 1];
    if (cdata !== undefined) here.text += cdata;
    else if (text !== undefined) here.text += unescapeXml(text);
    else if (close !== undefined) {
      if (open.length < 2 || here.name !== close) throw new Error('not a valid XML file');
      open.pop();
    } else if (name !== undefined) {
      const node: XmlNode = { name, attrs: {}, children: [], text: '' };
      for (const a of attrs.matchAll(ATTR)) node.attrs[a[1]] = unescapeXml(a[2] ?? a[3] ?? '');
      here.children.push(node);
      if (selfClosing === '') open.push(node);
    }
  }
  if (at !== source.length || open.length !== 1 || top.children.length === 0) {
    throw new Error('not a valid XML file');
  }
  return top.children[0];
}

/** Children called `name`, in order. */
export function childrenOf(node: XmlNode | undefined, name: string): XmlNode[] {
  return node?.children.filter((c) => c.name === name) ?? [];
}

/** The first child called `name`. */
export function childOf(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node?.children.find((c) => c.name === name);
}
