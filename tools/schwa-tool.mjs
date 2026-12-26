// One clean request per instance. Never invoke the file-writing compiler.
import { readFileSync } from 'node:fs';
import { nodeImports } from '../host/node/node.mjs';
import { descriptions } from './describe.mjs';
import { indexSources } from './source-index.mjs';
import { trace } from './trace.mjs';
import { hostContract } from './language-card.mjs';

const backend = new URL('../out/schwa-tool.wasm', import.meta.url);
const options = ['wasm', 'wgsl', 'spirv', 'msl', 'checks', 'names', 'places'];
const usage = 'schwa-tool check|describe|explain MODULE [NAME] ' +
  '[TARGETS] [--lib ROOT] [--byte N [--file FILE]] [--jsonl]';

function parse(args) {
  const roots = [], rest = [], targets = new Set(['wasm']);
  let byte, file;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--jsonl') continue;
    if (arg === '--lib') roots.push(args[++i]);
    else if (arg === '--file' && file === undefined) file = args[++i];
    else if (arg === '--byte' && byte === undefined) {
      if (!/^\d+$/.test(args[++i])) throw Error(usage);
      byte = Number(args[i]);
      if (!Number.isSafeInteger(byte)) throw Error(usage);
    } else if (arg.startsWith('--')) throw Error(usage);
    else rest.push(arg);
    if (!args[i] || args[i].startsWith('--')) throw Error(usage);
  }
  const command = rest.shift(), root = rest.shift();
  const name = command === 'describe' ? rest.shift() : '';
  if (!['check', 'describe', 'explain'].includes(command) || !root ||
      (command === 'describe' && !name) ||
      ((command === 'explain') !== (byte !== undefined)) ||
      (file && command !== 'explain')) throw Error(usage);
  for (const word of rest.flatMap(arg => arg.split('+'))) {
    if (!options.includes(word)) throw Error(usage);
    targets.add(word);
  }
  return { command, root, name, byte, file, roots, targets: [...targets] };
}

function problem(message, kind = 'diagnostic') {
  return { kind, severity: 'error', message, code: 'query', file: null,
    range: [0, 0], related: [], edits: [] };
}

// Validate a unique local spelling with a second clean build. Override
// just the two read operations for this source, never the on-disk file.
function validates(module, q, paths, compiler, edit, source) {
  const [from, to] = edit.range;
  const data = Buffer.concat([source.subarray(0, from),
    Buffer.from(edit.replacement), source.subarray(to)]);
  let app;
  const memory = () => app.memory;
  const imports = nodeImports(module, memory, [q.root, '', ...q.targets,
    ...paths], undefined, { compiler });
  const { size, read } = imports.file;
  const same = address => {
    const mem = memory().buffer, at = address >>> 0;
    const n = new DataView(mem).getUint32(at, true);
    return Buffer.from(mem, at + 4, n).toString() === edit.file;
  };
  imports.file.size = path => same(path) ? data.length : size(path);
  imports.file.read = (path, dest, n) => {
    if (!same(path)) return read(path, dest, n);
    if (n !== data.length) return -1;
    new Uint8Array(memory().buffer, dest >>> 0, n).set(data);
    return n;
  };
  app = new WebAssembly.Instance(module, imports).exports;
  return app.main() === 0;
}

// The caller can poll a shared flag. A cancelled instance is discarded.
export function request(args, cancelled = () => false) {
  let status = 2, records = [], targets = [], truncated = false;
  let sources = [], stopped = false, checked = false;
  try {
    const q = parse(args);
    let module;
    try {
      module = new WebAssembly.Module(readFileSync(backend));
    } catch (e) {
      throw Error('Build the backend with ./build tool. ' + e.message);
    }
    const paths = q.roots.flatMap(dir => ['--lib', dir]);
    let app;
    const bytes = address => {
      const memory = app.memory.buffer, at = address >>> 0;
      const size = new DataView(memory).getUint32(at, true);
      return new Uint8Array(memory, at + 4, size);
    };
    const decoder = new TextDecoder();
    const read = at => at ? decoder.decode(bytes(at)) : null;
    const index = indexSources(read, bytes, q);
    const events = trace(index, read, q);
    const names = descriptions(read, index.locate);
    const inspect = { ...index.imports, ...events.imports, ...names.imports };
    const compiler = { cancelled: () => {
      stopped ||= Boolean(cancelled());
      return Number(stopped);
    } };
    const argv = [q.root, q.name, ...q.targets, ...paths];
    function build(hooks) {
      checked = false;
      hooks.checked = () => { checked = true; };
      const imports = nodeImports(module, () => app.memory, argv, undefined,
                                  { inspect: hooks, compiler });
      app = new WebAssembly.Instance(module, imports).exports;
      return app.main();
    }
    targets = q.targets;
    // Most checks succeed. Hash the inputs without constructing an
    // occurrence tree or a trace. On error a new, fully observed build
    // supplies the whole answer, including its own source revisions.
    if (q.command === 'check') {
      const light = indexSources(read, bytes, q);
      status = build({ source: light.imports.source });
      if (!status || stopped) sources = light.revisions();
    }
    if (!stopped && (q.command !== 'check' || status)) {
      status = build(inspect);
      sources = index.revisions();
    }
    truncated = events.truncated();
    records = events.diagnostics();
    const edit = events.edit();
    if (edit && !stopped && !truncated &&
        validates(module, q, paths, compiler, edit, index.data(edit.file))) {
      records[0].edits.push(edit);
    }
    if (stopped) {
      status = 2;
      if (!records.length) records.push(problem('Expansion cancelled'));
    }
    if (!status && q.command !== 'check') {
      const result = q.command === 'describe'
        ? names.result(q.name, checked) : events.explanation();
      if (result) records.push({ kind: 'description', ...result });
      else {
        records.push(problem(q.command === 'describe'
          ? q.name + ' is not visible in this module'
          : 'No source form contains the requested byte'));
        status = 1;
      }
    }
  } catch (e) {
    status = 2;
    records = [problem(e.message, 'tool-error')];
  }
  records.push({ kind: 'summary', success: status === 0,
    errors: records.filter(r => r.severity === 'error').length,
    truncated, cancelled: stopped, targets, sources, checked,
    ...(checked ? { hostContract } : {}) });
  return { status, records: records.map(row => ({ v: 1, ...row })) };
}

if (import.meta.main) {
  const { status, records } = request(process.argv.slice(2));
  for (const record of records) console.log(JSON.stringify(record));
  process.exitCode = status;
}
