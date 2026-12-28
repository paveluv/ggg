// Consume metadata from (schwa describe) during this particular build.
// Never run application code to manufacture an example or infer effects.
import { description, numericExample, checkedDescription }
  from './language-card.mjs';

const externalWrite = op =>
  /\.store|\.rmw|^(global\.set|struct\.set|data\.drop|elem\.drop)/.test(op) ||
  /^(memory|table|array)\.(copy|fill|init|grow|set)/.test(op);
const failure = op =>
  /\.load|\.store|\.atomic|\.div_[us]|\.rem_[us]|\.trunc_[if]/.test(op) ||
  /^(throw|unreachable|memory\.(copy|fill|init)|table\.|struct\.)/.test(op) ||
  /^(array\.|ref\.(as_non_null|cast))/.test(op);

function properties(kind, operations, only) {
  const macro = kind === 'macro';
  const callable = ['func', 'inline', 'host-func', 'hook', 'shader-func',
    'signature', 'instruction'].includes(kind);
  const access = ['field', 'accessor'].includes(kind);
  const body = operations.length > 0;
  const writes = operations.filter(externalWrite);
  const traps = operations.filter(failure);
  const calls = operations.some(op => /^(return_)?call/.test(op));
  const unknown = !body || calls;
  const evaluation = macro
    ? 'Match syntax. Evaluation count and order depend on the matched rule.'
    : callable || access
      ? 'Evaluate each argument once from left to right.'
      : 'No ordinary call arguments.';
  const mutations = macro
    ? 'Depends on the expanded form.'
    : access
      ? 'Reads a field. As a destination, writes that field.'
      : writes.length
        ? 'Possible direct writes via ' + writes.join(', ') + '.'
        : body ? 'No direct external writes observed.' : 'Unknown.';
  const invalidation = macro
    ? 'Depends on the expanded form.'
    : callable
      ? 'Arguments are passed by value. Aliased storage can change.'
      : 'No invalidation contract declared.';
  return {
    evaluation, mutations, invalidation,
    failure: traps.length
      ? 'Potential traps or exceptions via ' + traps.join(', ') + '.'
      : access ? 'An invalid access may trap.'
        : 'No failure contract declared.',
    effectsPartial: true,
    effectsScope: unknown
      ? 'Direct operations only. Callees and other expansions are unknown.'
      : 'Direct operations in this expansion only.',
    targets: only ? [only] : body ? ['wasm'] : [],
    constraints: only ? 'Requires ' + only + ' execution.'
      : body ? 'CPU expansion only. Shader compatibility is unproven.'
        : 'Target suitability depends on the selected build and use site.',
  };
}

