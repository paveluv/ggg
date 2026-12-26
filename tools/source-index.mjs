// Start and end events come from read-any, including individual atoms.
// Two equal symbols are one compiler pointer but two reader occurrences.
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

export function indexSources(read, bytes, query) {
  const documents = new Map(), readers = new Map(), forms = new Map();
  const stack = [];
  const path = resolve(query.file ?? query.root);
  let selected, malformed;
  const imports = {
    source(reader, name, text) {
      const file = read(name), data = Buffer.from(bytes(text));
      const revision = createHash('sha256').update(data).digest('hex');
      const doc = { file, revision, data, roots: [], lines: new Map() };
      readers.set(reader, doc);
      documents.set(resolve(file), doc);
      doc.requested = resolve(file) === path;
    },
    open(reader, start, line) {
      const doc = readers.get(reader);
      // Suggestion searches also use the reader. Only load-source!
      // registers module and dependency readers for this request.
      if (!doc) return;
      const parent = stack.at(-1);
      const children = parent ? parent.children : doc.roots;
      const item = { doc, line, start, parent, children: [] };
      children.push(item);
      stack.push(item);
      if (!doc.lines.has(line)) doc.lines.set(line, [item]);
      else if (!parent) doc.lines.get(line).push(item);
    },
    close(id, end) {
      const item = stack.pop();
      if (!item) return;
      item.id = id;
      item.end = end;
      if (id) forms.set(id, forms.has(id) ? null : item);
      // Children close before their enclosing form.
      if (!selected && item.doc.requested &&
          item.start <= query.byte && query.byte < end) {
        selected = item;
      }
    },
    // Rewritten checked forms keep the occurrence of the original list.
    lowered(original, id) {
      const item = forms.get(original);
      if (id && item) forms.set(id, item);
    },
    bad(reader, at) {
      const doc = readers.get(reader);
      if (!doc) return;
      const start = Math.min(at, doc.data.length);
      let end = Math.min(start + 1, doc.data.length);
      while ((doc.data[end] & 192) === 128) end++;
      malformed = { doc, start, end };
    },
  };
  function location(item) {
    if (!item || item.end === undefined) return null;
    return { file: item.doc.file, range: [item.start, item.end] };
  }
  function syntax(item) {
    const where = location(item);
    if (!where) return null;
    const source = item.doc.data.toString('utf8', item.start, item.end);
    return { ...where, source };
  }
  function atLine(file, line, name) {
    const items = file && documents.get(resolve(file))?.lines.get(line);
    if (!items?.length) return;
    if (name && items.length > 1) {
      for (const root of items) {
        const header = root.children.find(c => c.children.length) ??
                       root.children[1];
        const id = header?.children[0] ?? header;
        if (syntax(id)?.source === name) return root;
      }
    }
    return items[0];
  }
  function contains(item) {
    return item && selected && item.doc === selected.doc &&
      item.start <= selected.start && selected.end <= item.end;
  }
  return {
    imports, contains, location, syntax, atLine, forms,
    locate: id => syntax(forms.get(id)),
    target: () => selected, bad: () => malformed,
    data: file => documents.get(resolve(file))?.data,
    revisions: () => Array.from(documents.values(),
      ({ file, revision }) => ({ file, revision })),
  };
}
