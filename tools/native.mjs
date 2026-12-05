// tools/native.mjs - what stands between a module that wabt's wasm2c
// made into C and the host in C that has no engine (host/c/native):
//
//   node tools/native.mjs NAME MODULE.wasm APP.h > glue.c
//
// APP.h is the header that wasm2c wrote of the module, as `-n app`. It
// says each thing that the module imports and exports, by its name and
// then as C: this reads that, and writes
//
// - for each function that the module imports, the C function that its
//   code calls, which hands what it was given to the host by the
//   import's number (native_imported), and gives back what the host
//   returned; for a memory that it imports, the one that it was given,
//   with how many pages the module says it is, which the header does
//   not and the module's own bytes do;
// - for each function that it exports, one that the host calls with
//   values as wasmtime has them;
// - the module's bytes with no code in them, only the sections that
//   have names: its shaders, and what else it says of itself;
// - and the module as the host knows it (`native_module`).
import { readFileSync } from 'node:fs';

const [name, modulePath, headerPath] = process.argv.slice(2);
if (!headerPath) {
  console.error('native.mjs: it is NAME MODULE.wasm APP.h');
  process.exit(2);
}
const header = readFileSync(headerPath, 'utf8').split('\n');
const fail = (why) => {
  console.error(`native.mjs: ${name}: ${why}`);
  process.exit(1);
};

// a kind of value: its letter, and where a value of wasmtime's has it
const KINDS = {
  u32: ['i', 'i32', 'WASMTIME_I32', 'int32_t'],
  u64: ['I', 'i64', 'WASMTIME_I64', 'int64_t'],
  f32: ['f', 'f32', 'WASMTIME_F32', 'float'],
  f64: ['F', 'f64', 'WASMTIME_F64', 'double'],
};
const quoted = (text) => JSON.stringify(text);

// What a declaration is: `gives NAME(first, takes...);`
const declared = (line) => {
  const m = line.match(/^(.*?)\s*\b(w2c_\w+)\((.*)\);$/);
  if (!m) return null;
  const [, gives, called, inside] = m;
  const takes = inside.split(',').map((t) => t.trim());
  return {
    gives: gives.trim(), called, first: takes[0], takes: takes.slice(1),
  };
};

const imports = [], exports = [];
for (let k = 0; k < header.length; k++) {
  let m = header[k].match(/^\s*\/\* import: '(.*)' '(.*)' \*\/$/);
  if (m) {
    // a memory is a place in the instance's record, and is had by a
    // function of the same name
    const held = header[k + 1].match(
      /^\s*(wasm_rt_(?:shared_)?memory_t) \*(w2c_\w+);$/);
    const of = held ? {
      gives: `${held[1]}*`, called: held[2], first: `struct w2c_${m[1]}*`,
      takes: [],
    } : declared(header[k + 1]);
    if (!of) fail(`it imports ${m[1]}.${m[2]}, which is no function nor a `
      + `memory: ${header[k + 1]}`);
    imports.push({ group: m[1], name: m[2], ...of });
    continue;
  }
  m = header[k].match(/^\/\* export: '(.*)' \*\/$/);
  if (m) {
    const of = declared(header[k + 1]);
    if (of) exports.push({ name: m[1], ...of });
  }
}
const made = header.map((l) =>
  l.match(/^void wasm2c_app_instantiate\(w2c_app\*(.*)\);$/)).find(Boolean);
if (!made) fail('its header has no wasm2c_app_instantiate');
const groups = made[1].split(',').map((t) => t.trim()).filter(Boolean);

const memory = (of) => /^wasm_rt_(shared_)?memory_t\*$/.test(of.gives);

// The module's bytes: for how many pages a memory that it imports is,
// at first and at the most, by the import's group and name.
const bytes = readFileSync(modulePath);
const pages = new Map();
{
  let at = 8;
  const number = () => {
    let value = 0, shift = 0, byte;
    do {
      byte = bytes[at++];
      value += (byte & 127) * 2 ** shift;
      shift += 7;
    } while (byte & 128);
    return value;
  };
  const text = () => {
    const length = number();
    at += length;
    return bytes.subarray(at - length, at).toString();
  };
  const limits = () => {
    const flags = number(), first = number();
    return [first, flags & 1 ? number() : 0];
  };
  while (at < bytes.length) {
    const id = bytes[at++], size = number(), end = at + size;
    if (id === 2) {
      for (let count = number(); count > 0; count--) {
        const group = text(), name = text(), kind = bytes[at++];
        if (kind === 0) number();
        else if (kind === 1) { at++; limits(); }
        else if (kind === 2) pages.set(`${group} ${name}`, limits());
        else if (kind === 3) at += 2;
        else { at++; number(); }
      }
    }
    at = end;
  }
}
const out = [];
out.push(`// What stands between the module ${name}, as wasm2c made it into C,`,
  '// and the host: written by tools/native.mjs, and not by hand.',
  '#include "app.h"', '#include "wasmtime.h"', '');

