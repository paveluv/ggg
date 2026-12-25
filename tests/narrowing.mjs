// tests/narrowing.mjs - holds the types that a form gives a place to the
// records that are there, in programs written at random
// (tests/compile.sh runs this):
//
//   node tests/narrowing.mjs [compiler.wasm] [how many] [the first]
//
// if-some, if-is and case-is test a place and name what they found. The
// name is a variable of its own, with a narrower type: what sets the
// variable that was tested changes nothing of it. One case each doesn't
// show where that goes wrong: a set can be in a loop, in a try, in a
// macro's walk, in a function that is written out, or on a jump back.
//
// So each program here has a family of three kinds of record, whose
// numbers never change once they are written, and functions that name
// places of them in every way there is: parameters, lets, fields,
// variables of the module's, the forms that test, walks, calls. Nothing
// in them is a cast, a sure or a sum of a place. Every read says which
// kind the compiler takes the place for, asked of the compiler by
// type-is?, and the program looks at the record's own number. If the two
// differ, a program that built has a wrong type in it.
//
// Some functions are for any type, and leave from inside what a call of
// another such function is given. That call names types of its own, and
// what the function leaves with is still held to what it returns.
//
// This file works out by itself which functions are wrong: those that
// set a variable to what its type can't be, those with a variable that
// is always a place and is given none to begin as, and those that leave
// with a place of another type than they return. The compiler must
// build all the others, and must refuse each wrong one, and say why. A
// wrong set alone may be let be where the compiler knows that it is
// never come to: the program says if it is.
//
// Other functions ask: at a line they take a variable for a kind, or
// for a place that is there, which its type alone doesn't say. The
// compiler in schwa takes that where every way that leads to the line
// shows it (schwa/judge.schwa), and refuses it elsewhere. This file
// can't tell which, but it can tell if the compiler is wrong: what was
// refused is left out, and in what was taken each such variable must
// hold what it was taken for, however the program goes.
//
// What was refused is then claimed, by sure or by sure-is. A claim that
// is known to be false is refused as well: so at each line whose claim
// is, the variable must never hold what was claimed.
//
// The programs are the same each time: they are drawn from a count.
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { nodeInstance } from '../host/node/node.mjs';

const compiler = process.argv[2] ?? 'out/schwac.wasm';
const programs = Number(process.argv[3] ?? 48);
const begin = Number(process.argv[4] ?? 1);

let failed = 0;
function fail(message) {
  console.log(`FAIL ${message}`);
  failed++;
  if (failed >= 20) process.exit(1);
}

// Numbers that are the same every run: each program has its own row.
function drawn(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    below: (n) => Math.floor(next() * n),
    one: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
}

// A place's type: its kind, 0 for the family, and whether it may be
// none. There is one of each, so two are the same if they are one.
const layouts = ['def', 'fn', 'gvar', 'sig'];
const types = [0, 1].map((maybe) =>
  layouts.map((_, kind) => ({ kind, maybe })));
const typeOf = (kind, maybe) => types[maybe][kind];
const said = (t) => `(${t.maybe ? '@?' : '@'} ${layouts[t.kind]})`;
const fits = (a, b) =>
  (b.kind === 0 || a.kind === b.kind) && (b.maybe || !a.maybe);
const joined = (a, b) =>
  typeOf(a.kind === b.kind ? a.kind : 0, a.maybe | b.maybe);

