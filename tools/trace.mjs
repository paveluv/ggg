// Observation identities never leave this request. Use actual expansions
// and encoder events. No second parser or instruction cost model.
export function trace(index, read, query) {
  const { location, syntax, forms, atLine, contains } = index;
  const stack = [], errors = [], matches = [];
  const binders = new Map(), scopes = new Map();
  const layouts = new Map();
  let root, reason, rule, replacement, edit, other, layout;
  const proofs = new Map(), functions = new Map(), order = new Map();
  const nodes = new Map(), instructions = new Map();
  const elements = new Map(), limits = new Map();
  const explaining = query.command === 'explain';
  let last, frame, blame, mismatch, active, ordinal = 1, kept = 0;

  function occurrence(id) {
    if (forms.get(id)) return forms.get(id);
    // Repeated atoms belong to a particular operand. A generated
    // prelude template can introduce frames between operand and call.
    for (let i = stack.length - 1; i >= 0; i--) {
      const outer = stack[i];
      if (!outer.item) continue;
      const args = outer.item.children;
      for (let j = outer.next; j < args.length; j++) {
        if (args[j].id === id) {
          outer.next = j + 1;
          return args[j];
        }
      }
    }
    return root?.children.find(c => c.id === id);
  }
  function current() {
    return stack.findLast(f => f.item)?.item;
  }
  function expansion() {
    return stack.flatMap(f => f.call ? [f.call] : []);
  }
  function call(kind, name, file, line) {
    const f = stack.at(-1);
    if (!f) return;
    const path = read(file);
    f.call = {
      kind, name: read(name), call: location(current()),
      definition: location(atLine(path, line, read(name))) ??
        { file: path, line },
    };
    if (f.match) f.match.expansion = expansion();
  }
  function context(form) {
    stack.length = 0;
    root = forms.get(form);
    reason = rule = replacement = other = layout = undefined;
    last = active = blame = mismatch = undefined;
  }
  function diagnostic(at, text, path, line, form) {
    const file = read(path);
    const message = read(text);
    const related = [];
    const trace = expansion();
    const site = current() ?? (file || form ? last?.item : null);
    const item = index.bad() ?? blame ?? site ?? forms.get(form) ??
      atLine(file, line);
    for (const step of trace) {
      related.push({ ...step.definition, reason: step.kind + ' definition' });
    }
    if (reason) related.push({ ...reason, reason: 'refined here' });
    if (layout) related.push({ ...layout, reason: 'layout definition' });
    // When inlining a dependency, a nested macro may point inside the
    // library. Keep the caller as primary and both definitions related.
    const where = file && item?.doc.file !== file
      ? trace.findLast(step => step.call?.file === file)?.call ??
        location(atLine(file, line))
      : location(item);
    const code = rule ?? (mismatch ? 'S1001' : blame ? 'name' : 'compiler');
    if (code === 'name' && where && blame && !trace.length && replacement) {
      edit = { ...where, replacement };
    }
    if (at >= 0) kept++;
    errors.push({
      at: at < 0 ? Infinity : at,
      kind: 'diagnostic', severity: 'error', code,
      file: where?.file ?? file, line, range: where?.range ?? [0, 0],
      message, ...mismatch, related, expansion: trace, edits: [],
      ...(code === 'S4002' && other && viewMismatch(related)),
    });
    context();
  }

  // A proof can be shared at a join or inherited by a loop. Traverse the
  // graph only for the requested expression or diagnostic.
  function origins(id, explicit) {
    const seen = new Set(), todo = [id], result = [];
    while (todo.length) {
      const key = todo.pop();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const proof = proofs.get(key);
      if (proof?.inputs) todo.push(...proof.inputs);
      if (proof?.origin) {
        const site = syntax(proof.origin);
        result.push(site);
        if (explicit && !limits.has(proof.test)) explicit.push(site);
      }
    }
    return result;
  }
  function viewMismatch(related) {
    for (const proof of origins(other.fact)) {
      related.push({ ...proof, reason:
        'This proof covers another view. The lengths are independent.' });
    }
    const { index, view, optional } = other;
    return {
      required: `${index} <u len(${view})`,
      repairs: [
        { action: 'Test both lengths before entering no-checks.',
          consequence: 'Skip the pair if either element is missing.' },
        { action: 'Keep the first test. Move the ' +
                  (optional ? 'if-some' : 'lookup') +
                  ' outside no-checks within that branch.',
          consequence: optional
            ? 'Take the missing case if the second element is absent.'
            : 'Trap if the second element is missing.' },
      ],
    };
  }
  function attach(id, match) {
    if (id && match) instructions.set(id, match);
  }
  const imports = {
    context, error: diagnostic,
    scope(fn, file, line, name) {
      root = atLine(read(file), line, read(name));
      if (explaining && root) scopes.set(fn, root);
    },
    // Layout identity works across imports and same-line declarations.
    // A generated definition belongs to the enclosing macro use.
    layout(id, form) { layouts.set(id, location(forms.get(form) ?? root)); },
    row(id) { layout = layouts.get(id); },
    rule(code) { rule = read(code); },
    rejected(id) { blame = forms.get(id) ?? occurrence(id); },
    other(fact, index, view, optional) {
      other = { fact, index: read(index), view: read(view), optional };
    },
    guard(id, parent, op, name, capacity, limit, start, dynamic, miss) {
      if (!explaining) return;
      op = read(op);
      limits.set(id, {
        id, parent: limits.get(parent), op, limit,
        ambiguous: limits.has(id),
        pending: Boolean(dynamic) && op === 'slice-at?',
        root: checkedRoot(read(name), capacity),
        start: Boolean(start), dynamic: Boolean(dynamic), miss: Boolean(miss),
      });
    },
    predicate(id, test) {
      const source = limits.get(id);
      if (source) limits.set(test, { ...source });
    },
    reuse(id, test, fact) {
      // The element's cost belongs to the individual match. The
      // constructor reports a test if any of its matches needs it.
      const match = limits.get(test);
      const source = limits.get(id);
      if (!source || source.ambiguous) return;
      const result = { proof: fact, dynamic: !fact, pending: false };
      if (match) Object.assign(match, result);
      if (!match || source.pending || !fact) Object.assign(source, result);
    },
    element(id, name, capacity, source, walk, store) {
      if (!explaining) return;
      const root = checkedRoot(read(name), capacity);
      elements.set(id, { root, source: limits.get(source), walk, store });
    },
    match(binding, id) {
      const header = current()?.children[1];
      const constraint = header?.children.find(c => c.id === id);
      binders.set(binding, location(constraint ?? current()));
    },
    readonly(binding) {
      reason = binders.get(binding);
      rule = 'S1001';
    },
    suggest(id, name) {
      if (blame?.id === id) replacement = read(name);
    },
    describing: () => Number(query.command === 'describe'),
    name(id) {
      const item = current();
      if (item?.id === id) blame = item;
      else blame = item?.children.find(c => c.id === id) ??
        item ?? forms.get(id);
    },
    types(want, got) {
      mismatch = { expected: read(want), actual: read(got) };
    },
    macro(id, name, file, line) { call('macro', name, file, line); },
    inline(name, file, line) { call('inline', name, file, line); },
    enter(id, fn, erased) {
      const item = occurrence(id);
      const f = { id, item, next: 1, parent: active, erased };
      stack.push(f);
      if (!explaining || !contains(item)) return 0;
      const match = {
        fn, item, erased: Boolean(erased), expansion: expansion(),
        element: elements.get(id),
        facts: [], writes: new Set(), emitted: [], used: new Set(),
      };
      matches.push(match);
      active = f.match = match;
      return 1;
    },
    leave(id, node) {
      // An inliner retry can abandon a subtree before its return events.
      let f;
      do { f = stack.pop(); } while (f && f.id !== id);
      last = f;
      active = f?.parent;
      frame = f?.match;
      if (!frame) return 0;
      nodes.set(node, frame);
      return 1;
    },
    value(type, lit, whole, bits, first, last) {
      frame.type = read(type);
      if (lit) {
        const value = whole ? bits.toString() :
          String(new Float64Array(new BigInt64Array([bits]).buffer)[0]);
        frame.literal = value;
      }
      for (const i of [first, last]) {
        if (!instructions.has(i)) attach(i, frame);
      }
    },
    choice(kind, take) {
      if (!active) return;
      const match = stack.at(-1)?.match;
      // The prelude expands all static-when statements into one arm.
      // Its generated static-if has no reader occurrence of its own.
      if (match || (active.expansion.at(-1)?.name === 'static-when' &&
                    !active.choice && read(kind) === 'static')) {
        active.choice = { kind: read(kind), arm: take };
      }
    },
    test(fact, test) {
      if (test) {
        const origin = forms.get(test) ??
          (last?.id === test ? last.item : current());
        proofs.set(fact, { test, origin });
      }
    },
    copy(fact, from) {
      proofs.set(fact, { inputs: [from] });
    },
    derived(fact, left, right) {
      proofs.set(fact, { inputs: [left, right] });
    },
    fact(id, binding, name) {
      const fact = { id, binding, name: read(name), origins: origins(id) };
      active.facts.push(fact);
    },
    use(id, node) {
      if (active && (active.erased || !stack.at(-1)?.erased)) {
        active.used.add(id);
      }
      nodes.get(node)?.used.add(id);
    },
    write(id) {
      if (active && !stack.at(-1)?.erased) active.writes.add(id);
    },
    created(id) { attach(id, active); },
    literal(node, instr, type) {
      const match = nodes.get(node);
      if (match) {
        attach(instr, match);
        match.materialized = read(type);
      }
    },
    func(position, id, name) {
      if (!explaining) return;
      const fn = { name: read(name), bytes: null };
      order.set(position, fn);
      functions.set(id, fn);
    },
    op(id, name, offset) {
      const match = instructions.get(id);
      if (match && functions.has(match.fn) &&
          functions.get(match.fn) === order.get(ordinal)) {
        match.emitted.push({ op: read(name), offset });
      }
    },
    offset(id, bytes) {
      const match = instructions.get(id);
      if (match?.element) match.accessOffset = bytes >>> 0;
    },
    size(bytes) {
      const fn = order.get(ordinal++);
      if (fn) fn.bytes = bytes;
    },
  };

  // The checked lowering supplies the declaration and exact view,
  // independent of repeated names and adjacent numeric addresses.
  function checkedRoot(name, capacity) {
    if (capacity === -2) name = 'frame-zeroed';
    if (capacity === -3) {
      return { name, storage: 'vector', elements: null, elementBytes: 4 };
    }
    return { name, elements: capacity < 0 ? null : capacity, elementBytes: 4 };
  }
  function checkedRange(root, source, facts, guards) {
    const chain = [];
    for (let v = source; v; v = v.parent) chain.push(v);
    let count = root.elements === null ? `len(${root.name})` :
      String(root.elements);
    if (root.storage === 'vector') count = `vec-count(${root.name})`;
    const starts = [], explicitChecks = [];
    let lookup;
    for (const v of chain.reverse()) {
      const { id, op, limit, start, dynamic, miss } = v;
      const form = forms.get(id);
      const operand = n => syntax(form?.children[n])?.source;
      const origin = syntax(form);
      const from = operand(1) ?? 'source';
      const bound = limit < 0 ? `len(${from})` : String(limit);
      function check(condition, dynamic, onFailure = 'trap') {
        facts.push({ kind: 'bounds', condition, dynamic, used: true,
          ...(v.proof
            ? { reused: true, origins: origins(v.proof, explicitChecks) }
            : { origins: origin ? [origin] : [] }) });
        if (dynamic) guards.push({
          ...origin, kind: 'bounds', condition, onFailure,
        });
      }
      if (op === 'frame-zeroed') {
        count = operand(3) ?? 'count';
        check(`${count} <=u 16384`, true);
        check(`4 * ${count} <=u remaining frame bytes`, true);
      } else if (op === 'slice-at' || op === 'slice-at?') {
        const index = operand(2) ?? 'index';
        const optional = op === 'slice-at?';
        if (v.pending) {
          lookup = { index, optional, outcome: 'deferred' };
          continue;
        }
        lookup = { index, optional, outcome: miss ? 'none' :
          dynamic ? 'dynamic' : 'hit' };
        check(`${index} ${miss ? '>=u' : '<u'} ${bound}`, dynamic,
              optional ? 'none' : 'trap');
      } else if (op === 'slice-sub') {
        const offset = operand(2) ?? 'start';
        starts.push(offset);
        count = operand(3) ?? 'count';
        check(`${offset} <=u ${bound}`, start);
        check(`${count} <=u ${bound} - ${offset}`, dynamic);
      } else {
        count = operand(2) ?? 'count';
        check(`${count} <=u ${bound}`, dynamic);
      }
    }
    return { root, capturedLength: count, starts, lookup, explicitChecks };
  }

  function checkedAccess(match, facts, guards) {
    const { root, source, walk, store } = match.element;
    const range = checkedRange(root, source, facts, guards);
    if (walk) {
      const loop = index.locate(walk);
      facts.push({ kind: 'index', condition: `i <u ${range.capturedLength}`,
                   stride: 1, used: true, origins: loop ? [loop] : [] });
    }
    const op = store ? 'store' : 'load';
    const access = match.accessOffset === undefined ? null :
      { op: 'i32.' + op, offset: match.accessOffset, width: root.elementBytes };
    return { ...range, through: '(@ i32)', permission: store ? 'write' : 'read',
             itemGuards: Number(range.lookup?.outcome === 'dynamic'),
             [op]: access };
  }

  function explanation() {
    const item = index.target();
    if (!item) return null;
    // Prefer the innermost expansion, then one that reached the encoder.
    const rank = m => (m.erased ? 0 : functions.has(m.fn) ? 2 : 1);
    let best;
    for (const m of matches) {
      if (!best || m.item.start > best.item.start ||
          (m.item === best.item && rank(m) >= rank(best))) best = m;
    }
    const result = { kind: 'explanation', ...syntax(item),
      expansion: [], type: null, facts: [], guards: [], instructions: [],
      function: null, functionBytes: null, erased: false };
    // An erased view or optional lookup has no independent instruction.
    // Its source proof still belongs to the requested expression.
    const source = limits.get(item.id);
    if (source) {
      result.view = checkedRange(source.root, source, result.facts,
                                 result.guards);
      const { lookup } = result.view;
      result.type = lookup ?
        (lookup.optional ? '(@? i32)' : '(@ i32)') : 'view';
    }
    if (!best || source) {
      for (const [id, scope] of scopes) {
        if (!contains(scope)) continue;
        const fn = functions.get(id);
        if (fn) return { ...result, status: 'source',
          function: fn.name, functionBytes: fn.bytes };
      }
      return { ...result, status: 'source' };
    }
    const { choice, expansion, emitted, used, writes } = best;
    const fn = functions.get(best.fn);
    const args = best.item.children;
    const head = syntax(args[0])?.source;
    const arm = args.findIndex(contains) - 2;
    const skipped = !best.erased && Boolean(choice && arm >= 0 &&
      (head === 'static-when' ? choice.arm !== 0 :
        ['if', 'static-if', 'case', 'static-case'].includes(head) &&
        arm !== choice.arm));
    const facts = best.facts.map(({ id, binding, ...fact }) => ({
      ...fact, kind: 'present', used: used.has(id),
      invalidated: writes.has(binding),
    }));
    const guards = facts.filter(f => f.used).flatMap(f => f.origins);
    const access = best.element && checkedAccess(best, facts, guards);
    const arithmetic = ['+', '-', '*', '/', '/u', 'rem', 'rem-u'].includes(head)
      ? (best.literal !== undefined ? 'literal' : best.type) : undefined;
    return {
      ...result, expansion, erased: best.erased || skipped || !fn, choice,
      ...(item !== best.item ?
        { contextRange: location(best.item).range } : {}),
      function: fn?.name ?? null, functionBytes: fn?.bytes ?? null,
      status: best.erased || skipped ? 'erased' : fn ? 'compiled' : 'unlinked',
      ...(skipped ? {} : {
        type: best.materialized ?? best.type ?? null, arithmetic,
        literal: best.literal, facts, guards, access,
        instructions: best.erased ? [] : emitted.map(i => i.op),
        instructionOffsets: best.erased ? [] : emitted.map(i => i.offset),
      }),
    };
  }
  return {
    imports, explanation, edit: () => errors.length === 1 && edit,
    diagnostics: () => errors.sort((a, b) => a.at - b.at)
      .map(({ at, ...record }) => record),
    truncated: () => kept >= 20,
  };
}
