// tools/wgsl.mjs - prints the shaders that a built module has beside
// its code, in WGSL: node tools/wgsl.mjs out/starlings.wasm
import { readFileSync } from 'node:fs';

const module = new WebAssembly.Module(readFileSync(process.argv[2]));
const [section] = WebAssembly.Module.customSections(module, 'wgsl');
if (!section) {
  console.error(`${process.argv[2]}: no shader in WGSL`);
  process.exit(1);
}
process.stdout.write(new TextDecoder().decode(section));