// What every program begins with: nine records, three of each kind.
// begin! writes them, the same each time, and draws what they point to.
const prologue = `
(layout def [kind i32] [next (@? def)] [other (@? def)])
(layout fn (sub def) [twin (@? fn)])
(layout gvar (sub def) [to (@ sig)])
(layout sig (sub def) [first (@ def)])
(sum-layout (def d) (def.kind d) [1 fn] [2 gvar] [3 sig])
(buffer fns fn 3)
(buffer gvars gvar 3)
(buffer sigs sig 3)
(layout house [size i32] [door fn] [wall gvar])
(buffer houses house 2)
(var held-0 (@? def) none)
(var held-1 (@ fn) fns)
(buffer cell (@? def) 1)
(var state i32 0)
(var fuel i32 0)
(var bad i32 0)
(var reads i32 0)
(tag (stop-at [d (@ def)] [f (@? fn)]))
(tag (stop-here))

(func (draw [n i32]) -> i32
  (set! state (+ (* state 1103515245) 12345))
  (rem-u (shr-u state 16) n))
(func (coin) -> i32 (draw 2))
(func (burn!) (dec! fuel) (when (< fuel 0) (unreachable)))

(func (any-1) -> (@ fn)
  (case (draw 4)
    [(0) (house.door (+ houses (draw 2)))] [else (+ fns (draw 3))]))
(func (any-2) -> (@ gvar)
  (case (draw 4)
    [(0) (house.wall (+ houses (draw 2)))] [else (+ gvars (draw 3))]))
(func (any-3) -> (@ sig) (+ sigs (draw 3)))
(func (any-0) -> (@ def)
  (case (draw 3) [(0) (any-1)] [(1) (any-2)] [else (any-3)]))
(func (some-0) -> (@? def) (if (draw 4) (any-0) none))
(func (some-1) -> (@? fn) (if (draw 4) (any-1) none))
(func (some-2) -> (@? gvar) (if (draw 4) (any-2) none))
(func (some-3) -> (@? sig) (if (draw 4) (any-3) none))
(func (two-of) -> ((@ def) (@? fn)) (values (any-0) (some-1)))

(func (link! [d (@ def)] [kind i32])
  (set! (def.kind d) kind)
  (set! (def.next d) (some-0))
  (set! (def.other d) (some-0)))
(func (begin! [seed i32])
  (set! state seed)
  (set! fuel 90)
  (set! bad 0)
  (each (f fns 3) (link! f 1) (set! (fn.twin f) (some-1)))
  (each (g gvars 3) (link! g 2) (set! (gvar.to g) (any-3)))
  (each (s sigs 3) (link! s 3) (set! (sig.first s) (any-0)))
  (each (h houses 2)
    (link! (house.door h) 1)
    (set! (fn.twin (house.door h)) (some-1))
    (link! (house.wall h) 2)
    (set! (gvar.to (house.wall h)) (any-3)))
  (set! held-0 (some-0))
  (set! held-1 (any-1))
  (set! (^ cell) (some-0)))
(expose "begin!" begin!)
(expose "some-0" some-0)
(expose "any-0" any-0)
(expose "any-1" any-1)
(expose "some-1" some-1)
(expose "some-2" some-2)
(expose "some-3" some-3)
(func (house-at [i i32]) -> (@ house) (+ houses i))
(expose "house-at" house-at)
(func (first-bad) -> i32 bad)
(expose "first-bad" first-bad)
(func (how-many) -> i32 reads)
(expose "how-many" how-many)

;; What the compiler takes a place for: its kind, 0 for the family, and
;; 4 more if it may be none. type-is? is whether a place would do for
;; the type, so the narrowest are asked first.
(macro (taken-for p)
  (if (type-is? p (@ fn)) 1 (if (type-is? p (@ gvar)) 2
  (if (type-is? p (@ sig)) 3 (if (type-is? p (@ def)) 0
  (if (type-is? p (@? fn)) 5 (if (type-is? p (@? gvar)) 6
  (if (type-is? p (@? sig)) 7 4))))))))

;; Notes a read of a place at one site of the program: the first that is
;; no record, or whose record is of another kind.
(func (saw [p (@? def)] [as i32] [site i32])
  (inc! reads)
  (when (= bad 0)
    (if-some (p p)
      (then
        (when (or (not (<u (- (def.kind p) 1) 3))
                  (and (bit-and as 3) (!= (def.kind p) (bit-and as 3))))
          (set! bad site)))
      (else (when (< as 4) (set! bad site))))))
;; The same of a place that is one, by its number as a field.
(func (saw-kind [kind i32] [as i32] [site i32])
  (inc! reads)
  (when (and (= bad 0) (or (not (<u (- kind 1) 3))
                           (and as (!= kind as))))
    (set! bad site)))

;; What a variable is set to that it can't be: no program that is built
;; may come here, unless it was known that none does.
(macro (wrongly value) (begin (when (= bad 0) (set! bad -1)) value))

;; A read of a variable, which this file works out to be of kind as, too.
(macro (look p as site)
  (begin (static-assert (= (taken-for p) as) "the type is another")
         (saw p as site)))
(macro (look-in field p as site)
  (begin (static-assert (= (taken-for p) as) "the type is another")
         (saw-kind (field p) as site)))

(func inline (same [p (@ T)]) -> (@ T) (any T) p)
(func (same-there [p (@ T)]) -> (@ T) (any T) p)
(func (second [p (@ T)] [q (@ U)]) -> (@ U) (any T U) q)
(macro (itself x) x)
(func inline (either [p (@ T)] [q (@ T)]) -> (@ T) (any T)
  (when (coin) (return q))
  p)
(func inline (later [p (@ T)] [q (@ T)] [n i32]) -> (@ T) (any T)
  (if (> n 0) (then (return_call later q p (- n 1))) (else p)))
(func inline (walk-on [p (@? def)] [n i32]) -> (@? def)
  (if (> n 0)
      (then (return_call walk-on
                         (if-some (q p) (then (def.next q)) (else none))
                         (- n 1)))
      (else p)))
(macro (when-fn (name place) body ...)
  (if-is (it fn place) (then (let ([name it]) body ...))))
(macro (when-fn-is (name place) body ...)
  (when-some (it place) (when-is (name fn it) body ...)))
`;

