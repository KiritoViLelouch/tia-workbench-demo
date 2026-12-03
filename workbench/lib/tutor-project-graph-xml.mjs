// Small non-resolving XML reader for bounded offline Siemens export projections.
export const XML_LIMITS = Object.freeze({ xmlDepth:48, xmlElementsPerFile:12000, xmlAttributesPerElement:64 });
const NAME = '[A-Za-z_][A-Za-z0-9_.:-]*';
const tagName = new RegExp(NAME, 'y');
const attribute = new RegExp(`(${NAME})\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'y');
const XML_CHAR = cp => cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || (cp >= 0x10000 && cp <= 0x10ffff);
const chars = Object.freeze({ amp:'&', lt:'<', gt:'>', quot:'"', apos:"'" });
const error = code => { throw new Error(code); };
function unescapeXml(s) {
 return s.replace(/&(?:([^&;\s<]{1,24});)?/g, (_, key) => {
  if (Object.hasOwn(chars, key)) return chars[key];
  if (key && /^(?:#[0-9]{1,7}|#x[0-9a-fA-F]{1,6})$/.test(key)) {
   const value = key[1] === 'x' ? parseInt(key.slice(2), 16) : Number(key.slice(1));
   if (XML_CHAR(value)) return String.fromCodePoint(value);
  }
  error('xml_entity_not_allowed');
 });
}
export function parseEvidenceXml(input) {
 const s = input.replace(/^\uFEFF/, '');
 for (const c of s) if (!XML_CHAR(c.codePointAt(0))) error('malformed_xml');
 const doc = { kids:[], ns:'' }, stack = [doc];
 let i = 0, elements = 0;
 while (i < s.length) {
  const current = stack.at(-1);
  if (s[i] !== '<') {
   let end = s.indexOf('<', i); if (end < 0) end = s.length;
   const text = s.slice(i,end);
   if (text.includes(']]>') || (current === doc && text.trim())) error('malformed_xml');
   if (current !== doc) current.text += unescapeXml(text);
   i = end; continue;
  }
  if (s.startsWith('<!--',i)) {
   const end = s.indexOf('--',i+4);
   if (end < 0 || s.slice(end,end+3) !== '-->') error('malformed_xml');
   i = end + 3; continue;
  }
  if (s.startsWith('<![CDATA[',i)) {
   const end = s.indexOf(']]>',i+9);
   if (end < 0 || current === doc) error('malformed_xml');
   current.text += s.slice(i+9,end);
   i = end+3; continue;
  }
  if (s.startsWith('<?',i)) {
   const end = s.indexOf('?>',i+2);
   if (i !== 0 || end < 0 || end > 512 || !/^<\?xml\s+version\s*=\s*(?:"1\.0"|'1\.0')(?:\s+encoding\s*=\s*(?:"[Uu][Tt][Ff]-8"|'[Uu][Tt][Ff]-8'))?(?:\s+standalone\s*=\s*(?:"(?:yes|no)"|'(?:yes|no)'))?\s*\?>$/.test(s.slice(i, end+2))) error('xml_pi_not_allowed');
   i = end+2; continue;
  }
  if (s.startsWith('<!',i)) error('xml_declaration_not_allowed');
  const closing = s[i+1] === '/';
  tagName.lastIndex = i+(closing?2:1);
  const match = tagName.exec(s); if (!match) error('malformed_xml');
  const name = match[0]; i = tagName.lastIndex;
  const attrs = Object.create(null); let j = 0;
  const space = () => { const initial=i; while (/[ \t\r\n]/.test(s[i] ?? '')) i++; return i !== initial; };
  if (closing) {
   space();
   if (current.name !== name || s[i] !== '>') error('malformed_xml');
   stack.pop(); i++; continue;
  }
  for (;;) {
   const separated = space();
   if (s[i] === '>' || s.startsWith('/>',i)) break;
   if (!separated) error('malformed_xml');
   attribute.lastIndex = i;
   const a = attribute.exec(s);
   if (!a || Object.hasOwn(attrs,a[1]) || (a[2] ?? a[3]).includes('<')) error('malformed_xml');
   if (++j > XML_LIMITS.xmlAttributesPerElement) error('xml_attribute_limit');
   attrs[a[1]] = unescapeXml(a[2] ?? a[3]); i = attribute.lastIndex;
  }
  if ((current === doc && doc.kids.length) || (name.match(/:/g)?.length ?? 0) > 1) error('malformed_xml');
  if (++elements > XML_LIMITS.xmlElementsPerFile || stack.length > XML_LIMITS.xmlDepth) error('xml_structure_limit');
  const ns=attrs.xmlns ?? current.ns;
  if (ns==='http://www.w3.org/2001/XInclude' || name.endsWith(':include') || Object.keys(attrs).some(k=>/(?:^|:)(?:schemaLocation|noNamespaceSchemaLocation)$/.test(k))) error('xml_external_reference');
  const node = { name, a:attrs, ns, kids:[], text:'' };
  current.kids.push(node);
  if (s[i] === '>') { stack.push(node); i++; } else i += 2;
 }
 if (stack.length !== 1 || doc.kids.length !== 1) error('malformed_xml');
 return doc.kids[0];
}
export const children = (n,name,ns=n?.ns) => n?.kids.filter(x => x.name === name && x.ns === ns) ?? [];
export const child = (...args) => { const list = children(...args); return list.length === 1 ? list[0] : undefined; };
export const field = (n,name) => { const item = child(n,name); return item && !item.kids.length ? item.text.trim() : undefined; };
