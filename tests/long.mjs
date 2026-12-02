// tests/long.mjs - a session of many statements, most of them mistakes:
// what the compiler says of a mistake is made in frame memory, which a
// session has no frames to take back, so the compiler takes back what
// each statement used. Without that the 64 KB of it run out.
//
//   node tests/long.mjs
import { schwaSession } from '../tools/session.mjs';

const session = schwaSession(['(ggg base)']);
await session.begun;
let last;
for (let i = 0; i < 6000; i++) {
  try {
    last = await session.statement(
      `(a-name-that-nothing-has-and-is-long-enough-to-count ${i})`);
  } catch (e) {
    console.log(`FAIL the session's compiler stopped at statement ${i}: `
                + e.message);
    process.exit(1);
  }
}
const [, said] = last[0].split('\t');
if (!said.includes('is not defined')) {
  console.log(`FAIL the last answer is ${last[0]}`);
  process.exit(1);
}
console.log('a session answers 6000 mistakes, and has frame memory left');