// Writes a program: helpers, and functions with their names, whether
// each is wrong, and its text.
function written(seed) {
  const r = drawn(seed);
  let fresh = 0;
  let site = 0;
  // whether what is wrong may be written, and what was: 1 is a set, 2 a
  // variable with nothing to begin as, and 4 what a function leaves with
  let lax = false;
  let wrong = 0;
  // whether a function may ask for what only a test before shows
  let asking = false;
  const helpers = [];

  // The names in scope, the nearest last: each has a number of its own,
  // its type, and the number of the variable that was tested, if a test
  // gave it.
  const look = (scope, name) => scope.findLast((b) => b.name === name);
  // the names that can be seen, each once; null is a macro's
  const seen = (scope) =>
    [...new Set(scope.map((b) => b.name))].filter((n) => n)
      .map((n) => look(scope, n));
  const bound = (scope, name, type, of) =>
    [...scope, { name, type, id: ++fresh, of }];
  const narrowed = (scope, b, name, type) => bound(scope, name, type, b.id);
  const named = () => r.chance(0.35) ? r.one(['x', 'y', 'z', 'w', 'v'])
                                     : `n${++fresh}`;
  // one of some names, a variable that was tested before others: it may
  // be the same as the name that the test gave
  const oneOf = (list, scope) => {
    const of = list.filter((b) => scope.some((o) => o.of === b.id));
    return of.length && r.chance(0.6) ? r.one(of) : r.one(list);
  };

  // A value that variable b is set to, in `scope`.
  function valueFor(b, scope, d) {
    if (lax && r.chance(0.04) && (b.type.kind || !b.type.maybe)) {
      wrong |= 1;
      const type = b.type.maybe || (b.type.kind && r.chance(0.5))
        ? `any-${1 + b.type.kind % 3}` : `some-${b.type.kind}`;
      return { text: `(wrongly (${type}))`, type: b.type };
    }
    return expr(b.type, scope, d);
  }
  // The variables that can be set.
  const settable = (scope) => seen(scope).filter((b) => b.type !== 'house');

  // An expression that leaves a place that fits `want`: its text, and
  // the type that the compiler gives it.
  function expr(want, scope, d) {
    const vars = seen(scope).filter((b) =>
      b.type !== 'house' && fits(b.type, want));
    const made = (type) => ({
      text: `(${type.maybe ? 'some' : 'any'}-${type.kind})`, type });
    if (vars.length && r.chance(d > 0 ? 0.4 : 0.65)) {
      const b = r.one(vars);
      return { text: b.name, type: b.type };
    }
    if (want.maybe && r.chance(0.12)) {
      // none has no type of its own: a let gives it the one wanted
      return { text: `(let ([gone ${said(want)} none]) gone)`, type: want };
    }
    // a narrower type than is wanted, or the same
    const type = typeOf(
      want.kind || (r.chance(0.5) ? 0 : r.below(4)),
      want.maybe && r.chance(0.5) ? 1 : 0);
    if (d <= 0) return made(type);
    switch (r.below(19)) {
      case 0: case 1: {
        const a = expr(type, scope, d - 1), b = expr(type, scope, d - 1);
        return { text: `(if ${test(scope, d)} ${a.text} ${b.text})`,
                 type: joined(a.type, b.type) };
      }
      case 2: {
        const vs = settable(scope).filter((b) => fits(b.type, want));
        if (!vs.length) return made(type);
        const b = oneOf(vs, scope);
        const e = valueFor(b, scope, d - 1);
        return { text: `(local.tee ${b.name} ${e.text})`, type: b.type };
      }
      case 3: {
        const body = [stmt(scope, d - 1)];
        const e = expr(want, scope, d - 1);
        return { text: `(begin ${body.join(' ')} ${e.text})`, type: e.type };
      }
      case 4: {
        const a = expr(typeOf(type.kind, 1), scope, d - 1);
        if (!a.type.maybe) return a;
        const b = expr(type, scope, d - 1);
        return { text: `(some-or ${a.text} ${b.text})`,
                 type: joined(typeOf(a.type.kind, 0), b.type) };
      }
      case 5: {
        const hs = helpers.filter((h) => h.type && fits(h.type, want));
        return hs.length ? call(r.one(hs), scope, d) : made(type);
      }
      case 6: {
        const e = expr(typeOf(type.kind, 0), scope, d - 1);
        const was = wrong;
        const o = expr(typeOf(type.kind, 0), scope, d - 1);
        if (o.type === e.type) {
          return { text: r.chance(0.5) ? `(either ${e.text} ${o.text})`
                     : `(later ${e.text} ${o.text} (draw 3))`, type: e.type };
        }
        // what is given is of two types, and is not used after all
        wrong = was;
        return { text: `(same ${e.text})`, type: e.type };
      }
      case 7: {
        const a = expr(type, scope, d - 1), b = expr(type, scope, d - 1);
        return { text: `(select ${a.text} ${b.text} ${test(scope, d)})`,
                 type: joined(a.type, b.type) };
      }
      case 8: case 9: {
        // a field of a record
        if (want.maybe && want.kind === 0) {
          const e = expr(typeOf(r.below(4), 0), scope, d - 1);
          const l = r.chance(0.5) ? 'def' : layouts[e.type.kind];
          return { text: `(${l}.${r.one(['next', 'other'])} ${e.text})`,
                   type: want };
        }
        if (want.maybe && want.kind === 1) {
          return { text: `(fn.twin ${expr(typeOf(1, 0), scope, d - 1).text})`,
                   type: want };
        }
        if (want.kind === 3) {
          return { text: `(gvar.to ${expr(typeOf(2, 0), scope, d - 1).text})`,
                   type: typeOf(3, 0) };
        }
        if (want.kind === 0) {
          return { text: `(sig.first ${expr(typeOf(3, 0), scope, d - 1)
                                       .text})`, type: typeOf(0, 0) };
        }
        return part(want, scope) ?? made(type);
      }
      case 10:
        if (want.kind === 1) return { text: 'held-1', type: typeOf(1, 0) };
        if (want.maybe && want.kind === 0) {
          return { text: r.one(['held-0', '(^ cell)']), type: want };
        }
        return part(want, scope) ?? made(type);
      case 11: case 12:
        return choice(scope, d, (to) => {
          const e = expr(want, to, d - 1);
          const body = r.chance(0.5) ? `${stmt(to, d - 1)} ` : '';
          return { text: body + e.text, type: e.type };
        }) ?? made(type);
      case 13: {
        const [binds, to] = lets(scope, d);
        const s = r.chance(0.6) ? `${stmt(to, d - 1)} ` : '';
        const e = expr(want, to, d - 1);
        return { text: `(let (${binds}) ${s}${e.text})`, type: e.type };
      }
      case 14: {
        if (!want.maybe || want.kind) return made(type);
        return { text: `(walk-on ${expr(want, scope, d - 1).text} ` +
                       `(draw 3))`, type: want };
      }
      case 15: {
        // a block that a jump leaves with a place, whose type is the
        // block's
        const label = { name: `B${++fresh}`, value: true };
        const [a, b] = inside(label, () => {
          const a = expr(type, scope, d - 1);
          return [a, expr(a.type, scope, d - 1)];
        });
        return { text: `(block ${label.name} (when ${test(scope, d)} ` +
                       `(br ${label.name} ${a.text})) ${b.text})`,
                 type: a.type };
      }
      case 16: {
        const row = ['(0)', '(2 3)', 'else'].map((key) => {
          const e = expr(type, scope, d - 1);
          return { text: `[${key} ${e.text}]`, type: e.type };
        });
        return { text: `(case (draw 4) ${row.map((e) => e.text).join(' ')})`,
                 type: row.map((e) => e.type).reduce(joined) };
      }
      default: {
        // what leaves early, and what is thrown
        const e = expr(type, scope, d - 1);
        const s = stmt(scope, d - 1);
        const [text, to] = clause(scope, d);
        const o = expr(type, to, d - 1);
        return { text: `(try ${s} ${e.text} ${text} ${o.text}))`,
                 type: joined(e.type, o.type) };
      }
    }
  }

  // The record in a house that is of the kind wanted, or null.
  function part(want, scope) {
    const hs = seen(scope).filter((b) => b.type === 'house');
    if (!hs.length || want.kind < 1 || want.kind > 2) return null;
    return { text: `(house.${want.kind === 1 ? 'door' : 'wall'} ` +
                   `${r.one(hs).name})`, type: typeOf(want.kind, 0) };
  }

  // A clause of a try as far as its forms, and what they have in scope.
  function clause(scope) {
    if (r.chance(0.4)) return ['(catch_all', scope];
    const [a, b] = [`t${++fresh}`, `t${++fresh}`];
    return [`(catch (stop-at ${a} ${b})`,
            bound(bound(scope, a, typeOf(0, 0)), b, typeOf(1, 1))];
  }

  // A test that is no place.
  function test(scope, d) {
    if (asking && r.chance(0.35)) {
      const [a, b] = [test(scope, d - 1), test(scope, d - 1)];
      return r.one([`(not ${a})`, `(and ${a} ${b})`, `(or ${a} ${b})`]);
    }
    const vs = seen(scope).filter((b) => b.type.kind === 0);
    if (vs.length && r.chance(0.25)) {
      return `(is? ${layouts[1 + r.below(3)]} ${r.one(vs).name})`;
    }
    const ps = seen(scope).filter((b) => b.type.maybe);
    if (ps.length && r.chance(0.2)) return r.one(ps).name;
    if (d > 1 && r.chance(0.2)) {
      return `(def.kind ${expr(typeOf(0, 0), scope, d - 2).text})`;
    }
    return '(coin)';
  }

  // One of the forms that test a place and name it, with branches made
  // by `branch` of what each has in scope; or null.
  function choice(scope, d, branch) {
    const place = seen(scope).filter((b) => b.type !== 'house');
    const was = wrong;
    const from = r.chance(0.85) && place.length ? oneOf(place, scope) : null;
    const e = from ? { text: from.name, type: from.type }
                   : expr(typeOf(0, r.below(2)), scope, d - 1);
    const text = from && r.chance(0.12) ? `(begin ${e.text})` : e.text;
    const b = from && text === e.text ? from
      : seen(scope).find((o) => o.name === text) ?? null;
    // _ is a name too, and it can be tested and named _ again
    const name = r.chance(b?.name === '_' ? 0.7 : 0.1) ? '_' : named();
    const as = (type) => b ? narrowed(scope, b, name, type)
                           : bound(scope, name, type);
    const both = (head, type) => {
      const yes = branch(as(type)), no = branch(scope);
      return { text: `(${head} (then ${yes.text}) (else ${no.text}))`,
               type: joined(yes.type, no.type) };
    };
    const ways = [];
    if (e.type.maybe) ways.push('some');
    if (e.type.kind === 0) ways.push('is', 'case');
    if (!ways.length) {
      // the place is not used after all
      wrong = was;
      return null;
    }
    switch (r.one(ways)) {
      case 'some':
        return both(`if-some (${name} ${text})`, typeOf(e.type.kind, 0));
      case 'is': {
        const kind = 1 + r.below(3);
        return both(`if-is (${name} ${layouts[kind]} ${text})`,
                    typeOf(kind, 0));
      }
      default: {
        const kinds = r.one([[1, 2, 3], [2, 1, 3], [3, 2, 1], [2, 3, 1]]);
        const arms = [];
        let type = null;
        const arm = (head, to) => {
          const made = branch(to);
          type = type ? joined(type, made.type) : made.type;
          arms.push(`[${head} ${made.text}]`);
        };
        const most = e.type.maybe || r.chance(0.4) ? 1 + r.below(2) : 3;
        for (const kind of kinds.slice(0, most)) {
          const n = r.chance(0.15) ? '_' : named();
          arm(`(${n} ${layouts[kind]})`,
              n === '_' ? scope
                : b ? narrowed(scope, b, n, typeOf(kind, 0))
                    : bound(scope, n, typeOf(kind, 0)));
        }
        if (most < 3) arm('else', scope);
        return { text: `(case-is ${text} ${arms.join(' ')})`, type };
      }
    }
  }

  // A let's bindings, and what is in scope after them.
  function lets(scope, d) {
    const binds = [];
    for (let left = 1 + r.below(3); left > 0; left--) {
      const n = named();
      const places = seen(scope).filter((b) => b.type !== 'house');
      const k = r.next();
      if (k < 0.45 && places.length) {
        // another variable's name and no more, or as a wider type
        const b = r.one(places);
        const type = r.chance(0.7) ? b.type
          : typeOf(r.chance(0.5) ? 0 : b.type.kind, b.type.maybe | r.below(2));
        binds.push(type === b.type ? `[${n} ${b.name}]`
                                   : `[${n} ${said(type)} ${b.name}]`);
        scope = bound(scope, n, type);
      } else if (k < 0.55) {
        const type = typeOf(r.below(4), lax && r.chance(0.2) ? 0 : 1);
        if (!type.maybe) wrong |= 2;
        binds.push(!type.maybe || r.chance(0.5)
          ? `[${n} ${said(type)}]` : `[${n} ${said(type)} none]`);
        scope = bound(scope, n, type);
      } else if (k < 0.65) {
        const m = `n${++fresh}`;
        let [of, a, b] = ['(two-of)', typeOf(0, 0), typeOf(1, 1)];
        if (r.chance(0.5)) {
          const e = expr(typeOf(r.below(4), 0), scope, d - 1);
          const o = expr(typeOf(r.below(4), 1), scope, d - 1);
          [of, a, b] = [`(values ${e.text} ${o.text})`, e.type, o.type];
        }
        binds.push(`[(${n} ${m}) ${of}]`);
        scope = bound(bound(scope, n, a), m, b);
      } else {
        const e = expr(typeOf(r.below(4), r.below(2)), scope, d - 1);
        binds.push(`[${n} ${e.text}]`);
        scope = bound(scope, n, e.type);
      }
    }
    return [binds.join(' '), scope];
  }

  // A place of a type that is known as the module is built. A function
  // that is written out has it in its body for a parameter, unless its
  // body sets that, by whatever name.
  function known(t) {
    if (t.maybe && r.chance(0.4)) return 'none';
    const row = `${layouts[t.kind || 1 + r.below(3)]}s`;
    return r.chance(0.5) ? row : `(+ ${row} ${1 + r.below(2)})`;
  }

  // A call of a helper.
  function call(h, scope, d) {
    const given = h.params.map((t) =>
      t === 'house'
        ? seen(scope).find((b) => b.type === 'house')?.name ??
          '(+ houses (draw 2))'
        : r.chance(0.4) ? known(t) : expr(t, scope, d - 1).text);
    const how = h === whole ? '' : r.one(['', '', '', 'inline ', 'call ']);
    return { text: `(${how}${h.name} ${given.join(' ')})`, type: h.type };
  }

  // A read of a place, which says what it is taken for.
  function read(scope) {
    const b = r.one(seen(scope).filter((o) => o.type !== 'house'));
    if (!b) return '(nop)';
    const as = b.type.kind + 4 * b.type.maybe;
    site++;
    if (b.type.maybe || r.chance(0.4)) return `(look ${b.name} ${as} ${site})`;
    const field = `${r.chance(0.5) ? 'def' : layouts[b.type.kind]}.kind`;
    return `(look-in ${field} ${b.name} ${as} ${site})`;
  }

  // Takes a variable for what its type doesn't say: for a place, for one
  // of a kind, or for both. Each is a line of its own, and says at its
  // end how that is claimed.
  function ask(scope) {
    const b = r.one(settable(scope)
      .filter((o) => o.type.maybe || o.type.kind === 0));
    if (!b) return '(nop)';
    const kind = b.type.kind || (b.type.maybe ? r.below(4) : 1 + r.below(3));
    const claim = kind === b.type.kind ? 'sure' : `sure-is ${layouts[kind]}`;
    return `\n(let ([asked ${said(typeOf(kind, 0))} ${b.name}]) ` +
           `(look asked ${kind} ${++site})) ; ${claim} ${b.name}\n`;
  }

  // Statements: some that do something, and reads after them.
  function stmts(scope, d) {
    const row = [];
    for (let left = 1 + r.below(3); left > 0; left--) {
      row.push(stmt(scope, d));
      if (r.chance(0.6)) row.push(read(scope));
    }
    return row.join('\n');
  }

  // The jumps that a statement may make: the loops and blocks around it.
  let around = [];
  function inside(label, make) {
    around.push(label);
    const made = make();
    around.pop();
    return made;
  }

  function stmt(scope, d) {
    if (asking && r.chance(0.3)) return ask(scope);
    if (asking && d > 0 && r.chance(0.12)) {
      return `(when ${test(scope, d)} (return)) ${ask(scope)}`;
    }
    const k = r.next();
    if (d <= 0 || k < 0.10) return read(scope);
    if (k < 0.20) return deep(scope, d);
    if (k < 0.36) {
      const vs = settable(scope);
      if (!vs.length) return read(scope);
      const b = oneOf(vs, scope);
      if (b.type.maybe && r.chance(0.15)) return `(set! ${b.name} none)`;
      const e = valueFor(b, scope, d - 1);
      // by a macro that stands for it, too
      return r.one([() => `(set! ${b.name} ${e.text})`,
                    () => `(set! ${b.name} ${e.text})`,
                    () => `(set! (itself ${b.name}) ${e.text})`,
                    () => `(drop (local.tee ${b.name} ${e.text}))`])();
    }
    if (k < 0.40) {
      // two at once, of variables or of a field and a variable
      const vs = settable(scope);
      if (!vs.length) return read(scope);
      const a = oneOf(vs, scope), b = oneOf(vs, scope);
      const e = valueFor(a, scope, d - 1);
      const field = r.chance(0.4);
      const o = field ? expr(typeOf(0, 1), scope, d - 1)
                      : valueFor(b, scope, d - 1);
      return `(set! (values ${a.name} ${field ? '(^ cell)' : b.name}) ` +
             `(values ${e.text} ${o.text}))`;
    }
    if (k < 0.46) {
      return r.one([
        () => `(set! held-0 ${expr(typeOf(0, 1), scope, d - 1).text})`,
        () => `(set! held-1 ${expr(typeOf(1, 0), scope, d - 1).text})`,
        () => `(set! (^ cell) ${expr(typeOf(0, 1), scope, d - 1).text})`,
        () => `(set! (def.next ${expr(typeOf(0, 0), scope, d - 1).text}) ` +
              `${expr(typeOf(0, 1), scope, d - 1).text})`,
        () => `(set! (gvar.to ${expr(typeOf(2, 0), scope, d - 1).text}) ` +
              `${expr(typeOf(3, 0), scope, d - 1).text})`,
      ])();
    }
    if (k < 0.62) {
      const none = typeOf(0, 0);
      const made = choice(scope, d, (to) =>
        ({ text: stmts(to, d - 1), type: none }));
      return made ? made.text : read(scope);
    }
    if (k < 0.66) {
      // the same forms by a macro
      const vs = seen(scope).filter((b) => b.type.kind === 0);
      if (!vs.length) return read(scope);
      const b = oneOf(vs, scope), name = named();
      if (b.type.maybe && r.chance(0.5)) {
        const it = `it${++fresh}`;
        const to = narrowed(narrowed(scope, b, it, typeOf(0, 0)), b, name,
                            typeOf(1, 0));
        // `it` is the macro's: nothing here can say it
        return `(when-fn-is (${name} ${b.name}) ` +
               `${stmts(hidden(to, it), d - 1)})`;
      }
      const it = `it${++fresh}`;
      const to = bound(narrowed(scope, b, it, typeOf(1, 0)), name,
                       typeOf(1, 0));
      return `(when-fn (${name} ${b.name}) ${stmts(hidden(to, it), d - 1)})`;
    }
    if (k < 0.70) return `(when ${test(scope, d)} ${stmts(scope, d - 1)})`;
    if (k < 0.78) return walk(scope, d);
    if (k < 0.84) {
      // a loop that goes back by a jump, which may set a variable
      const label = { name: `L${++fresh}`, loop: true, scope };
      const body = inside(label, () => stmts(scope, d - 1));
      return `(loop ${label.name} (burn!) ${body} ` +
             `${jump(label, scope, d)})`;
    }
    if (k < 0.87) {
      const [binds, to] = lets(scope, d);
      return `(let (${binds}) ${stmts(to, d - 1)})`;
    }
    if (k < 0.90) {
      const label = { name: `B${++fresh}` };
      const body = inside(label, () => stmts(scope, d - 1));
      return `(block ${label.name} ${body} ${jump(label, scope, d)} ` +
             `${read(scope)})`;
    }
    if (k < 0.92 && around.some((l) => !l.value)) {
      return jump(r.one(around.filter((l) => !l.value)), scope, d);
    }
    if (k < 0.93) return leave(scope, d);
    if (k < 0.96) {
      const [text, to] = clause(scope, d);
      const throws = r.one([
        '(when (coin) (throw stop-here))',
        `(when (coin) (throw stop-at ${expr(typeOf(0, 0), scope, 0).text} ` +
        `${expr(typeOf(1, 1), scope, 0).text}))`]);
      return `(try ${stmts(scope, d - 1)} ${throws} ${stmt(scope, d - 1)} ` +
             `${text} ${stmts(to, d - 1)}))`;
    }
    const hs = helpers.filter((h) => !h.type);
    return hs.length ? call(r.one(hs), scope, d).text : read(scope);
  }

  // What goes wrong most: a variable that was tested, and what that gave
  // tested again, set while the names are still read, with all of that
  // in a loop, a try, a let or none.
  function deep(scope, d) {
    const vs = seen(scope).filter((b) => b.type.kind === 0);
    if (!vs.length) return read(scope);
    const b = oneOf(vs, scope);
    const heads = [];
    let from = b;
    if (b.type.maybe) {
      const name = `n${++fresh}`;
      heads.push(`if-some (${name} ${b.name})`);
      scope = narrowed(scope, b, name, typeOf(0, 0));
      from = look(scope, name);
    } else {
      const name = `n${++fresh}`;
      heads.push(`let ([${name} ${b.name}])`);
      scope = bound(scope, name, b.type);
      if (r.chance(0.5)) from = look(scope, name);
    }
    const name = `n${++fresh}`;
    const kind = 1 + r.below(3);
    heads.push(`if-is (${name} ${layouts[kind]} ${from.name})`);
    scope = narrowed(scope, from, name, typeOf(kind, 0));
    const body = () => {
      const older = settable(scope).filter((o) =>
        [from.id, b.id].includes(o.id));
      const o = older.length ? oneOf(older, scope) : null;
      const label = around.findLast((l) => l.loop &&
        o && look(l.scope, o.name)?.id === o.id);
      let set = read(scope);
      if (label && r.chance(0.5)) {
        const at = look(label.scope, o.name);
        const e = valueFor(at, scope, d - 1);
        set = `(when (coin) (br ${label.name} ${o.name} ${e.text}))`;
      } else if (o) {
        const e = valueFor(o, scope, d - 1);
        set = r.chance(0.7) ? `(set! ${o.name} ${e.text})`
          : `(drop (local.tee ${o.name} ${e.text}))`;
      }
      return `${stmts(scope, d - 1)} ${set}\n` +
             `(look ${name} ${kind} ${++site}) ${stmt(scope, d - 1)}`;
    };
    const wraps = [
      body,
      () => `(for (i 0 2) (burn!) ${body()})`,
      () => `(try ${body()} (catch_all ${read(scope)}))`,
      () => {
        const label = { name: `L${++fresh}`, loop: true, scope };
        const text = inside(label, body);
        return `(loop ${label.name} (burn!) ${text} ` +
               `${jump(label, scope, d)})`;
      },
    ];
    const inner = `${r.one(wraps)()}\n(look ${name} ${kind} ${++site})`;
    return heads.reduceRight((text, head) =>
      head.startsWith('let') ? `(${head} ${text})`
                             : `(${head} (then ${text}))`, inner);
  }

  // The same names, but for one that nothing here can say.
  function hidden(scope, name) {
    return scope.map((b) => b.name === name ? { ...b, name: null } : b);
  }

  // A jump to a loop or out of a block, taken or not. One to a loop may
  // set a variable on the way, by its name where the loop begins.
  function jump(label, scope, d) {
    const vs = label.loop ? settable(label.scope) : [];
    let more = '';
    if (vs.length && r.chance(0.7)) {
      const b = oneOf(vs, label.scope);
      more = b.type.maybe && r.chance(0.2)
        ? ` ${b.name} none`
        : ` ${b.name} ${valueFor(b, scope, d - 1).text}`;
    }
    return `(when (coin) (br ${label.name}${more}))`;
  }

  // A return, or a helper's call of itself in its own place: where it is
  // written out, that sets its parameters and goes back to its start.
  let whole = null;
  function leave(scope, d) {
    if (whole.helper && r.chance(0.6)) {
      const { text } = call(whole, scope, d);
      return `(when (coin) (burn!) (return_call ${text.slice(1)})`;
    }
    const e = whole.type ? ` ${expr(whole.type, scope, d - 1).text}` : '';
    return `(when (coin) (return${e}))`;
  }

  // A walk of a list by one of the prelude's forms.
  function walk(scope, d) {
    const name = named();
    const vs = settable(scope).filter((b) => b.type.maybe ||
                                             b.type.kind === 0);
    const kind = 1 + r.below(3);
    if (!vs.length || r.chance(0.2)) {
      return `(while-is (${name} ${layouts[kind]} (some-0)) (burn!) ` +
             `${stmts(bound(scope, name, typeOf(kind, 0)), d - 1)})`;
    }
    const b = oneOf(vs, scope);
    const is = b.type.kind === 0 && (!b.type.maybe || r.chance(0.4));
    const type = typeOf(is ? kind : b.type.kind, 0);
    const to = narrowed(scope, b, name, type);
    const step = valueFor(b, to, d - 1);
    return `(${is ? 'while-is' : 'while-some'} (${name}` +
           `${is ? ` ${layouts[kind]}` : ''} ${b.name} ${step.text}) ` +
           `(burn!) ${stmts(to, d - 1)})`;
  }

  // A function: its head's parameters by name, and its body.
  function func(f, inline, d) {
    const { name, params, type } = f;
    whole = f;
    around = [];
    wrong = 0;
    let scope = [];
    const names = r.chance(0.5) ? ['x', 'y', 'z'] : ['p', 'q', 'o'];
    params.forEach((t, i) => { scope = bound(scope, names[i], t); });
    const head = params.map((t, i) =>
      `[${names[i]} ${t === 'house' ? '(@ house)' : said(t)}]`).join(' ');
    const body = [stmts(scope, d)];
    if (type) body.push(expr(type, scope, d - 1).text);
    return `(func ${inline ? 'inline ' : ''}(${name} ${head})` +
           `${type ? ` -> ${said(type)}` : ''}\n${body.join('\n')})`;
  }

  // A function for any type, given p of one and q of another, that
  // returns the first. It leaves at times from inside an operand, with
  // the first, or with the second where it is to be wrong.
  function forAny(name, inline, bad) {
    const of = (v, d) => {
      if (d <= 0) return v === 'T' ? 'p' : 'q';
      const other = v === 'T' ? 'U' : 'T';
      return r.one([
        () => v === 'T' ? 'p' : 'q',
        () => `(same ${of(v, d - 1)})`,
        () => `(same-there ${of(v, d - 1)})`,
        () => `(second ${of(other, d - 1)} ${of(v, d - 1)})`,
        () => `(if (coin) ${of(v, d - 1)} ${of(v, d - 1)})`,
        () => `(begin (when (coin) ${left('T', d - 1)}) ${of(v, d - 1)})`,
        () => `(if (coin) (then ${left('T', d - 1)}) ` +
              `(else ${of(v, d - 1)}))`,
      ])();
    };
    const left = (v, d) => r.chance(0.5) ? `(return ${of(v, d)})`
      : `(return_call second ${of(v === 'T' ? 'U' : 'T', d)} ${of(v, d)})`;
    const v = r.one(['T', 'U']);
    const inner = `(begin (when (coin) ${left(bad ? 'U' : 'T', 1)}) ` +
                  `${of(v, 2)})`;
    const given = r.one([
      `(same ${inner})`, `(same-there ${inner})`,
      `(second ${of('T', 1)} ${inner})`, `(second ${inner} ${of('U', 1)})`]);
    return `(func ${inline ? 'inline ' : ''}(${name} [p (@ T)] [q (@ U)])` +
           ` -> (@ T) (any T U)\n(drop ${given})\n${of('T', 3)})`;
  }

  // A call of one, with what it returns read as what it was given first.
  // Any record will do for a def, so a wrong one is given another there.
  function askAny(name, bad) {
    const a = bad ? 1 + r.below(3) : r.below(4);
    const b = (a + 1 + r.below(3)) % 4;
    return `(let ([n0 (${name} (any-${a}) (any-${b}))]) ` +
           `(look n0 ${a} ${++site}))`;
  }

  const out = [];
  for (let j = 0, most = 2 + r.below(3); j < most; j++) {
    const params = [];
    for (let left = 1 + r.below(3); left > 0; left--) {
      params.push(r.chance(0.1) && !params.includes('house')
        ? 'house' : typeOf(r.chance(0.6) ? 0 : r.below(4), r.below(2)));
    }
    const type = r.chance(0.3) ? null
      : typeOf(r.chance(0.5) ? 0 : r.below(4), r.below(2));
    const h = { name: `h${j}`, params, type, helper: true };
    out.push(func(h, r.chance(0.75), 2));
    helpers.push(h);
  }
  lax = true;
  const mains = [];
  for (let k = 0; k < 14; k++) {
    const params = [typeOf(0, 1), typeOf(0, 0),
                    r.chance(0.3) ? 'house' : typeOf(1, 0)];
    const text = func({ name: `m${k}`, params, type: null }, false, 3);
    mains.push({ name: `m${k}`, text, wrong, house: params[2] === 'house' });
  }
  for (const bad of [0, 0, 4]) {
    const inline = r.chance(0.5), name = `m${mains.length}`;
    const any = `any-${name}`;
    const turns = [1, 2, 3].map(() => askAny(any, bad)).join(' ');
    mains.push({ name, wrong: bad, house: false, for: inline ? name : any,
                 text: `${forAny(any, inline, bad)}\n(func (${name} ` +
                       `[x (@? def)] [y (@ def)] [z (@ fn)])\n${turns})` });
  }
  lax = false;
  asking = true;
  const asks = [];
  for (let k = 0; k < 14; k++) {
    const params = [typeOf(0, 1), typeOf(0, 0), typeOf(r.below(4), 1)];
    const name = `a${k}`;
    asks.push({ name, text: func({ name, params, type: null }, false, 3),
                third: params[2].kind });
  }
  return { helpers: out.join('\n'), mains, asks };
}

