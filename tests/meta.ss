;;; tests/meta.ss — checks schwa's own rules: that the meta layer refuses
;;; what a library may not do, and says so.
;;;
;;;   scheme --script tests/meta.ss
;;;
;;; Each check makes a library from forms given here and expands its
;;; functions; the meta layer must refuse it with a message that holds
;;; the words given, or accept it where none are.

(load "meta/load.ss")

(define failed 0)
(define checked 0)

(define (contains? s part)
  (let ([n (string-length part)])
    (let loop ([i 0])
      (cond [(> (+ i n) (string-length s)) #f]
            [(string=? (substring s i (+ i n)) part) #t]
            [else (loop (+ i 1))]))))

;; Makes the library named from its header's clauses and its forms, and
;; expands the functions it defines. With no layer among the clauses it
;; is a module's top file, as an app's is.
(define (library! name clauses . forms)
  (let ([lib (load-library-forms!
              name "a test"
              `((,(if (assq 'layer clauses) 'library 'module) ,name
                 ,@clauses)
                ,@forms))])
    (vector-for-each
     (lambda (d) (when (and (fn? d) (fn-body d)) (expand-fn! d)))
     (hashtable-values (lib-defs lib)))))

;; Checks that thunk is refused with a message that holds words, or
;; accepted if words is #f.
(define (check what words thunk)
  (set! checked (+ checked 1))
  (let ([message (guard (c [#t (condition-text c)]) (thunk) #f)])
    (unless (if words
                (and message (contains? message words))
                (not message))
      (set! failed (+ failed 1))
      (printf "FAIL ~a: ~a\n" what (or message "it was accepted")))))

;; A check of a library that uses the kit below: its imports, then its
;; forms.
(define (check-user what words imports . forms)
  (check what words
         (lambda ()
           (apply library! `(tests meta ,(sym "user-" checked))
                  `((import ,@imports))
                  forms))))

;; The libraries that the checks import.
(library! '(tests meta part) '((layer 100) (export handed))
  '(func (handed) -> i32 3))

(library! '(tests meta kit)
  '((layer 100)
    (import (tests meta part))
    (export shown also pt count reveal twice reset! pick on-event
            handed))
  '(func (shown) -> i32 1)
  '(func (also) -> i32 2)
  '(func (hidden) -> i32 3)
  '(layout pt [x f32] [y f32])
  '(var count i32 0)
  '(var n f32 5.0)
  '(macro (reveal) (hidden))
  '(macro (twice x) (+ x x))
  '(macro (reset!) (set! count 0))
  '(macro pick
     [(pick 'first a b) a]
     [(pick 'second a b) b])
  '(hook (on-event [what i32])))

(library! '(tests meta other) '((layer 100) (export shown))
  '(func (shown) -> i32 10))

(library! '(tests meta shapes) '((layer 100) (export dot))
  '(struct dot [x f32] [y f32]))

(define kit '(tests meta kit))

;;; ---------------------------------------------------------------- layers

(check "a library imports the layers below it" #f
  (lambda ()
    (library! '(tests meta low) '((layer 40) (import (ggg math) (ggg host)))
      '(func (f [x f32]) -> f32 (host-log "hello") (sin x)))))
(check "and its own layer" #f
  (lambda ()
    (library! '(tests meta beside) '((layer 30) (import (ggg math)))
      '(func (f [x f32]) -> f32 (sin x)))))
(check "it may not import a layer above it" "may not import"
  (lambda ()
    (library! '(tests meta up) '((layer 0) (import (ggg host))))))
(check "a module's top file imports any layer" #f
  (lambda ()
    (library! '(tests meta app) '((import (ggg host) (ggg shell)))
      '(func (f) (host-log "hello")))))
(check "and nothing imports it" "which nothing imports"
  (lambda ()
    (library! '(tests meta under)
              '((layer 1000) (import (tests meta app))))))
(check "nor another module's top file" "which nothing imports"
  (lambda ()
    (library! '(tests meta beside-app) '((import (tests meta app))))))
(check "a library says its layer" "says its layer"
  (lambda ()
    (load-library-forms! '(tests meta bare) "a test"
                         '((library (tests meta bare))))))
(check "a module's top file has none" "has no layer"
  (lambda ()
    (load-library-forms! '(tests meta high) "a test"
                         '((module (tests meta high) (layer 5))))))
(check "and exports nothing" "exports nothing"
  (lambda ()
    (load-library-forms! '(tests meta giving) "a test"
                         '((module (tests meta giving) (export f))
                           (func (f) -> i32 1)))))
(check "a file begins as a library or a module" "doesn't begin"
  (lambda ()
    (load-library-forms! '(tests meta odd) "a test"
                         '((program (tests meta odd))))))
(check "a layer is a number" "a layer is a whole number"
  (lambda ()
    (library! '(tests meta named) '((layer gfx)))))
(check "imports may not go in a circle" "circle"
  (lambda () (load-library! '(tests fixtures circle))))
(check "a library is a file" "no file"
  (lambda () (load-library! '(tests fixtures nowhere))))

;;; ---------------------------------------------------------------- names

(check-user "a library names what it imports" #f (list kit)
  '(func (f) -> i32 (+ (shown) (also))))
(check-user "what a library doesn't export stays its own" "not defined"
  (list kit)
  '(func (f) -> i32 (hidden)))
(check-user "a library may use a name that another keeps to itself" #f
  (list kit)
  '(func (hidden) -> i32 30)
  '(func (f) -> i32 (hidden)))
(check-user "only gives the names listed" "not defined"
  `((only ,kit shown))
  '(func (f) -> i32 (also)))
(check-user "except gives the others" #f
  `((except ,kit shown) (tests meta other))
  '(func (f) -> i32 (+ (shown) (also))))
(check-user "two imports may give a name two meanings, if none uses it" #f
  `(,kit (tests meta other))
  '(func (f) -> i32 (also)))
(check-user "and where one does, it is neither's"
  "shown is not defined: (tests meta kit) and (tests meta other) both \
   export it: import (except (tests meta other) shown)"
  `(,kit (tests meta other))
  '(func (f) -> i32 (shown)))
(check "nor can it be exported"
  "which it neither defines nor imports: (tests meta kit) and"
  (lambda ()
    (library! '(tests meta both)
      `((layer 100) (import ,kit (tests meta other)) (export shown)))))
(check-user "one that is named goes before" #f
  `(,kit (only (tests meta other) shown))
  '(func (f) -> i32 (shown)))
(check-user "whichever comes first" #f
  `((only (tests meta other) shown) ,kit)
  '(func (f) -> i32 (shown)))
(check-user "but two that are named may not" "comes from both"
  `((only ,kit shown) (only (tests meta other) shown)))
(check-user "a file's own definition goes before a library's" #f
  (list kit)
  '(func (f) -> i32 (shown 1))
  '(func (shown [n i32]) -> i32 n))
(check-user "in all of the file: before it, it is not the library's"
  "shown is not defined"
  (list kit)
  '(const early (shown))
  '(const shown 5))
(check-user "and before two libraries'" #f
  `(,kit (tests meta other))
  '(func (f) -> i32 (shown 1))
  '(func (shown [n i32]) -> i32 n))
(check-user "but not if the import names it"
  "(only (tests meta kit) ...) names it"
  `((only ,kit shown))
  '(func (shown) -> i32 0))
(check-user "nor if a macro's use defines it"
  "from (tests meta kit), and can't be defined: import (except \
   (tests meta kit) handed), or (only (tests meta kit) name ...)"
  (list kit)
  '(macro (giving name) (func (name) -> i32 0))
  '(giving handed))
(check-user "schwa's own words can't be defined" "schwa's own"
  '()
  '(func (when) -> i32 0))
(check "an export must be there" "neither defines nor imports"
  (lambda ()
    (library! '(tests meta gives) '((layer 100) (export nothing)))))
(check-user "a kit hands on what its part exports" #f (list kit)
  '(func (f) -> i32 (handed)))
(check-user "a layout's name exports its fields" #f (list kit)
  '(func (f [p (@ pt)]) -> f32 (+ (pt.x p) (f32 (size-of pt)))))
(check-user "a layout isn't a value" "not a value" (list kit)
  '(func (f) -> i32 pt))

;;; ---------------------------------------------------------------- macros
;;; The kit's n is a float that it keeps to itself, so a name that came
;;; to mean it where an i32 is wanted would be refused.

(check-user "a macro writes names of its own library" #f (list kit)
  '(func (f) -> i32 (reveal)))
(check-user "they don't mean its user's" #f (list kit)
  '(func (hidden) -> f32 0.5)
  '(func (f) -> i32 (reveal)))
(check-user "an operand keeps its user's meaning" #f (list kit)
  '(var n i32 1)
  '(func (f) -> i32 (twice (+ n 1))))
(check-user "a bare one too" #f (list kit)
  '(var n i32 1)
  '(func (f) -> i32 (twice n)))
(check-user "a macro doesn't take its user's names" "no word of its own"
  '((ggg math))
  '(macro (grab) (+ x 1))
  '(func (f [x i32]) -> i32 (grab)))
(check-user "unless it says that they are its user's" #f '((ggg math))
  '(macro (grab) (user x) (+ x 1))
  '(func (f [x i32]) -> i32 (grab)))
(check-user "and then they are not its own library's" "wants i32" (list kit)
  '(var n i32 1)
  '(macro (grab) (user count) count)
  '(func (f [count f32]) -> i32 (grab)))
(check-user "it may make its user a variable" #f '((ggg math))
  '(macro (with-it value body ...)
     (user it)
     (let ([it value]) body ...))
  '(func (f [x i32]) -> i32 (with-it (+ x 1) (* it it))))
(check-user "or a block to leave" #f '((ggg math))
  '(macro (until-done body ...)
     (user done)
     (block done (loop again body ... (br again))))
  '(func (f [x i32]) -> i32
     (until-done (when (> x 10) (br done)) (inc! x))
     x))
(check-user "a block that it doesn't say is its own" "no block"
  '((ggg math))
  '(macro (until-done body ...)
     (block done (loop again body ... (br again))))
  '(func (f [x i32]) -> i32
     (until-done (when (> x 10) (br done)) (inc! x))
     x))
(check-user "what it says are its user's are words" "names words"
  '((ggg math))
  '(macro (grab) (user 5) 1)
  '(func (f) -> i32 (grab)))
(check-user "a name is joined from parts" #f '((ggg math))
  '(var count-a i32 1)
  '(var count-2 i32 2)
  '(macro (count-of which) count-<which>)
  '(func (f) -> i32 (+ (count-of a) (count-of 2) (count-of "a"))))
(check-user "which are names, numbers and strings" "no part of a name"
  '((ggg math))
  '(var count-a i32 1)
  '(macro (count-of which) count-<which>)
  '(func (f) -> i32 (count-of (a b))))
(check-user "a string is joined from parts too" #f '((ggg math))
  '(macro (named thing ...)
     (begin
       (const name-of-<thing> "the <thing>")
       (static-assert (= (size-of names) 8) "two of them"))
     ...)
  '(data names i32 "a" "b")
  '(named cat dog)
  '(func (f) -> i32 (= name-of-cat name-of-dog)))
(check-user "a joined name is defined" "not defined" '((ggg math))
  '(macro (count-of which) count-<which>)
  '(func (f) -> i32 (count-of a)))
(check-user "no macro has the name of a word that defines"
  "a word that defines" '()
  '(macro (table name value ...) (data name i32 value ...))
  '(table primes 2 3 5))
(check-user "a macro among definitions writes definitions" #f
  '((ggg math))
  '(macro (rows count name ...)
     (begin
       (buffer <name>s f32 count)
       (macro (<name>-at i) (^ (+ <name>s i))))
     ...)
  '(rows 8 x y)
  '(func (f [i i32]) -> f32
     (set! (x-at i) 1.0)
     (+ (x-at i) (y-at i))))
(library! '(tests meta makes) '((layer 100) (export))
  '(macro (counters name ...)
     (begin (var count-<name> i32 0) (export count-<name>))
     ...)
  '(counters hits misses))
(check-user "and may export them" #f '((tests meta makes))
  '(func (f) -> i32 (+ count-hits count-misses)))
(check-user "which a module's top file doesn't" "exports nothing"
  '((ggg math))
  '(var mine i32 0)
  '(export mine))
(check-user "which are the library's own" "defined twice" '((ggg math))
  '(macro (counter name) (var name i32 0))
  '(counter hits)
  '(counter hits))
(check-user "and nothing else" "not a definition" '((ggg math))
  '(macro (wrong) (+ 1 2))
  '(wrong))
(check-user "a rule is chosen by its pattern" #f (list kit)
  '(func (f [x i32] [y f32]) -> f32 (drop (pick first x y)) (pick second x y)))
(check-user "a use must fit a pattern" "no pattern that this fits"
  (list kit)
  '(func (f [x i32]) -> i32 (pick third x x)))
(check-user "what took many wants its ..." "wants ..." '()
  '(macro (all x ...) (+ x))
  '(func (f) -> i32 (all 1 2)))
(check-user "a macro that uses itself ends by a known test" #f '()
  '(macro (power x n) (static-if (> n 0) (* x (power x (- n 1))) 1))
  '(func (f [x f32]) -> f32 (power x 3)))
(check-user "static-assert refuses what doesn't hold" "rgb takes"
  '((ggg gfx))
  '(func (f) -> i64 (rgb #x1000000)))
(check-user "and what isn't known" "must be known" '((ggg gfx))
  '(func (f [n i64]) -> i64 (rgb n)))

;;; ---------------------------------------------------------------- functions

(check-user "a function's value is taken as its signature" #f '()
  '(signature (op [a i32]) -> i32)
  '(func (twice [a i32]) -> i32 (* a 2))
  '(func (through [g op]) -> i32 (op g 3))
  '(func (f) -> i32 (through (function op twice))))
(check-user "a function of another shape is refused"
  "is not of the kind op" '()
  '(signature (op [a i32]) -> i32)
  '(func (half [a f32]) -> f32 (* a 0.5))
  '(func (f) -> i32 (function op half)))
(check-user "function takes a signature" "is not a signature" '()
  '(func (twice [a i32]) -> i32 (* a 2))
  '(func (f) -> i32 (function twice twice)))
(check-user "a call through a value takes what the signature says"
  "takes 1" '()
  '(signature (op [a i32]) -> i32)
  '(func (f [g op]) -> i32 (op g 3 4)))
(check-user "a function's name alone is not its value" "is not a value" '()
  '(func (twice [a i32]) -> i32 (* a 2))
  '(func (f) -> i32 twice))
(check-user "a signature has no body" "has no body" '()
  '(signature (op [a i32]) -> i32 a))

(check-user "a call of a function that never returns is any value" #f
  '()
  '(func (stop) -> never (unreachable))
  '(func (f [n i32]) -> f32 (if n 1.5 (stop))))
(check-user "one that says so must not come to an end" "never to return"
  '()
  '(func (stop [n i32]) -> never (drop n)))
(check-user "nor return" "never to return" '()
  '(func (stop) -> never (return)))
(check-user "a literal beside a jump has the type its place wants" #f '()
  '(func (stop) -> never (unreachable))
  '(func (f [n i32]) -> i64 (if n 5 (stop))))

;;; ---------------------------------------------------------------- values

(define two '(func (two) -> (i32 i32) (values 1 2)))

(check-user "a function returns several values" #f '()
  two
  '(func (f) -> i32 (let ([(a b) (two)]) (+ a b))))
(check-user "as many as it says" "wants (i32 i32)" '()
  '(func (two) -> (i32 i32) 1))
(check-user "names take as many values as there are" "names 3 values" '()
  two
  '(func (f) -> i32 (let ([(a b c) (two)]) a)))
(check-user "several values are not left unused" "unused" '()
  two
  '(func (f) (two)))
(check-user "an operator takes one value" "several values" '()
  two
  '(func (f) -> i32 (+ (two) 1)))
(check-user "a call is given as many values as it takes" "takes 1" '()
  two
  '(func (one [a i32]) -> i32 a)
  '(func (f) -> i32 (one (two))))
(check-user "and of its types" "is given (i32 i32)" '()
  two
  '(func (mixed [a f32] [b f32]) -> f32 a)
  '(func (f) -> f32 (mixed (two))))

;;; ---------------------------------------------------------------- strings

(check-user "a constant may be a string" #f '()
  '(const name "schwa")
  '(const both (str+ name " and " name))
  '(func (f) -> (@ str) both))
(check-user "str+ joins what is known" "isn't known" '()
  '(func (f [s i32]) -> i32 (str+ "a" s)))
(check-user "and writes a number that is known" #f '()
  '(const count 3)
  '(const said (str+ "there are " count " of " (* count 2)))
  '(func (f) -> (@ str) said))
(check-user "constants are numbered in a row" #f '()
  '(consts 4 red green blue colors-end)
  '(static-assert (and (= red 4) (= blue 6) (= colors-end 7)) "in a row")
  '(func (f) -> i32 green))
(check-user "from a whole number" "whole numbers" '()
  '(consts 0.5 red green))
(check-user "each once" "defined twice" '()
  '(consts 0 red green red))
(check-user "a size is a number" "is a string" '()
  '(buffer room u8 "big"))
(check "a string that nothing uses takes no memory" #f
  (lambda ()
    (let ([before *static-top*])
      (library! '(tests meta wordy) '()
        '(const unused "a string that is never used anywhere at all")
        '(func (f) -> i32 5))
      (unless (= *static-top* before)
        (error 'check "an unused string took memory")))))

;;; ---------------------------------------------------------------- layouts

(check-user "a field may have any name, size too" #f '()
  '(layout box [size i32] [bytes i32])
  '(func (f [b (@ box)]) -> i32 (+ (box.size b) (size-of box))))
(check-user "size-of takes a layout" "and n is neither" '()
  '(var n i32 0)
  '(func (f) -> i32 (size-of n)))

;;; ---------------------------------------------------------------- constants

(check-user "a constant is worked out as the module is built" #f
  '((ggg math))
  '(const quarter (/ pi 4))
  '(buffer room u8 (* 4 (+ 1 2)))
  '(var start i32 (+ (i32 room) 4))
  '(func (f) -> f32 quarter))
(check-user "it can't wait for the module to run" "must be known"
  '((ggg math))
  '(const late (sin 1.0)))
(check-user "an unsigned operator refuses a negative literal"
  "negative number" '()
  '(func (f) -> i32 (<u -1 5)))
(check-user "and so does a shift without a sign" "shr-u: a negative" '()
  '(func (f) -> i32 (shr-u -1 28)))
(check-user "a number past 2^31 is refused where a sign is taken"
  "<: 3000000000 is a negative number as an i32, and < takes its sign: \
   <u takes none"
  '()
  '(func (f [x i32]) -> i32 (< x 3000000000)))
(check-user "by rem, which names rem-u" "rem-u takes none" '()
  '(func (f [x i32]) -> i32 (rem x #xfffffff0)))
(check-user "by max, which names max-u" "max-u takes none" '()
  '(func (f [x i32]) -> i32 (max x #xffffffff)))
(check-user "and taken where none is: as bits, and by an i64" #f '()
  '(func (f [x i32]) -> i32
     (+ (bit-and x #xffffffff) (= x #x80000000) (<u x 3000000000)
        (shr-u #x80000000 x)))
  '(func (g [x i64]) -> i32 (< x 3000000000)))
(check-user "(i32 x) of a float written out drops its fraction" #f '()
  '(const cols 7)
  '(buffer half u8 (i32 (/ cols 2)))
  '(const down (i32 3.99))
  '(const up (i32 -3.99))
  '(const most (i64 1e30))
  '(const least (i32 -1e30))
  '(static-assert (= down 3) "down")
  '(static-assert (= up -3) "towards zero")
  '(static-assert (= most #x7fffffffffffffff) "the biggest")
  '(static-assert (= least -2147483648) "the least")
  '(func (f [x i32]) -> i32 (+ x (i32 (/ cols 2)) (i32 half))))
(check-user "and where no (i32 ...) says so, it is refused"
  "3.5 is not a whole number" '()
  '(const cols 7)
  '(func (f [x i32]) -> i32 (+ x (/ cols 2))))
(check "memory is placed only for what is used" #f
  (lambda ()
    (let ([before *static-top*])
      (library! '(tests meta roomy) '()
        '(buffer big u8 100000)
        '(const end (+ big 100000))
        '(var at (@ u8) big)
        '(func (f) -> i32 5))
      (unless (= *static-top* before)
        (error 'check "a buffer that nothing uses took memory"))
      (library! '(tests meta filled) '()
        '(buffer big u8 100000)
        '(const end (+ big 100000))
        '(func (f) -> i32 (i32 end)))
      (unless (>= *static-top* (+ before 100000))
        (error 'check "a buffer in use took no memory")))))
(check-user "a size can't wait for memory to be placed" "can't wait" '()
  '(buffer first u8 16)
  '(buffer second u8 (i32 first)))
(check-user "a library is made of definitions" "is not a definition" '()
  '(define x 1))
(check-user "a variable needs a function" "needs a function" '()
  '(const x (let ([y 1]) y)))

;;; ---------------------------------------------------------------- globals

(check-user "an imported global is read" #f (list kit)
  '(func (f) -> i32 count))
(check-user "it isn't set" "only its own code sets it" (list kit)
  '(func (f) (set! count 1)))
(check-user "nor through inc!" "only its own code sets it" (list kit)
  '(func (f) (inc! count)))
(check-user "its library's macro sets it" #f (list kit)
  '(func (f) (reset!)))
(check-user "a library sets its own, through inc! too" #f '()
  '(var mine i32 0)
  '(func (f) (inc! mine) (set! mine 0)))
(check "only a test is given a library's internals" "only a test"
  (lambda ()
    (library! '(elsewhere probe) `((import (internals ,kit))))))
(check "a test sees inside a library, and sets its globals" #f
  (lambda ()
    (library! '(tests meta inside) `((import (internals ,kit)))
      '(func (f) -> i32 (set! count 2) (hidden)))))
(check "and has what the library exports of others'" #f
  (lambda ()
    (library! '(tests meta passes) `((layer 100) (import ,kit) (export count))
      '(func (own) -> i32 1))
    (library! '(tests meta through)
              '((import (internals (tests meta passes))))
      '(func (f) -> i32 (+ count (own))))))

;;; ---------------------------------------------------------------- hooks

(check-user "a hook's signature holds" "signature" (list kit)
  '(impl (on-event [what f32]) (nop)))
(check-user "a library fills a hook it imports" #f (list kit)
  '(impl (on-event [what i32]) (nop)))
(check-user "a hook has one body" "has its body already" (list kit)
  '(impl (on-event [what i32]) (nop)))
(check-user "a func of a hook's name is not its body" "gives it its body"
  (list kit)
  '(func (on-event [what i32]) (nop)))
(check-user "an impl is of a hook" "pick is not a hook" (list kit)
  '(impl (pick [n i32]) -> i32 n))
(check-user "and of one that is declared" "nothing declares it" (list kit)
  '(impl (on-nothing [what i32]) (nop)))

;;; ---------------------------------------------------------------- types

(define (check-body what words result . body)
  (check-user what words '((ggg math))
    `(func (f [x f32] [n i32]) ,@(if result `(-> ,result) '()) ,@body)))

(check-body "an operator takes its operands' type" #f 'f32
  '(+ x 1))
(check-body "types don't mix" "don't mix" 'f32
  '(+ x n))
(check-body "a literal must fit its place" "not a whole number" 'i32
  '(+ n 0.5))
(check-body "a result has the function's type" "wants i32" 'i32
  'x)
(check-body "a value isn't left unused" "unused" #f
  '(+ x 1.0))
(check-body "an if's branches agree" "branches" 'f32
  '(if n x n))
(check-body "a call is given what it takes" "takes 1" 'f32
  '(sin x x))
(check-body "names are defined" "not defined" 'f32
  '(+ x nowhere))
(check-body "set! takes a place and a value" "is not (set! place value)" #f
  '(set! n 1 2))
(check-user "a field's word takes its record's place, and no more"
  "takes a record's place" '((ggg math))
  '(layout rec [x i32])
  '(func (f) -> i32 (rec.x 8 16)))

;;; ---------------------------------------------------------------- inline

(define (check-inline what words . forms)
  (apply check-user what words '((ggg math))
         '(func inline (twice-of [x i32]) -> i32 (+ x x))
         '(func inline (first-over [a i32] [b i32] [most i32]) -> i32
            (when (> a most) (return a))
            (when (> b most) (return b))
            0)
         '(func inline (note! [n i32])
            (when (= n 0) (return))
            (set! noted n))
         '(var noted i32 0)
         forms))

(check "a constant that waits is read in its own library" #f
  (lambda ()
    (load-library-forms!
     '(tests meta waits) "a test"
     '((library (tests meta waits) (layer 0) (export waited))
       (buffer room u8 8)
       (const own 4)
       (const waited (+ (i32 room) own))))
    ;; an inline function of another library is the first to name it
    (load-library-forms!
     '(tests meta asks) "a test"
     '((library (tests meta asks) (layer 1) (import (tests meta waits))
         (export ask))
       (func inline (ask) -> i32 waited)))
    (library! '(tests meta first) '((import (tests meta asks)))
      '(func (f) -> i32 (ask)))))
(check-inline "an inline function is called as any other" #f
  '(func (f [n i32]) -> i32 (twice-of (twice-of n))))
(check-inline "its operands have its parameters' types" "wants i32"
  '(func (f [x f32]) -> i32 (twice-of x)))
(check-inline "and are as many" "takes 1"
  '(func (f [n i32]) -> i32 (twice-of n n)))
(check-inline "a return leaves it, and not its caller" #f
  '(func (f [n i32]) -> f32
     (note! n)
     (f32 (first-over n 3 2))))
(check-inline "its value can be taken" #f
  '(signature (one [x i32]) -> i32)
  '(func (f) -> i32 (function one twice-of)))
(check-inline "it sees nothing of its caller's" "not defined"
  '(func inline (peek) -> i32 n)
  '(func (f [n i32]) -> i32 (peek)))
(check-inline "inside itself it is called" #f
  '(func inline (down [n i32]) -> i32 (if n (down (- n 1)) 0))
  '(func (f [n i32]) -> i32 (down n)))
(check-inline "a tail call in one is a call" #f
  '(func (plain [n i32]) -> i32 n)
  '(func inline (through [n i32]) -> i32 (return_call plain n))
  '(func (f [n i32]) -> f32 (f32 (through n))))
(check-inline "and so is a tail call of one" #f
  '(func (f [n i32]) -> i32 (return_call twice-of n)))
(check-inline "one that calls itself last goes round" #f
  '(func inline (sum-down [n i32] [sum i32]) -> i32
     (if n (return_call sum-down (- n 1) (+ sum n)) sum))
  '(func (f [n i32]) -> i32 (sum-down n 0)))
(check-inline "and is given what it takes as it does" "takes 2"
  '(func inline (sum-down [n i32] [sum i32]) -> i32
     (if n (return_call sum-down (- n 1)) sum))
  '(func (f [n i32]) -> i32 (sum-down n 0)))
(check-inline "any function's call can be written out" #f
  '(func (plain [n i32]) -> i32 (+ n 1))
  '(func (f [n i32]) -> i32 (inline plain n)))
(check-inline "and an inline function's can be a call" #f
  '(func (f [n i32]) -> i32 (call twice-of n)))
(check-inline "what is written out is a function" "noted is not a function"
  '(func (f [n i32]) -> i32 (inline noted n)))
(check-inline "which is named" "(inline function operand"
  '(func (f [n i32]) -> i32 (inline 5 n)))
(check-inline "the host's has no body to write out" "the host's"
  '(host-func (asked [n i32]) -> i32 "host" "asked")
  '(func (f [n i32]) -> i32 (inline asked n)))
(check-inline "nor has a hook that was given none" "has no body"
  '(hook (later [n i32]) -> i32)
  '(func (f [n i32]) -> i32 (inline later n)))
(check-inline "a function is not defined with inline alone" "(func inline"
  '(inline (old-way [n i32]) -> i32 n))
(library! '(tests meta hooked) '((layer 100) (export on-thing))
  '(hook (on-thing [what i32])))
;;; ---------------------------------------------------------------- twice
;;; A name that is given twice in one place means one of two things, and
;;; which is anyone's guess: it is refused.

(check-user "two parameters have two names" "two parameters are named x"
  '()
  '(func (f [x i32] [x i32]) -> i32 x))
(check-user "and a tag's values" "two parameters are named n" '()
  '(tag (boom [n i32] [n i32])))
(check-user "a pattern names a part once" "pattern names a twice" '()
  '(macro (both a a) (+ a a)))
(check-user "several values go to several names" "a binding names a twice"
  '()
  '(func (two) -> (i32 i32) (values 1 2))
  '(func (f) -> i32 (let ([(a a) (two)]) a)))
(check-user "a catch names each value once" "x names two of the values" '()
  '(tag (pair [a i32] [b i32]))
  '(func (f) -> i32 (try (throw pair 1 2) 0 (catch (pair x x) x))))
(check-user "a value that isn't wanted is not a name" #f '()
  '(tag (pair [a i32] [b i32]))
  '(func (f) -> i32 (try (throw pair 1 2) 0 (catch (pair _ _) 5))))
(check-user "a let's variables come one after another" #f '()
  '(func (f [x i32]) -> i32 (let ([a x] [a (* 2 a)]) a)))

(check-user "a hook's body is not an inline" "gives it its body"
  '((tests meta hooked))
  '(func inline (on-thing [what i32])))

;;; ---------------------------------------------------------------- known

(check-body "a type is asked as the module is built" #f 'i32
  '(static-assert (type-is? x f32) "x is an f32")
  '(static-assert (not (type-is? x i32)) "and no i32")
  '(static-assert (type-is? (+ n 1) i32) "a sum of i32s is one")
  '(static-assert (type-is? 5 i32) "a whole number is an i32")
  '(static-assert (type-is? 0.5 f32) "and another an f32")
  'n)
(check-body "an ordinary if checks both arms" "popcnt" 'f32
  '(if (type-is? x f32) (sqrt x) (popcnt x)))
(check-body "a static-if checks only its selected arm" #f 'f32
  '(static-if (type-is? x f32) (sqrt x) (popcnt x)))
(check-body "a for counts in the type of its ends" #f 'i64
  '(let ([sum i64 0] [most (i64 n)])
     (for (i 0 most) (inc! sum i))
     (for (j 0 n) (inc! sum (i64 j)))
     sum))
(check-body "by a step, and down" #f 'i32
  '(let ([sum 0])
     (for (i 0 n 4) (inc! sum i))
     (for (i 9 -1 -1) (inc! sum i))
     sum))
(check-body "forever is left by a return" #f 'i32
  '(forever
     (when (> n 100) (return n))
     (inc! n)))
(check-body "unroll writes its forms out" #f 'f32
  '(let ([v (f32x4 x)] [sum 0.0])
     (unroll (lane 0 4)
       (inc! sum (f32x4.extract_lane lane v)))
     sum))
(check-body "by numbers that are known" "must be known" 'f32
  '(unroll (lane 0 n) (drop lane))
  'x)
(check-body "and its name is a number there" "not a variable" #f
  '(unroll (i 0 2) (set! i 5)))
(check-body "a load may say its vector's lanes" #f 'f32
  '(let ([v (+ (f32x4.load ((@ f32x4) n)) 1.0)])
     (set! (f32x4.load offset=16 ((@ f32x4) n)) (* v v))
     (f32x4.extract_lane 0 (f32x4.load ((@ f32x4) n)))))
(check-body "which a v128.load doesn't" "says them" 'f32
  '(f32x4.extract_lane 0 (+ (v128.load ((@ v128) n)) 1.0)))
(check-user "data may hold a string's address" #f '((ggg math))
  '(data names i32 "one" "two" "three")
  '(func (f [i i32]) -> i32
     (+ (i32.load (+ names (shl i 2))) (size-of names))))
(check-user "where an address fits" "is its address" '((ggg math))
  '(data names u8 "one")
  '(func (f) -> i32 names))
(check-user "and not kept aside" "in no memory" '((ggg math))
  '(data-aside names i32 "one"))

;;; ---------------------------------------------------------------- jumps

(check-body "a jump names a block around it" "no block" #f
  '(br nowhere))
(check-body "a macro's block is not its user's" "no block" #f
  '(for (i 0 n) (br top)))
(check-body "a break leaves a loop that is there" "no loop around this" #f
  '(break))
(check-body "a loop with a name is left by its name" "is no while" #f
  '(while n (loop top (when n (break)) (br top))))
(check-body "a break takes nothing" "takes nothing" #f
  '(forever (break 1)))
(check-body "a loop that is left ends, and what is after it is reached"
  "has no value" 'f32
  '(forever (when n (break))))
(check-body "a block's jumps carry the same" "carries nothing" #f
  '(drop (block out (br_if out n) (br out 1))))
(check-body "a block's end leaves what its jumps carry" "the end of" 'f32
  '(block out (when n (br out n)) x))
(check-body "a block with a value is not left with none" "carries nothing"
  'f32
  '(block out (br_if out n) x))
(check-body "a jump back to a loop carries nothing" "to a loop it is" #f
  '(loop top (br top 1)))
(check-body "nor does a br_if back to one" "back to the loop" #f
  '(loop top (br_if top 1 n)))
(check-body "a jump back to a loop sets a variable from before it" #f #f
  '(loop top (when n (br top n (- n 1)))))
(check-body "and no variable from inside it"
  "is no variable from before the loop" #f
  '(loop top (let ([i n]) (br top i 0))))
(check-body "what it sets takes the variable's type" "x wants f32" #f
  '(loop top (br top x n)))
(check-body "the blocks of a br_table want the same" "carries nothing" #f
  '(drop (block a (block b (br_if b n) (br_table a b 1 n)) 5)))
(check-body "a loop that nothing leaves needs no value after it" #f 'f32
  '(loop top (when n (return x)) (br top)))

(check-body "a case's key is there once" "twice" #f
  '(case n [(1) (nop)] [(2 1) (nop)]))
(check-body "a case's key is known as the module is built" "must be known"
  #f
  '(case n [(n) (nop)]))
(check-body "a case's clauses agree" "clauses" 'f32
  '(case n [(1) x] [else n]))
(check-body "a case with no else has no value" "unused" 'i32
  '(case n [(1) 5]))
(check-body "a case of a known index checks every clause" "nowhere" 'f32
  '(case 1 [(1) x] [(2) (nowhere)] [else x]))
(check-body "a static-case checks only one clause" #f 'f32
  '(static-case 1 [(1) x] [(2) (nowhere)]))

(check-body "a tail call returns what its function does" "return_call" 'i32
  '(return_call sin x))
(check-body "a tail call of the function's own type" #f 'f32
  '(return_call sin x))

;;; ---------------------------------------------------------------- exceptions

(define (check-throws what words result . body)
  (check-user what words '((ggg math))
    '(tag (oops [code i32] [at f32]))
    '(tag (quiet))
    `(func (f [x f32] [n i32]) ,@(if result `(-> ,result) '()) ,@body)))

(check-throws "a throw is given what its tag carries" "takes 2" #f
  '(throw oops n))
(check-throws "a throw's values have the tag's types" "wants i32" #f
  '(throw oops x x))
(check-throws "a throw stands where a value is wanted" #f 'f32
  '(if n x (throw oops n x)))
(check-throws "only a tag is thrown" "not a tag" #f
  '(throw sin n))
(check-throws "a catch names what its tag carries" "are named" 'i32
  '(try n (catch (oops code) code)))
(check-throws "a catch's variables have the tag's types" "don't mix" 'i32
  '(try n (catch (oops code at) (+ code at))))
(check-throws "a try's forms and clauses agree" "clauses" 'i32
  '(try n (catch (oops code at) at)))
(check-throws "a tag is caught once" "twice" 'i32
  '(try n (catch (oops _ _) 1) (catch (oops _ _) 2)))
(check-throws "catch_all comes last" "comes last" 'i32
  '(try n (catch_all 1) (catch (quiet) 2)))
(check-throws "a try catches something" "catches nothing" 'i32
  '(try n))
(check-throws "rethrow is in a clause" "no clause" #f
  '(rethrow))
(check-throws "a clause may throw on what it caught" #f 'i32
  '(try n (catch (quiet) (rethrow)) (catch_all (rethrow))))
(check-throws "what a try_table catches goes to a block around it"
  "no block" #f
  '(try_table here (catch quiet here) (nop)))
(check-throws "a catch's block takes the tag's values" "carries" #f
  '(block out (br_if out n) (try_table (catch oops out) (nop))))

;;; ---------------------------------------------------------------- asserts

(check-user "a library's own static-assert that holds" #f '((ggg math))
  '(const dozen 12)
  '(static-assert (= (rem dozen 4) 0) "a dozen comes in fours"))
(check-user "and one that doesn't" "comes in fours" '((ggg math))
  '(const dozen 13)
  '(static-assert (= (rem dozen 4) 0) "a dozen comes in fours"))

;;; ---------------------------------------------------------------- vectors

;; Returns the instructions that a file lists, as ((name . number) ...).
(define (listed path)
  (call-with-input-file path
    (lambda (port)
      (let loop ([rows '()])
        (let ([line (get-line port)])
          (cond
            [(eof-object? line) (reverse rows)]
            [(char=? (string-ref line 0) #\;) (loop rows)]
            [else
             (let ([in (open-input-string line)])
               (let* ([name (read in)]
                      [number (symbol->string (read in))])
                 (loop (cons (cons name
                                   (string->number
                                    (substring number 2
                                               (string-length number))
                                    16))
                             rows))))]))))))

;; The vector instructions are those that the proposals list, each with
;; the number it has there (tests/simd-opcodes.txt), and no others.
(define simd-listed (listed "tests/simd-opcodes.txt"))

(check "every vector instruction has its number" #f
  (lambda ()
    (for-each
     (lambda (row)
       (unless (eqv? (simd-number (car row)) (cdr row))
         (errorf 'simd "~s is ~s here, and ~s as listed" (car row)
                 (simd-number (car row)) (cdr row))))
     simd-listed)))

(check "and there are no others" #f
  (lambda ()
    (define (count table)
      (length (filter (lambda (name) (simd-number name))
                      (vector->list (hashtable-keys table)))))
    (let ([here (+ (count *instrs*) (count *memory-instrs*)
                   (count *lane-instrs*) (length simd-specials))])
      (unless (= here (length simd-listed))
        (errorf 'simd "~a vector instructions here, and ~a listed" here
                (length simd-listed))))))

(define (check-vector what words result . body)
  (check-user what words '((ggg math))
    `(func (f [v v128] [x f32] [n i32])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-vector "a vector's instruction takes vectors" #f 'v128
  '(f32x4.add v (f32x4.splat x)))
(check-vector "and not a number in a vector's place" "wants v128" 'v128
  '(f32x4.add v x))
(check-vector "a number can't be a vector with no lanes" "can't be a v128"
  'v128
  '(f32x4.add v 1.0))
(check-vector "an operator wants a vector's lanes said" "says the lanes"
  'v128
  '(+ v v))
(check-vector "a lane is one that the shape has" "4 lanes" 'f32
  '(f32x4.extract_lane 4 v))
(check-vector "a lane is known as the module is built" "must be known" 'f32
  '(f32x4.extract_lane n v))
(check-vector "a vector written out has a number for each lane" "4 lanes"
  'v128
  '(v128.const i32x4 1 2 3))
(check-vector "whose numbers fit its lanes" "doesn't fit" 'v128
  '(v128.const i8x16 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 256))
(check-vector "a number in every lane fits the lanes" "doesn't fit" 'v128
  '(i8x16.splat 256))
(check-vector "a shuffle's lanes are of two vectors" "32 lanes" 'v128
  '(i8x16.shuffle 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 32 v v))

;;; ---------------------------------------------------------------- atomics

;; So are the atomic instructions (tests/atomic-opcodes.txt).
(define atomics-listed (listed "tests/atomic-opcodes.txt"))

(check "every atomic instruction has its number" #f
  (lambda ()
    (for-each
     (lambda (row)
       (unless (eqv? (atomic-number (car row)) (cdr row))
         (errorf 'atomics "~s is ~s here, and ~s as listed" (car row)
                 (atomic-number (car row)) (cdr row))))
     atomics-listed)))

(check "and there are no others" #f
  (lambda ()
    (let ([here (+ (hashtable-size *atomic-instrs*)
                   (length (filter atomic-number
                                   (vector->list
                                    (hashtable-keys *instrs*)))))])
      (unless (= here (length atomics-listed))
        (errorf 'atomics "~a atomic instructions here, and ~a listed" here
                (length atomics-listed))))))

;;; ---------------------------------------------------------------- schwa's own

;; The table that the compiler in schwa has of the instructions
;; (schwa/instrs.schwa) is held to these: every instruction here is
;; there by the same name, with the same bytes, and one that is there
;; alone is one that the assembler here knows by itself.
(define schwa-table
  (cdr (find (lambda (x) (and (pair? x) (eq? (car x) 'instructions)))
             (map form-datum (read-forms "schwa/instrs.schwa")))))

(define schwa-rows
  (map (lambda (row) (cons (car row) (cadr row))) schwa-table))

;; What each instruction takes, what it leaves, and its alignment, as
;; the tables here have them: (name takes leaves align).
(define here-signatures
  (let ([rows '()])
    (define (row! name takes leaves align)
      (set! rows (cons (list name takes leaves align) rows)))
    (let-values ([(names found) (hashtable-entries *instrs*)])
      (vector-for-each
       (lambda (name v) (row! name (vector-ref v 1) (vector-ref v 2) 0))
       names found))
    (let-values ([(names found) (hashtable-entries *memory-instrs*)])
      (vector-for-each
       (lambda (name v)
         (if (vector-ref v 3)
             (row! name (list 'i32 (vector-ref v 1)) 'void (vector-ref v 2))
             (row! name '(i32) (vector-ref v 1) (vector-ref v 2))))
       names found))
    (let-values ([(names found) (hashtable-entries *lane-instrs*)])
      (vector-for-each
       (lambda (name v)
         (row! name (vector-ref v 2) (vector-ref v 3)
               (or (vector-ref v 4) 0)))
       names found))
    (let-values ([(names found) (hashtable-entries *atomic-instrs*)])
      (vector-for-each
       (lambda (name v)
         (row! name (vector-ref v 1) (vector-ref v 2) (vector-ref v 3)))
       names found))
    rows))

;; Returns an instruction's bytes as schwa's table has them: one byte as
;; it is, or a first byte times 65536 and the number after it.
(define (code-number opcode)
  (cond
    [(number? opcode) opcode]
    [(= (car opcode) #xfd)
     (+ (* #xfd 65536)
        (if (and (pair? (cddr opcode)) (>= (cadr opcode) 128))
            (+ (bitwise-and (cadr opcode) 127) (* 128 (caddr opcode)))
            (cadr opcode)))]
    [(memv (car opcode) '(#xfb #xfc #xfe))
     (+ (* (car opcode) 65536) (cadr opcode))]
    [else (car opcode)]))

(define here-rows
  (let ([rows '()])
    (for-each
     (lambda (table)
       (let-values ([(names rows-here) (hashtable-entries table)])
         (vector-for-each
          (lambda (name row)
            (set! rows (cons (cons name (code-number (vector-ref row 0)))
                             rows)))
          names rows-here)))
     (list *instrs* *memory-instrs* *lane-instrs* *atomic-instrs*))
    (append (map (lambda (p) (cons (car p) (cdr p)))
                 (filter (lambda (p) (not (memq (car p) '(else end))))
                         plain-opcodes))
            (map (lambda (p) (cons (car p) (+ (* #xfd 65536) (cdr p))))
                 simd-specials)
            rows)))

(check "schwa's table has every instruction, by its bytes" #f
  (lambda ()
    (for-each
     (lambda (row)
       (let ([there (assq (car row) schwa-rows)])
         (unless (and there (= (cdr there) (cdr row)))
           (errorf 'instrs "~s is ~x here, and ~a in schwa/instrs.schwa"
                   (car row) (cdr row)
                   (if there (number->string (cdr there) 16) "missing")))))
     here-rows)))

(check "and what each takes and leaves, and its alignment" #f
  (lambda ()
    (for-each
     (lambda (row)
       (let ([there (assq (car row) schwa-table)])
         (unless (equal? (cdddr there) (cdr row))
           (errorf 'instrs "~s is ~s here, and ~s in schwa/instrs.schwa"
                   (car row) (cdr row) (cdddr there)))))
     here-signatures)))

(check "and no two of its instructions have the same bytes, or name" #f
  (lambda ()
    (let loop ([rows schwa-rows])
      (unless (null? rows)
        (when (or (assq (caar rows) (cdr rows))
                  (exists (lambda (r) (= (cdr r) (cdar rows))) (cdr rows)))
          (errorf 'instrs "~s is twice in schwa/instrs.schwa" (caar rows)))
        (loop (cdr rows))))))

(check "and the others are the assembler's own, which the engine takes" #f
  (lambda ()
    ;; the ones that asm.ss writes by a case of its own, by name; the
    ;; names with a second dot are one instruction here with a null in
    ;; its type, or a type written out
    (let ([own '(call_ref return_call_ref table.get table.set ref.null
                 ref.is_null ref.func ref.as_non_null br_on_null
                 br_on_non_null struct.new struct.new_default struct.get
                 struct.get_s struct.get_u struct.set array.new
                 array.new_default array.new_fixed array.new_data
                 array.new_elem array.get array.get_s array.get_u array.set
                 array.fill array.copy array.init_data array.init_elem
                 ref.test ref.test.null ref.cast ref.cast.null br_on_cast
                 br_on_cast_fail memory.init data.drop table.init elem.drop
                 table.copy table.grow table.size table.fill
                 select.typed)])
      (for-each
       (lambda (row)
         (unless (or (assq (car row) here-rows) (memq (car row) own))
           (errorf 'instrs "~s is in schwa/instrs.schwa, and nowhere here"
                   (car row))))
       schwa-rows))))

(check-body "an atomic instruction is given what it takes" "wants i64" #f
  '(drop (i64.atomic.rmw.add ((@ i64) n) n)))
(check-body "an atomic load is a place" #f #f
  '(set! (i32.atomic.load offset=4 ((@ i32) n)) 1))
(check "a shared memory's pages are a number of pages" "65536 pages"
  (lambda ()
    (library! '(tests meta too-shared) '() '(shared-memory 70000))))

(check-user "whether memory is shared is a function's to ask" "function's"
  '((ggg math))
  '(const threaded (shared-memory?)))
(check-body "and it is known as the module is built" #f 'i32
  '(static-if (shared-memory?) (nowhere) 5))

(check-user "a field has an address" #f '((ggg math))
  '(layout pair [a i32] [b i32])
  '(func (f [p (@ pair)]) -> i32
     (i32.atomic.rmw.add (place-of (pair.b p)) 1)))
(check-body "and so has what a load reads" #f 'i32
  '(i32 (place-of (i32.load offset=8 ((@ i32) n)))))
(check-body "and nothing else has" "of a field or a load" 'i32
  '(place-of (+ n 1)))

;;; ---------------------------------------------------------------- lanes

(define (check-lanes what words result . body)
  (check-user what words '((ggg math))
    '(func (whole [k i32x4]) -> i32x4 k)
    `(func (f [a f32x4] [k i32x4] [x f32] [n i32])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-lanes "an operator takes vectors by their lanes" #f 'f32x4
  '(+ a (* a a)))
(check-lanes "a literal beside a vector is in every lane" #f 'f32x4
  '(* a 0.5))
(check-lanes "and a literal where lanes are wanted" #f 'f32x4
  '1.5)
(check-lanes "lanes of two kinds don't mix" "don't mix" 'f32x4
  '(+ a k))
(check-lanes "a number that varies is in every lane too" #f 'f32x4
  '(* a x))
(check-lanes "on either side" #f 'f32x4
  '(- x a))
(check-lanes "as it is where it is asked to be" #f 'f32x4
  '(* a (f32x4 x)))
(check-lanes "but not a number of another kind" "don't mix" 'f32x4
  '(* a n))
(check-lanes "a lane is given its own kind of number" "a lane is an f32"
  'f32x4
  '(f32x4 n))
(check-lanes "lanes are made of one number, or one each" "each of its 4"
  'f32x4
  '(f32x4 x x))
(check-lanes "a compare of vectors is not a truth" "wants i32" 'f32x4
  '(if (> a 1.0) a a))
(check-lanes "a result has the function's lanes" "wants f32x4" 'f32x4
  'k)
(check-lanes "a call is given the lanes it takes" "wants i32x4" 'i32x4
  '(whole a))
(check-lanes "a vector with its lanes forgotten stands for any" #f 'f32x4
  '(v128 k))
(check-lanes "an if's branches have one kind of lanes" "branches" 'f32x4
  '(if n a k))
(check-lanes "whole lanes aren't divided" "no instruction" 'i32x4
  '(/ k k))
(check-lanes "other lanes are made by an instruction, said" "say which"
  'f64x2
  '(f64x2 a))

;;; ---------------------------------------------------------------- references

(define (check-refs what words result . body)
  (check-user what words '((ggg math))
    '(table things externref 4)
    '(table doers funcref 4)
    '(data-aside kept i32 1 2 3)
    '(func (plain [x f32]) -> f32 x)
    `(func (f [r externref] [x f32] [n i32])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-refs "a reference is passed, kept and tested" #f 'i32
  '(table.set things 0 r)
  '(ref.is_null (table.get things n)))
(check-refs "a reference is no number" "not a number" 'i32
  '(+ r r))
(check-refs "and a number no reference" "is not a reference" 'externref
  '5)
(check-refs "only a reference is none" "not a reference" 'i32
  '(ref.is_null n))
(check-refs "a table holds its own type" "wants externref" #f
  '(table.set things 0 (ref.func plain)))
(check-refs "a table is named" "not a table" 'i32
  '(table.size plain))
(check-refs "tables that are copied hold the same" "holds" #f
  '(table.copy things doers 0 0 1))
(check-refs "data kept aside is named" "not data kept aside" #f
  '(memory.init plain 0 0 4))
(check-refs "an exception that is thrown on is one" "wants exnref" #f
  '(throw_ref r))
(check-user "a table holds references" "holds references" '((ggg math))
  '(table numbers i32 4))
(check-user "and ones that may be none" "begins with none" '((ggg math))
  '(struct spot [x f32])
  '(table spots (ref spot) 4))
(check-user "a global reference begins as none" "begins as none"
  '((ggg math))
  '(var held externref 5))
(check-user "a global vector is written out" "written out" '((ggg math))
  '(func (g) -> f32 1.0)
  '(var v f32x4 (f32x4.splat (g))))

;;; ---------------------------------------------------------------- memories

(define (check-memory what words result . body)
  (check-user what words '((ggg math))
    '(memory scratch 1)
    '(memory far i64 1)
    '(func (plain [x f32]) -> f32 x)
    `(func (f [at i32] [wide i64])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-memory "an instruction goes to the memory that its place is in" #f
  'i32
  '(i32.load offset=4 ((@ i32 scratch) at)))
(check-memory "a wide memory's addresses are i64" #f 'i32
  '(i32.load ((@ i32 far) wide)))
(check-memory "and not i32" "wants i64" 'i32
  '(i32.load ((@ i32 far) at)))
(check-memory "nor are the others' i64" "wants i32" 'i32
  '(i32.load ((@ i32 scratch) wide)))
(check-memory "a wide memory's size is an i64" "wants i32" 'i32
  '(memory.size far))
(check-memory "a variable of a memory's name is the variable" #f 'i32
  '(let ([scratch ((@ i32) 8)]) (i32.load scratch)))
(check-memory "a place in a wide memory is an i64" #f 'i32
  '(i32.load ((@ i32 far) wide)))
(check-memory "which an i32 moves, and an i64" #f 'i32
  '(+ (i32.load (+ ((@ i32 far) wide) at))
      (i32.load (+ ((@ i32 far) wide) wide))))
(check-memory "and its address is one" "(i64 x) is its address" 'i32
  '(i32 ((@ i32 far) wide)))
(check-memory "a copy is from a place to a place, each in its memory" #f #f
  '(memory.copy ((@ u8 far) wide) ((@ u8 scratch) at) 4))
(check-memory "and names no memory" "takes 3, and is given more" #f
  '(memory.copy scratch far 0 0 4))
(check-user "a memory's pages are numbers" "it is (memory" '((ggg math))
  '(memory odd i64))

;;; ---------------------------------------------------------------- collected

(define (check-kept what words result . body)
  (check-user what words '((ggg math))
    '(struct spot [x f32] [y f32])
    '(struct link [value i32] [next link])
    '(array octets u8)
    `(func (f [p spot] [l link] [o octets] [any anyref] [n i32])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-kept "a struct's fields are read and set" #f 'f32
  '(set! (spot.x p) 1.0)
  '(spot.y p))
(check-kept "a struct is made of its fields" "takes 2" #f
  '(drop (struct.new spot 1.0)))
(check-kept "of their types" "wants f32" #f
  '(drop (struct.new spot n 1.0)))
(check-kept "a field is its own struct's" "wants spot" 'f32
  '(spot.x l))
(check-kept "a reference is any reference too" #f 'anyref
  'p)
(check-kept "and not the other way without a cast" "wants spot" 'spot
  'any)
(check-kept "which a cast gives" #f 'spot
  '(ref.cast spot any))
(check-kept "an array's elements have its type" "wants i32" #f
  '(array.set o 0 p))
(check-kept "an element is read of an array" "not an array" 'i32
  '(array.get p 0))
(check-kept "an if of two kinds is what both are" #f 'anyref
  '(if n p l))
(check-kept "a reference is tested for a type" "not a type" 'i32
  '(ref.test n any))
(check-user "a struct's name gives its fields to who imports it" #f
  '((tests meta shapes))
  '(func (f [d dot]) -> f32 (dot.x d)))
(check "an import that brings a name twice brings none of its names"
  "not defined"
  (lambda ()
    (load-library-forms!
     '(tests meta gives) "a test"
     '((library (tests meta gives) (layer 0) (export aa mm zz))
       (func (aa) -> i32 1)
       (func (mm) -> i32 2)
       (func (zz) -> i32 3)))
    (let ([lib (load-library-forms!
                '(tests meta takes) "a test"
                '((library (tests meta takes) (layer 1))
                  (func (mm) -> i32 5)))])
      ;; the import is refused, and then none of its names is there
      (guard (c [#t (void)])
        (fluid-let ([*lib* lib])
          (import! lib '(tests meta gives))))
      (fluid-let ([*lib* lib])
        (define-form! '(func (uses) -> i32 (+ (aa) (zz))))
        (expand-fn! (lookup 'uses))))))
(check-user "a field's type is one that there is, or its struct says so"
  "odd: nowhere is not a type"
  '((ggg math))
  '(struct odd [x nowhere])
  '(func (f [o odd]) -> i32 (odd.x o)))
(check "a field's type is read in its struct's own library" #f
  (lambda ()
    (load-library-forms!
     '(tests meta keeps) "a test"
     '((library (tests meta keeps) (layer 0) (export kept))
       (struct part [n i32])
       (struct kept [own part])))
    ;; an inline function of another library is the first to read it
    (load-library-forms!
     '(tests meta reads) "a test"
     '((library (tests meta reads) (layer 1) (import (tests meta keeps))
         (export read-kept))
       (func inline (read-kept [k kept]) -> i32 (ref.is_null (kept.own k)))))
    (library! '(tests meta reader)
              '((import (tests meta keeps) (tests meta reads)))
      '(func (f [k kept]) -> i32 (read-kept k)))))
(check-kept "a field's word takes its struct, and no more" "takes a struct"
  'f32
  '(spot.x p p))
(check-kept "a number is no reference, and the type is said by name"
  "and link is wanted" #f
  '(drop (struct.new link 1 2)))
(check-kept "a block carries a reference as what its place wants" #f 'spot
  '(block out
     (when n (br out (struct.new spot 1.0 2.0)))
     p))
(check-kept "and as what it is where no type is wanted" "the end of the block"
  'f32
  '(spot.x (block out
             (when n (br out (struct.new spot 1.0 2.0)))
             p)))

;;; ---------------------------------------------------------------- the host's

(define (check-host what words result . body)
  (check-user what words '((ggg math))
    '(host-var given i32 "test" "given")
    '(host-var both (mut i32) "test" "both")
    '(signature (one [x i32]) -> i32)
    '(table callers funcref 4)
    '(table things externref 4)
    '(table far i64 externref 4)
    `(func (f [n i32] [w i64])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-host "a global of the host's is read" #f 'i32
  '(+ given both))
(check-host "and set only if both set it" "can't be set" #f
  '(set! given 1))
(check-host "one that both set is set" #f #f
  '(set! both 1))
(check-host "a call through a table is of a signature" #f 'i32
  '(call_indirect callers one n 5))
(check-host "and of a table of functions" "a call is of a function" 'i32
  '(call_indirect things one n 5))
(check-host "local.tee is of a variable" "variable" 'i32
  '(local.tee given 5))
(check-host "a wide table's places are i64" "wants i64" #f
  '(drop (table.get far n)))
(check-host "and so numbered" #f #f
  '(drop (table.get far w)))
(check-user "a table of the host's says where it is from"
  "it is (host-table"
  '((ggg math))
  '(host-table lent funcref 4))
(check-user "and holds references" "holds references" '((ggg math))
  '(host-table lent i32 4 "test" "table"))
(check-user "and is then a table" #f '((ggg math))
  '(host-table lent funcref 4 8 "test" "table")
  '(func (f) -> i32 (table.size lent)))
(check-user "what a table starts with is functions" "is not a function"
  '((ggg math))
  '(table doers funcref 4)
  '(elem doers 1 nothing))
(check-user "in a table" "is not a table" '((ggg math))
  '(func (f))
  '(elem f 1 f))
(check-user "that holds functions" "these are functions" '((ggg math))
  '(table things externref 4)
  '(func (f))
  '(elem things 1 f))
(check-user "at a place" "whole number" '((ggg math))
  '(table doers funcref 4)
  '(func (f))
  '(elem doers -1 f))
(check-user "a memory of the host's says where it is from"
  "it is (host-memory"
  '((ggg math))
  '(host-memory lent 1))
(check-user "and is then a memory" #f '((ggg math))
  '(host-memory lent 1 2 "test" "memory")
  '(func (f) -> i32 (i32.load ((@ i32 lent) 0))))
(check-user "a global made of the host's is a first value" #f '((ggg math))
  '(host-var given i32 "test" "given")
  '(var made i32 (* (+ given 1) 2)))
(check-user "and of nothing else that isn't known" "must be known"
  '((ggg math))
  '(var plain i32 1)
  '(var made i32 (+ plain 1)))
(check-user "a global vector's first value has its lanes" "wants f32x4"
  '((ggg math))
  '(var made f32x4 (i32x4 1 2 3 4)))
(check-user "or is a number for each" #f '((ggg math))
  '(var made f32x4 1.5)
  '(var whole v128 (v128.const i32x4 1 2 3 4)))
(check-user "and a number says no lanes of its own" "lanes aren't said"
  '((ggg math))
  '(var made v128 1))
(check-user "a start takes nothing" "takes nothing" '((ggg math))
  '(func (f [x i32]) (nop))
  '(start f))

;;; ---------------------------------------------------------------- said more

(define (check-said what words result . body)
  (check-user what words '((ggg math))
    '(struct spot [x f32] [y f32])
    '(struct held [in (ref spot)])
    '(signature (one [x i32]) -> i32)
    '(func (twice [x i32]) -> i32 (* 2 x))
    '(func (halved [x f32]) -> f32 (* x 0.5))
    `(func (f [p spot] [sure (ref spot)] [n i32])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-said "one that can't be none is one that may be" #f 'spot
  'sure)
(check-said "and not the other way" "wants (ref spot)" '(ref spot)
  'p)
(check-said "without being asked" #f '(ref spot)
  '(ref.as_non_null p))
(check-said "what is made is never none" #f '(ref spot)
  '(struct.new spot 1.0 2.0))
(check-said "a variable that can't be none begins as something"
  "can't be none" #f
  '(let ([q (ref spot)]) (nop)))
(check-said "a struct of such fields has no default" "can't be none" #f
  '(drop (struct.new_default held)))
(check-said "a function's reference says its signature" #f 'i32
  '(call_ref one (ref.func one twice) n))
(check-said "which the function must have" "is not a one" 'i32
  '(call_ref one (ref.func one halved) n))
(check-said "and which a mistake says by name" "has (ref one)" 'f32
  '(spot.x (ref.func one twice)))
(check-said "a call through a reference is of a signature" "signature" 'i32
  '(call_ref spot sure n))
(define (check-kinds what words result . body)
  (check-user what words '((ggg math))
    '(struct spot [x f32] [mark (const i32)])
    '(struct spot3 (sub spot) [z f32])
    '(struct link [value i32])
    '(array fixed (const u8))
    '(array spots spot)
    '(data-aside bytes u8 1 2 3)
    `(func (f [p spot] [deep spot3] [l link] [a fixed] [n i32])
       ,@(if result `(-> ,result) '())
       ,@body)))

(check-kinds "a kind of a struct stands where it is wanted" #f 'spot
  'deep)
(check-kinds "and has its fields" #f 'f32
  '(+ (spot3.x deep) (spot.x deep) (spot3.z deep)))
(check-kinds "a struct is not its kinds" "wants spot3" 'spot3
  'p)
(check-kinds "two kinds are what both are" #f 'spot
  '(if n p deep))
(check-kinds "a field given once is not set" "not set" #f
  '(set! (spot.mark p) 1))
(check-kinds "nor an array's elements" "not set" #f
  '(array.set a 0 1))
(check-kinds "a jump on a cast is to a kind of what it has" "no kind of"
  #f
  '(block out (drop (br_on_cast out link p))))
(check-kinds "data makes an array of numbers" "data is bytes" #f
  '(drop (array.new_data spots bytes 0 1)))
(check-user "a struct is a kind of a struct" "is not (sub struct)"
  '((ggg math))
  '(array bytes u8)
  '(struct odd (sub bytes) [x i32]))

(check-user "a global can be none" "begins as none" '((ggg math))
  '(struct spot [x f32])
  '(var kept (ref spot)))
(check-user "unless it says what it begins as" #f '((ggg math))
  '(struct spot [x f32])
  '(func (f [x i32]) -> i32 x)
  '(var kept (ref spot) (struct.new spot 1.0))
  '(var doer funcref (ref.func f))
  '(var small i31ref (ref.i31 5)))
(check-user "which is made of constants" "of constants" '((ggg math))
  '(struct spot [x f32])
  '(func (f) -> f32 1.0)
  '(var kept (ref spot) (struct.new spot (f))))
(check-user "and of its type" "of constants" '((ggg math))
  '(struct spot [x f32])
  '(struct other [x f32])
  '(var kept (ref spot) (struct.new other 1.0)))
;;; A match introduces a read-only snapshot of the value that passed
;;; the test. The source keeps its declared type and can be reassigned.

(define (check-names what words . body)
  (check-user what words '()
    '(layout def [kind i32] [next (@? def)])
    '(layout fn (sub def) [params i32])
    '(layout gvar (sub def) [type i32])
    '(sum-layout (def d) (def.kind d) [1 fn] [2 gvar])
    `(func (f [x (@? def)] [a (@ fn)] [b (@ gvar)])
       (when-some (y x)
         (when-is (z fn y) ,@body)))))

(check-names "the source can be set to the tested kind" #f
  '(set! x a))
(check-names "the source can be set to another kind" #f
  '(set! x b) '(drop (fn.params z)))
(check-names "by a local.tee too" #f
  '(drop (local.tee x b)) '(drop (fn.params z)))
(check-names "and where several are set" #f
  '(set! (values x a) (values b a)) '(drop (fn.params z)))
(check-names "and by a jump back to a loop in the form" #f
  '(loop again (br again x b)))
(check-names "a let can shadow the matches" #f
  '(let ([z 1] [y 2]) (set! x b) (inc! z)))
(check-names "a nested match cannot be assigned even the same type"
  "z is a read-only match. Bind a mutable copy with let"
  '(set! z a))
(check-names "an outer match stays read-only" "y is a read-only match"
  '(drop (local.tee y a)))
(check-names "a multiple assignment cannot set a match"
  "z is a read-only match"
  '(set! (values x z) (values b a)))
(check-names "a loop transfer cannot set a match" "z is a read-only match"
  '(loop again (br again z a)))
(check-names "a same-name match shadows the source" "x is a read-only match"
  '(when-is (x fn x) (set! x a)))
(check-names "a mutable copy can be assigned" #f
  '(let ([w z]) (set! w a) (drop (fn.params z))))
(check-names "wrapping the source in begin leaves the same rule" #f
  '(let ([w (@ def) z]) (when-is (v fn (begin w)) (set! w b))))

;;; What can't be none is given what it begins as, and is set by nothing
;;; that is another type: a variable, a field, an element, a place of one.
(check-names "a place that can't be none begins as something"
  "w can't be none, and is given no first value: give it one, or say (@? \
   fn), which begins as none"
  '(let ([w (@ fn)]) (set! w a)))
(check-names "one that can be begins as none" #f
  '(let ([w (@? fn)]) (set! w a)))
(define (check-places what words . body)
  (check-user what words '()
    '(layout fn [params i32])
    '(struct held [what (@ fn)])
    '(array places (@ fn))
    '(array spaces (@? fn))
    '(data-aside bytes i32 1 2 3)
    `(func (f [at (@ (@ fn))] [n i32]) ,@body)))
(check-places "a struct with such a field has no default"
  "a field of held can't be none, and has no value to begin as"
  '(drop (struct.new_default held)))
(check-places "nor has an array of them"
  "an element of places can't be none, and has no value to begin as"
  '(drop (array.new_default places n)))
(check-places "an array of what can be none has" #f
  '(drop (array.new_default spaces n)))
(check-places "bytes are no places"
  "holds places, and data is bytes: to make them none, use \
   array.new_default or array.fill"
  '(drop (array.new_data spaces bytes 0 3)))
(check-places "a number is not stored where a place is"
  "i32.store takes (@ i32), and is given (@ (@ fn))"
  '(i32.store at n))
(check-places "nor by what only one thread does at a time"
  "i32.atomic.store takes (@ i32), and is given (@ (@ fn))"
  '(i32.atomic.store at n))
(check-places "nor at the place of a load of one"
  "place-of takes no load from an (@ (@ fn)): that is where its place is"
  '(i32.store (place-of (i32.load at)) n))
(check-places "but where it is said to hold a number" #f
  '(inc! (^ (place-of (i32.load ((@ i32) at)))) n))
(check-places "a place is loaded as a number" #f
  '(drop (+ (i32.load at) (i32.atomic.load at)))
  '(drop (+ (i64.load32_s at) (i64.load32_u at) (i64.atomic.load32_u at)))
  '(drop (i32x4.add (v128.load32_zero at) (v128.load32_splat at)))
  '(drop (v128.load32_lane 1 at (i32x4.splat 0)))
  '(drop (memory.atomic.notify at 1)))
(check-places "and no number is stored by the name of a load"
  "i64.store32 takes (@ i32), and is given (@ (@ fn)): ^ sets it"
  '(set! (i64.load32_u at) 1))
(check-places "what is at an offset from one is not known"
  "place-of takes no load from an (@ (@ fn))"
  '(drop (^ (place-of (i32.load offset=4 at)))))
(check-places "there is no place of what an atomic add reads"
  "place-of: it is of a field or a load"
  '(drop (^ (place-of (i32.atomic.rmw.add at)))))

;;; A variable of the module's says what is wrong in its first value.
(check-user "a module's reference begins as no array of what is never none"
  "an element of places can't be none, and has no value to begin as"
  '()
  '(layout fn [params i32])
  '(array places (@ fn))
  '(var all (ref null places) (array.new_default places 4)))
(check-user "nor as what is not defined" "fast is not defined" '()
  '(struct spot [x f32])
  '(var kept (ref null spot) (fast 1.0)))

;;; A number that a call gives is known in the body of a function that is
;;; written out up to where the body sets the parameter, by whatever
;;; name: what comes after is made of no number, and refused for none.
(define (check-set what words . body)
  (check-user what words '()
    '(layout fn [params i32])
    '(buffer fns fn 4)
    '(macro (itself x) x)
    `(func inline (g [i i32] [x f32]) -> i32 ,@body)
    '(func (f) -> i32 (g 4 9.0))))
(check-set "a number is known, and is no place"
  "this is the place after the last of fns"
  '(fn.params (+ fns i)))
(check-set "but once it is set by a macro" #f
  '(set! (itself i) 0)
  '(fn.params (+ fns i)))
(check-set "a branch that a number took is not the only one after it" #f
  '(set! (itself i) 0)
  '(let ([r (if (= i 4) 1 x)]) (i32 (sqrt r))))

;;; What a call of a function for any type is given is worked out with
;;; nothing said of its names: a return in it is the caller's.
(define (check-any what words . body)
  (check-user what words '()
    '(layout fn [params i32])
    '(layout gvar [type i32])
    '(func inline (same [p (@ T)]) -> (@ T) (any T) p)
    '(func (second [p (@ T)] [q (@ U)]) -> (@ U) (any T U) q)
    `(func (f [p (@ T)] [q (@ U)] [n i32]) -> (@ T) (any T U) ,@body)))
(check-any "a return in an operand gives what the function returns" #f
  '(drop (same (if n (then (return p)) (else q))))
  'p)
(check-any "and nothing else"
  "return wants (@ T), has (@ U)"
  '(drop (same (if n (then (return q)) (else q))))
  'p)
(check-any "a last call in an operand is held to it too"
  "second returns (@ U), and this function returns (@ T)"
  '(drop (same (if n (then (return_call second p q)) (else q))))
  'p)
(check-any "a last call returns what its operands say" #f
  '(return_call second q p))

;;; What doesn't fit its place is refused, where its bits would be lost.
(check-user "a buffer holds no fewer than none" "none or more, and no \
                                                    more than memory has \
                                                    room for: this is -4"
  '()
  '(buffer b u8 (- 4 8)))
(check-user "nor a field" "a field holds none or more" '()
  '(layout rec [room u8 -4] [x f32]))
(check-user "data's values fit its type" "300 doesn't fit a u8" '()
  '(data d u8 1 2 300))
(check-user "an i32 among them too" "4294967296 doesn't fit an i32" '()
  '(data d i32 1 4294967296))
(check-user "a narrow field takes what fits it" #f '()
  '(layout rec [n u8] [m i16] [k i8] [j u16])
  '(func (f [p (@ rec)] [v i32])
     (set! (rec.n p) 255) (set! (rec.n p) -1) (set! (rec.m p) -32768)
     (set! (rec.m p) 65535) (set! (rec.k p) -128) (set! (rec.j p) v)))
(check-user "and no number written out that doesn't"
  "300 doesn't fit rec.n, a field of 8 bits" '()
  '(layout rec [n u8])
  '(func (f [p i32]) (set! (rec.n p) 300)))
(check-user "of 16 bits either" "-40000 doesn't fit rec.m, a field of 16"
  '()
  '(layout rec [m i16])
  '(func (f [p i32]) (set! (rec.m p) -40000)))
(check-user "a shift is by fewer than the bits there are"
  "shl: i32 has 32 bits, and this is by 32" '()
  '(func (f [x i32]) -> i32 (shl x 32)))
(check-user "of an i64 by up to 63" "shr-u: i64 has 64 bits" '()
  '(func (f [x i64]) -> i64 (shr-u (shl x 63) 64)))
(check-user "a string is not compared by =" "(str=? a b) is whether" '()
  '(func (f [s i32]) -> i32 (= s "one")))
(check-user "but two that are known are one string if they hold the same"
  #f '()
  '(const one "one")
  '(func (f [s (@ str)]) -> i32
     (+ (= one "one") (i32.eq (i32 s) (i32 one)))))
(check-user "nor by !=" "!=: a string is its address" '()
  '(func (f [s i32]) -> i32 (!= "one" s)))

;;; An operand takes the type of the one before it, where it is a choice
;;; between numbers written out.
(check-user "a choice of numbers is of its neighbour's type" #f '()
  '(func (f [x i64] [c i32]) -> i32 (>= x (if c 32 64)))
  '(func (g [x f64] [c i32]) -> f64 (* x (if c 0.5 2)))
  '(func (h [x f32] [c i32]) -> f32 (+ x (if c 1 2)))
  '(func (k [x i64] [c i32]) -> i64
     (+ 1 x (cond [(= c 1) 10] [(= c 2) 20] [else 30]))))

;;; A layout in a layout.
(check-user "a field may be a layout, which its fields then take" #f '()
  '(layout pt [x f32] [y f32])
  '(layout wide [a f64] [b u8])
  '(layout seg [tag u8] [a pt] [b pt] [w wide] [last u8])
  '(static-assert (= (size-of seg) 48) "a seg is 48 bytes")
  '(func (f [p (@ seg)]) -> f32 (pt.y (seg.b p)))
  '(func (g [p (@ seg)])
     (set! (pt.x (seg.a p)) 1.5)
     (set! (wide.b (seg.w p)) 7))
  '(func (h [p (@ seg)]) -> i32
     (- (i32 (place-of (wide.b (seg.w p)))) (i32 p))))
(check-user "a field may be of a name that a library gave a type" #f '()
  '(alias paint i64)
  '(layout brush [size u8] [color paint] [others paint 3])
  '(static-assert (= (size-of brush) 40) "a brush is 40 bytes")
  '(func (f [p (@ brush)]) -> paint
     (set! (brush.color p) (i64 7))
     (+ (brush.color p) (^ (brush.others p)))))
(check-user "one defined before it, and not itself"
  "node is not a field's type" '()
  '(layout node [next node] [x f32]))

;;; An impl says its parameters' types and what it returns, as its hook
;;; does, and as a function does.
(check-user "an impl says its types, which are its hook's" #f '()
  '(hook (on-a [w f32] [h i32]) -> f32 0.0)
  '(impl (on-a [w f32] [h i32]) -> f32 (+ w (f32 h)))
  '(func (f) -> f32 (on-a 1.0 2)))
(check-user "a name alone is no parameter of one"
  "a parameter is [name type], not w" '()
  '(hook (on-a [w f32] [h i32]) -> f32 0.0)
  '(impl (on-a w h) (+ w (f32 h))))
(check-user "nor of a function" "a parameter is [name type], not w" '()
  '(func (f w) -> f32 w))
(check-user "and what an impl returns is said, as the hook says it"
  "doesn't have its hook's signature" '()
  '(hook (on-a [w f32] [h i32]) -> f32 0.0)
  '(impl (on-a [w f32] [h i32]) (drop w)))

;;; A macro that never ends is stopped.
(check-user "a macro that uses itself with no end is said"
  "expansion limit: macro depth (200)" '()
  '(macro (m x) (m x))
  '(func (f) -> i32 (+ 1 (m 1))))
(check-user "among definitions too" "expansion limit: macro depth (200)" '()
  '(macro (m x) (begin (m x)))
  '(m 1))
(check-user "and one that ends is not, though it goes deep" #f '()
  '(macro count
     [(count) 0]
     [(count x more ...) (+ 1 (count more ...))])
  '(func (f) -> i32
     (count 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24
            25 26 27 28 29 30 31 32 33 34 35 36 37 38 39 40 41 42 43 44 45
            46 47 48 49 50 51 52 53 54 55 56 57 58 59 60 61 62 63 64)))

;;; Limits belong to a build. A successful turn and the work of
;;; copying its forms count even when the body leaves no instructions.
(expansion-reset! 100 6 100 100)
(check-user "two turns with two pairs each fit exactly" #f '()
  '(func (f) (unroll (i 0 2) (nop))))
(check-user "the next function shares that allowance"
  "expansion limit: unroll (6)" '()
  '(func (f) (unroll (i 0 1))))
(expansion-reset! 100 100 1 100)
(check-user "a retry costs a second inline body"
  "expansion limit: inline (1)" '()
  '(func inline (set-x [x i32]) (set! x 2))
  '(func (f) (set-x 1)))
(expansion-reset! 8 100 100 100)
(check-user "template and pattern repetitions cost macro work"
  "expansion limit: macro (8)" '()
  '(macro (seq x ...) (begin x ...))
  '(func (f) (seq (nop) (nop) (nop))))
(expansion-reset! 100 100 100 3)
(check-user "even a folded form uses up work"
  "expansion limit: work (3)" '()
  '(func (f) -> i32 (+ 1 2 3)))

;;; A host can request cancellation once expansion is underway.
;;; The next build gets a fresh allowance and completes.
(expansion-reset!)
(let ([polls 0])
  (parameterize ([expansion-cancelled?
                  (lambda () (set! polls (+ polls 1)) (= polls 3))])
    (check-user "cancellation during expansion"
      "expansion cancelled\n  expanding unroll" '()
      '(func (f) (unroll (i 0 4096) (nop))))))
(expansion-reset!)
(check-user "another build can complete" #f '()
  '(func (f) (unroll (i 0 4096) (nop))))

(printf "~a of ~a meta checks pass\n" (- checked failed) checked)
(exit (if (zero? failed) 0 1))
