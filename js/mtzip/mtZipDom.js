/** DOM helpers that mimic Python ElementTree usage in MT_Validation. */

export function parseMetasessionXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  const err = doc.querySelector('parsererror');
  if (err) {
    const msg = (err.textContent || 'parse error').replace(/\s+/g, ' ').trim();
    return [null, `XML is not well-formed: ${msg}`];
  }
  let root = doc.documentElement;
  if (!root) return [null, 'Root <metasession> element not found'];
  if (root.tagName !== 'metasession') {
    const nested = doc.getElementsByTagName('metasession')[0];
    if (!nested) return [null, 'Root <metasession> element not found'];
    root = nested;
  }
  return [root, null];
}

export function getAttr(el, name) {
  if (!el || !el.hasAttribute(name)) return null;
  return el.getAttribute(name);
}

export function elemText(el) {
  if (!el) return null;
  let s = '';
  for (const node of el.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) s += node.nodeValue;
    else if (node.nodeType === Node.ELEMENT_NODE) break;
  }
  return s;
}

export function findChild(el, tag) {
  if (!el) return null;
  for (const child of el.children) {
    if (child.tagName === tag) return child;
  }
  return null;
}

export function findallDirect(el, tag) {
  if (!el) return [];
  return [...el.children].filter((child) => child.tagName === tag);
}

export function findallDesc(el, tag) {
  if (!el) return [];
  return [...el.getElementsByTagName(tag)];
}

export function iterAll(el) {
  const out = [el];
  out.push(...el.getElementsByTagName('*'));
  return out;
}

export function childrenOf(el) {
  return [...el.children];
}

export function pyRepr(value) {
  if (value == null) return 'None';
  const s = String(value);
  return `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export function pySetRepr(values) {
  const parts = [...values].map((v) => (v == null ? 'None' : pyRepr(v)));
  return `{${parts.join(', ')}}`;
}