// Puts a program in lines that a message can name.
function placed(name, forms, mains) {
  return `(module (out narrowing ${name})\n  (import (ggg base)))\n` +
    prologue + forms + '\n' + mains.map((m) =>
      `${m.text}\n(expose "${m.name}" ${m.name})\n`).join('');
}

// Builds a file, and returns what the compiler said, or null. It is
// built here, and not by a process of its own, which takes longer.
const module = await WebAssembly.compile(readFileSync(compiler));
const libraries = new Map();
function build(path) {
  let made;
  const bytes = (at, n) => new Uint8Array(made.memory.buffer, at, n);
  const string = (at) => new TextDecoder().decode(bytes(at + 4,
    new Uint32Array(made.memory.buffer, at, 1)[0]).slice());
  const read = (name) => {
    if (name === path) return readFileSync(name);
    if (!libraries.has(name)) libraries.set(name, readFileSync(name));
    return libraries.get(name);
  };
  const lines = [];
  made = nodeInstance(module, [path, path.replace(/\.schwa$/, '.wasm')],
                      undefined, {
    host: { log: (at) => { lines.push(string(at)); } },
    file: {
      size: (at) => read(string(at)).length,
      read(at, to, n) {
        const from = read(string(at)).subarray(0, n);
        bytes(to, from.length).set(from);
        return from.length;
      },
      put: (h, at, n) => n,
    },
  });
  return made.main() === 0 ? null : lines.join('\n').trim();
}