export function descriptions(read, locate) {
  let definition, signature, example;
  const params = [], uses = [], patterns = [], operations = [];
  const info = {};

  const imports = {
    description(n, k, lib, path, line, form, sig) {
      const location = form && locate(form);
      definition = {
        name: read(n), kind: read(k), library: read(lib), file: read(path),
        line, range: location?.range ?? null, source: location?.source ?? null,
      };
      signature = read(sig);
    },
    parameter(n, t) {
      const type = read(t);
      const name = read(n) ?? 'arg' + (params.length + 1);
      const mode = type === '(slice i32)' ? 'shared' :
        type === '(mut (slice i32))' ? 'exclusive' :
        type === '(mut (vec i32))' ? 'owner' : 'value';
      const unit = mode === 'owner' ? 'vector' :
        mode !== 'value' ? 'elements' :
        type?.startsWith('(@') ? 'address' : null;
      params.push({ name, type, mode, unit });
    },
    attribute(key, val) {
      const field = read(key), value = read(val);
      switch (field) {
        case 'opaque': case 'existential': case 'linear':
        case 'consumesReceiver': case 'borrowOnly':
          info[field] = true; break;
        case 'structuralRelease':
          info[field] = value === 'true'; break;
        case 'typeLibrary': params.at(-1).typeLibrary = value; break;
        case 'passing': params.at(-1).mode = value; break;
        case 'checkedEffects': case 'publishedEffects': case 'cleanupEffects':
          info[field] = value ? value.split(' ') : [];
          break;
        case 'pattern': patterns.push(value); break;
        case 'operation': operations.push(value); break;
        case 'syntax':
          params.push({ name: value, mode: 'syntax', unit: null });
          break;
        case 'size': info.sizeBytes = Number(value); break;
        case 'offset': info.offsetBytes = Number(value); break;
        default: info[field] = value;
      }
    },
    usedBy(n, path, line, form) {
      const location = form && locate(form);
      uses.push({
        name: read(n), file: read(path), line, range: location?.range ?? null,
      });
      if (location?.source && (!example || line < example.line)) {
        example = { line, source: location.source };
      }
    },
  };

  function result(name, checked) {
    const { builtin, only, ...fields } = info;
    const language = !definition || definition.library === '(meta prelude)';
    const special = language && checkedDescription(name);
    const card = checked && special ? special : language && description(name);
    if (special && !card) return null;
    if (!definition && !card && !builtin && !operations.length) return null;
    const kind = builtin ?? (operations.length ? 'instruction' : 'form');
    const resolved = definition ?? { kind, name, library: 'schwa' };
    const args = params.map(p => p.type ?? p.name);
    const numeric = !definition && kind === 'instruction'
      ? numericExample(name, args) : null;
    const fallback = '(' + [name, ...args].join(' ') + ')';
    uses.sort((a, b) => a.line - b.line || a.name.localeCompare(b.name));
    const cleanup = info.structuralRelease !== false ? {} :
      info.borrowOnly ? {
        constraints: 'Shared loans only. No ownership or release.',
      } : info.existential ? {
        constraints: 'Use unpack-owned and call a consuming slot exactly once.',
      } : {
        constraints: 'Call a consuming procedure or use with-cleanup. ' +
          'Only the defining library can split the owner.',
      };
    const details = {
      name, definition: resolved, ...fields,
      signature: info.opaque ? name : signature || patterns[0] || fallback,
      params, ...(patterns.length ? { patterns } : {}),
      uses, usesPartial: true, usesScope: 'Root module lookups only.',
    };
    if (info.opaque) return {
      ...details, ...cleanup,
      example: example?.source ?? null,
      exampleKind: example ? 'checked user definition' : null,
    };
    if (card?.checked) {
      // A raw prelude pattern is irrelevant to the checked each form.
      const kind = name === 'checked' ? 'header' : 'form';
      return { ...card, definition: { kind, name, library: 'schwa' },
        uses, usesPartial: true, usesScope: details.usesScope,
        exampleKind: 'tested expression' };
    }
    if (card) return { ...details, ...card, exampleKind: 'tested expression' };
    const consumes = params.some(p => p.mode === 'consume');
    const mutable = params.some(p => p.mode === 'exclusive' &&
        p.unit === 'address');
    return {
      ...details,
      ...properties(resolved.kind, operations, only), ...cleanup,
      ...(info.slot ? {
        mutations: 'The installed callback is immutable.',
        constraints: info.consumesReceiver
          ? 'Use the receiver from the same unpack-owned as the slot.'
          : 'Borrow the receiver from the same opening as the slot.',
        invalidation: info.consumesReceiver
          ? 'Calling this slot consumes the receiver.'
          : 'The slot expires at the end of the opening.',
      } : {}),
      ...(info.projection === 'borrow' ? {
        mutations: 'Access lends the field. The stored binding is fixed.',
        invalidation: 'The loan keeps the parent live.',
      } : {}),
      ...(info.linearField ? {
        constraints: 'Structural release would discard ' + info.linearField +
          '. Use a consuming procedure or split-owned.',
      } : {}),
      ...(info.checkedEffects ? {
        effectsPartial: false,
        effectsScope: 'Checked effects through calls and declared bounds. ' +
          'Traps and termination are separate.',
      } : {}),
      ...(info.publishedEffects ? {
        effectsScope: 'Use publishedEffects at this import. checkedEffects ' +
          'describes the current body. Traps and termination are separate.',
        mutations: info.publishedEffects.includes('write') &&
          (consumes || params.some(p => p.mode === 'exclusive'))
          ? mutable || consumes
            ? 'May write through exclusive or consumed arguments.'
            : 'May write through an exclusive slice argument.'
          : 'Cannot write client storage.',
        invalidation: 'Loans end at return. ' + (consumes
          ? 'Ownership of each consume parameter transfers to the callee.'
          : 'No argument is retained or consumed.'),
      } : {}),
      example: numeric ?? example?.source ?? resolved.source ?? null,
      exampleKind: numeric ? 'tested expression'
        : example ? 'checked user definition'
        : resolved.source ? 'source declaration' : null,
    };
  }

  return { imports, result };
}
