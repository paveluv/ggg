// tools/ledger.mjs - keeps the ledger of WebAssembly in schwa
// (WEBASSEMBLY.md) and its snapshot of where each feature runs
// (tools/ledger.json) in step with each other, and with the world:
//
//   node tools/ledger.mjs           checks the two against each other, and
//                                   says what is owed: a feature that
//                                   every engine of the snapshot ships,
//                                   and that schwa doesn't have whole
//   node tools/ledger.mjs --fetch   compares the snapshot with the table
//                                   at webassembly.org as it is now, and
//                                   says what has changed since
//   node tools/ledger.mjs --update  the same, and writes the snapshot
//                                   again with what it found; what schwa
//                                   has of each feature is kept, and a
//                                   feature that is new is put down as
//                                   "out", for a person to look at
//
// A feature is "in" schwa, in "part", "out" of it, or "apart": not the
// language's to have, being the host's or the text format's.
import { readFileSync, writeFileSync } from 'node:fs';

const here = new URL('.', import.meta.url);
const snapshotAt = new URL('ledger.json', here);
const ledger = JSON.parse(readFileSync(snapshotAt, 'utf8'));
const text = readFileSync(new URL('../WEBASSEMBLY.md', here), 'utf8');

// What an engine's cell of the table says, as the snapshot keeps it: a
// version, "yes", "flag" where it is not on by itself, or "no".
function cell(value) {
  const first = Array.isArray(value) ? value[0] : value;
  if (first === 'flag') return 'flag';
  if (first === true) return 'yes';
  return typeof first === 'string' ? first : 'no';
}

// Whether every engine of the snapshot ships a feature with no flag.
const everywhere = (f) => f.in.every((c) => c !== 'no' && c !== 'flag');

let wrong = 0;
const say = (line) => console.log(line);

// ---- the two against each other

for (const key of Object.keys(ledger.features)) {
  if (!text.includes('`' + key + '`')) {
    say(`WEBASSEMBLY.md says nothing of ${key}`);
    wrong++;
  }
}
const owed = Object.entries(ledger.features)
  .filter(([, f]) => everywhere(f) && f.schwa !== 'in' && f.schwa !== 'apart')
  .map(([key, f]) => `${key} (${f.schwa})`);
const count = (status) =>
  Object.values(ledger.features).filter((f) => f.schwa === status).length;
say(`the ledger: ${count('in')} features in schwa, ${count('part')} in `
    + `part, ${count('out')} out, ${count('apart')} apart; taken `
    + ledger.taken);
say(owed.length
  ? `owed, being everywhere and not whole in schwa: ${owed.join(', ')}`
  : 'nothing is owed: what every engine ships, schwa has');

// ---- the snapshot against the world

if (process.argv.includes('--fetch') || process.argv.includes('--update')) {
  const now = await (await fetch(ledger.source)).json();
  const changes = [];
  for (const [key, f] of Object.entries(now.features)) {
    const cells = ledger.engines.map(
      (engine) => cell(now.browsers[engine]?.features?.[key]));
    const old = ledger.features[key];
    if (!old) {
      changes.push(`new: ${key}, phase ${f.phase}: ${cells.join(' ')}`);
      ledger.features[key] = { phase: f.phase, schwa: 'out', in: cells };
      continue;
    }
    if (old.phase !== f.phase) {
      changes.push(`${key}: phase ${old.phase} is now ${f.phase}`);
      old.phase = f.phase;
    }
    cells.forEach((c, i) => {
      if (c !== old.in[i]) {
        changes.push(`${key}: ${ledger.engines[i]} ${old.in[i]} is now ${c}`);
      }
    });
    old.in = cells;
  }
  for (const key of Object.keys(ledger.features)) {
    if (!now.features[key]) changes.push(`gone from the table: ${key}`);
  }
  say(changes.length
    ? `since ${ledger.taken}:\n  ${changes.join('\n  ')}`
    : `nothing has changed since ${ledger.taken}`);
  if (process.argv.includes('--update')) {
    ledger.taken = new Date().toISOString().slice(0, 10);
    // one feature to three lines, as the file is kept
    const features = Object.entries(ledger.features).map(([key, f]) =>
      `    ${JSON.stringify(key)}: {\n`
      + `      "phase": ${JSON.stringify(f.phase)}, `
      + `"schwa": ${JSON.stringify(f.schwa)},\n`
      + `      "in": [${f.in.map((c) => JSON.stringify(c)).join(', ')}]\n`
      + '    }');
    writeFileSync(snapshotAt,
      '{\n'
      + `  "taken": ${JSON.stringify(ledger.taken)},\n`
      + `  "source": ${JSON.stringify(ledger.source)},\n`
      + `  "engines": ${JSON.stringify(ledger.engines).replace(/,/g, ', ')},\n`
      + '  "features": {\n' + features.join(',\n') + '\n  }\n}\n');
    say('tools/ledger.json is written again; WEBASSEMBLY.md is yours to '
        + 'bring up to it');
  }
}
process.exit(wrong ? 1 : 0);