const count = { right: 0, wrong: 0, reads: 0, chez: 0, never: 0,
                asked: 0, taken: 0, untrue: 0 };

// Calls the functions of a file that is built, with records drawn for
// each call, and says of each the first read whose record is not what
// its type says.
function run(path, mains, seed) {
  const bytes = readFileSync(path.replace(/\.schwa$/, '.wasm'));
  const e = new WebAssembly.Instance(new WebAssembly.Module(bytes), {})
    .exports;
  for (const m of mains) {
    for (let turn = 1; turn <= 12; turn++) {
      e['begin!'](turn * 7919 + seed);
      const given = [e['some-0'](), e['any-0'](),
                     m.house ? e['house-at'](turn & 1)
                       : e[m.third === undefined ? 'any-1'
                                                 : `some-${m.third}`]()];
      try {
        e[m.name](...given);
      } catch (x) {
        // it threw, or its loops ran out of the turns that they have
        if (!(x instanceof WebAssembly.Exception) &&
            x.message !== 'unreachable') {
          fail(`${path}: (${m.name} ${given.join(' ')}): ${x.message}`);
        }
      }
      if (e['first-bad']()) {
        fail(`${path}: (${m.name} ${given.join(' ')}), turn ${turn}: the ` +
             `read ${e['first-bad']()} finds a record of another kind than ` +
             'its type says');
        break;
      }
    }
  }
  count.reads += e['how-many']();
}