// ---- what the module imports
imports.forEach((of, k) => {
  if (memory(of)) {
    out.push(`${of.gives} ${of.called}(${of.first} given) {`,
      `  return native_memory(given, ${k});`, '}', '');
    return;
  }
  for (const t of [...of.takes, ...(of.gives === 'void' ? [] : [of.gives])]) {
    if (!KINDS[t]) fail(`${of.group}.${of.name} takes or gives a ${t}`);
  }
  const takes = of.takes.map((t, n) => `${t} a${n}`);
  out.push(`${of.gives} ${of.called}(${[`${of.first} given`, ...takes]
    .join(', ')}) {`,
  `  wasmtime_val_t a[${of.takes.length + 1}], r[1];`);
  of.takes.forEach((t, n) => {
    const [, field, kind, as] = KINDS[t];
    out.push(`  a[${n}].kind = ${kind};`,
      `  a[${n}].of.${field} = (${as})a${n};`);
  });
  if (!of.takes.length) out.push('  a[0].kind = WASMTIME_I32;',
    '  a[0].of.i64 = 0;');
  out.push('  r[0].of.i64 = 0;',
    `  native_imported(given, ${k}, a, ${of.takes.length}, r, ${
      of.gives === 'void' ? 0 : 1});`);
  if (of.gives !== 'void') {
    out.push(`  return (${of.gives})r[0].of.${KINDS[of.gives][1]};`);
  }
  out.push('}', '');
});

// ---- what it exports
const callable = (of) => !memory(of)
  && [...of.takes, ...(of.gives === 'void' ? [] : [of.gives])]
    .every((t) => KINDS[t]);
exports.forEach((of, k) => {
  if (memory(of)) {
    out.push(`static void *memory_${k}(void *instance) {`,
      `  return ${of.called}(instance);`, '}', '');
    return;
  }
  if (!callable(of)) return;
  const args = of.takes.map((t, n) => `(${t})a[${n}].of.${KINDS[t][1]}`);
  const call = `${of.called}(${['instance', ...args].join(', ')})`;
  out.push(`static void call_${k}(void *instance, const wasmtime_val_t *a,`,
    '                   wasmtime_val_t *r) {',
    '  (void)a; (void)r;');
  if (of.gives === 'void') out.push(`  ${call};`);
  else {
    const [, field, kind, as] = KINDS[of.gives];
    out.push(`  r[0].kind = ${kind};`, `  r[0].of.${field} = (${as})${call};`);
  }
  out.push('}', '');
});

const letters = (types) => quoted(types.map((t) => KINDS[t][0]).join(''));
out.push('static const NativeItem IMPORTS[] = {');
for (const of of imports) {
  const [first, most] = pages.get(`${of.group} ${of.name}`) ?? [0, 0];
  out.push(memory(of)
    ? `  { ${quoted(of.group)}, ${quoted(of.name)}, WASM_EXTERN_MEMORY, `
      + `NULL, NULL, ${first}, ${most}, ${of.gives.includes('shared')}, `
      + 'NULL, NULL },'
    : `  { ${quoted(of.group)}, ${quoted(of.name)}, WASM_EXTERN_FUNC, `
      + `${letters(of.takes)}, ${letters(of.gives === 'void' ? []
        : [of.gives])}, 0, 0, false, NULL, NULL },`);
}
out.push('  { NULL, NULL, 0, NULL, NULL, 0, 0, false, NULL, NULL },', '};', '',
  'static const NativeItem EXPORTS[] = {');
exports.forEach((of, k) => {
  if (memory(of)) {
    out.push(`  { NULL, ${quoted(of.name)}, WASM_EXTERN_MEMORY, NULL, NULL, `
      + `0, 0, ${of.gives.includes('shared')}, NULL, memory_${k} },`);
  } else if (callable(of)) {
    out.push(`  { NULL, ${quoted(of.name)}, WASM_EXTERN_FUNC, `
      + `${letters(of.takes)}, ${letters(of.gives === 'void' ? []
        : [of.gives])}, 0, 0, false, call_${k}, NULL },`);
  }
});
out.push('  { NULL, NULL, 0, NULL, NULL, 0, 0, false, NULL, NULL },', '};', '');

// ---- an instance, which is handed the same thing wherever it imports
out.push('static void make(void *instance, void *given) {',
  `  wasm2c_app_instantiate(${['instance', ...groups.map((g) =>
    `(${g})given`)].join(', ')});`, '}', '');

// ---- the sections that have names
const kept = [bytes.subarray(0, 8)];
for (let at = 8; at < bytes.length;) {
  const start = at;
  const id = bytes[at++];
  let size = 0, shift = 0, byte;
  do {
    byte = bytes[at++];
    size += (byte & 127) * 2 ** shift;
    shift += 7;
  } while (byte & 128);
  at += size;
  if (id === 0) kept.push(bytes.subarray(start, at));
}
const sections = Buffer.concat(kept);
out.push('static const uint8_t SECTIONS[] = {');
for (let at = 0; at < sections.length; at += 16) {
  out.push(`  ${[...sections.subarray(at, at + 16)].join(',')},`);
}
out.push('};', '');

const count = (list) => list.filter((of) => memory(of) || callable(of)).length;
out.push('const struct wasmtime_module native_module = {',
  `  ${quoted(name)}, IMPORTS, EXPORTS, ${imports.length}, ${count(exports)},`,
  '  sizeof(w2c_app), make, SECTIONS, sizeof SECTIONS,', '};');
console.log(out.join('\n'));