// Builds a file of lines until all of it is taken: each line that is
// refused is put anew by `instead`. It must be one that may be, and be
// refused for that.
function taken_of(path, lines, may, why, instead) {
  for (;;) {
    writeFileSync(path, lines.join('\n'));
    const text = build(path);
    if (!text) return;
    const at = [...text.matchAll(/^\S+\.schwa:(\d+): (.*)$/gm)];
    const others = at.filter(([, line, what]) =>
      !may(line - 1) || !why.test(what));
    if (!at.length || others.length) {
      fail(`${path} is refused, and not for what it asks:\n` +
           (others[0]?.[0] ?? text.split('\n').slice(0, 4).join('\n')));
      return;
    }
    for (const i of new Set(at.map(([, line]) => line - 1))) {
      lines[i] = instead(i);
    }
  }
}

// Every eighth program is built by the compiler that Chez runs, too.
function byChez(path) {
  const ran = spawnSync('scheme', ['--script', 'meta/build.ss', path,
                                   'narrowing-chez'], { encoding: 'utf8' });
  if (ran.status !== 0) {
    fail(`the Chez compiler doesn't build ${path}:\n` +
         (ran.stdout + ran.stderr).trim());
  } else if (!readFileSync('out/narrowing-chez.wasm').equals(
               readFileSync(path.replace(/\.schwa$/, '.wasm')))) {
    fail(`the compilers build ${path} differently`);
  }
  count.chez++;
}

mkdirSync('out/narrowing', { recursive: true });
for (let seed = begin; seed < begin + programs; seed++) {
  const { helpers, mains, asks } = written(seed);
  const right = mains.filter((m) => !m.wrong);
  const wrong = mains.filter((m) => m.wrong);
  const path = `out/narrowing/r${seed}.schwa`;
  writeFileSync(path, placed(`r${seed}`, helpers, right));
  count.right += right.length;
  count.wrong += wrong.length;
  const refused = build(path);
  if (refused) {
    fail(`${path} is right, and is refused:\n` +
         refused.split('\n').slice(0, 4).join('\n'));
    continue;
  }
  run(path, right, seed);

  // every wrong one is refused, each by its own words
  const let_be = [];
  if (wrong.length) {
    const bad = `out/narrowing/w${seed}.schwa`;
    writeFileSync(bad, placed(`w${seed}`, helpers, wrong));
    const text = build(bad) ?? '';
    for (const m of wrong) {
      const said = text.split('\n').find((line) =>
        line.includes(`: ${m.for ?? m.name}: `)) ?? '';
      const set = / (wants|is) .*\(@\??\s\w+\).*, (has|and is given) /;
      const unset = / can't be none, and is given no first value/;
      const left = / return wants |: second returns .*this function returns /;
      if (!said && m.wrong === 1) { let_be.push(m); continue; }
      if (!(m.wrong & 1 && set.test(said)) &&
          !(m.wrong & 2 && unset.test(said)) &&
          !(m.wrong & 4 && left.test(said))) {
        fail(`${bad}: ${m.name} sets a variable to what its type can't be, ` +
             'or gives it nothing to begin as, or leaves with another type ' +
             `than it returns, and is not refused for it: ${
               said || 'nothing is said'}`);
        break;
      }
    }
  }
  // but where a wrong set is let be, it must be one that is never come to
  if (let_be.length) {
    const never = `out/narrowing/n${seed}.schwa`;
    writeFileSync(never, placed(`n${seed}`, helpers, let_be));
    const text = build(never);
    if (text) fail(`${never}: ${text.split('\n')[0]}`);
    else run(never, let_be, seed);
    count.never += let_be.length;
  }

  // what is asked and refused is left out, a line each, until all of it
  // is taken; what is refused must be a line that asks
  const asked = `out/narrowing/a${seed}.schwa`;
  const lines = placed(`a${seed}`, helpers, asks).split('\n');
  const asks_at = (i) => lines[i]?.startsWith('(let ([asked ');
  count.asked += lines.filter((_, i) => asks_at(i)).length;
  const claims = new Map();
  taken_of(asked, lines, asks_at, /./, (i) => {
    claims.set(i, lines[i].split(' ; ')[1]);
    return '(nop)';
  });
  count.taken += lines.filter((_, i) => asks_at(i)).length;
  run(asked, asks, seed);

  // and each that was refused is claimed, on a way that leads nowhere
  // else, for what is claimed is believed from there on
  const claimed = `out/narrowing/c${seed}.schwa`;
  for (const [i, claim] of claims) {
    lines[i] = `(when (coin) (drop (${claim})) (return))`;
  }
  lines[0] = lines[0].replace(`a${seed})`, `c${seed})`);
  const untrue = new Set();
  taken_of(claimed, lines, (i) => claims.has(i),
           /: this is \w+, whenever it is come to/, (i) => {
    untrue.add(i);
    const [, kind, name] = claims.get(i).match(/^sure(?:-is (\w+))? (\S+)$/);
    return `(when ${kind ? `(is? ${kind} ${name})` : name} (set! bad ${i}))`;
  });
  for (const i of claims.keys()) if (!untrue.has(i)) lines[i] = '(nop)';
  writeFileSync(claimed, lines.join('\n'));
  const text = build(claimed);
  if (text) fail(`${claimed}: ${text.split('\n')[0]}`);
  else run(claimed, asks, seed);
  count.untrue += untrue.size;
  if (seed % 8 === 0 && compiler === 'out/schwac.wasm') {
    byChez(path);
    byChez(asked);
  }
}
if (failed) process.exit(1);
console.log(`of ${count.right + count.wrong} functions written at random, ` +
            `${count.wrong} set a variable to what its type can't be, or ` +
            'begin one that is always a place as none, or leave with ' +
            'another type than they return, and are refused, but for ' +
            `${count.never} where that is never come to. And of ` +
            `${count.asked} times that a variable is taken for what only ` +
            `the code before it can show, ${count.taken} are taken; of ` +
            `the others ${count.untrue} are known to be false, and are; ` +
            'in all ' +
            `that is taken, ${count.reads} reads find the record that the ` +
            `type says. ${count.chez} programs are the same bytes by both ` +
            'compilers');
