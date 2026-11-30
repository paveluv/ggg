;;; tests/meta.ss — checks schwa's own rules: that the meta layer refuses
;;; what a library may not do, and says so.
;;;
;;;   scheme --script tests/meta.ss
;;;
;;; Each check makes a library from forms given here and expands its
;;; functions; the meta layer must refuse it with a message that holds
;;; the words given, or accept it where none are.

(for-each load
          '("meta/instrs.ss" "meta/schwa.ss" "meta/prelude.ss" "meta/asm.ss"
            "meta/library.ss" "ggg/stack.ss"))

(define failed 0)
(define checked 0)

(define (contains? s part)
  (let ([n (string-length part)])
    (let loop ([i 0])
      (cond [(> (+ i n) (string-length s)) #f]
            [(string=? (substring s i (+ i n)) part) #t]
            [else (loop (+ i 1))]))))

;; Makes the library named from its header's clauses and its forms, and
;; expands the functions it defines.
(define (library! name clauses . forms)
  (let ([lib (load-library-forms! name "a test"
                                  `((library ,name ,@clauses) ,@forms))])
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
(library! '(tests meta part) '((layer kit) (export handed))
  '(func (handed) -> i32 3))

(library! '(tests meta kit)
  '((layer kit)
    (import (tests meta part))
    (export shown also pt count reveal twice reset! on-event handed))
  '(func (shown) -> i32 1)
  '(func (also) -> i32 2)
  '(func (hidden) -> i32 3)
  '(layout pt [x f32] [y f32])
  '(var count i32 0)
  '(var n i32 5)
  '(macro (reveal) '(hidden))
  '(macro (twice x) `(+ ,x ,x))
  '(macro (reset!) '(set! count 0))
  '(hook (on-event [what i32])))

(library! '(tests meta other) '((layer kit) (export shown))
  '(func (shown) -> i32 10))

(define kit '(tests meta kit))

;;; ---------------------------------------------------------------- layers

(check "a library imports the layers below it" #f
  (lambda ()
    (library! '(tests meta low) '((layer gfx) (import (ggg math)))
      '(func (f [x f32]) -> f32 (sin x)))))
(check "it may not import a layer above it" "may not import"
  (lambda ()
    (library! '(tests meta up) '((layer base) (import (ggg math))))))
(check "the host is sealed from an app" "may not import"
  (lambda ()
    (library! '(tests meta app) '((import (ggg host))))))
(check "the shell may import the host" #f
  (lambda ()
    (library! '(tests meta shell) '((layer shell) (import (ggg host)))
      '(func (f) (host-log "hello")))))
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
(check-user "two imports may not give a name two meanings" "comes from both"
  `(,kit (tests meta other)))
(check-user "an imported name can't be defined again" "is imported from"
  (list kit)
  '(func (shown) -> i32 0))
(check-user "schwa's own words can't be defined" "schwa's own"
  '()
  '(func (when) -> i32 0))
(check "an export must be there" "neither defines nor imports"
  (lambda () (library! '(tests meta gives) '((export nothing)))))
(check-user "a kit hands on what its part exports" #f (list kit)
  '(func (f) -> i32 (handed)))
(check-user "a layout's name exports its fields" #f (list kit)
  '(func (f [p i32]) -> f32 (+ (pt.x p) (f32 pt.size))))
(check-user "a layout isn't a value" "not a value" (list kit)
  '(func (f) -> i32 pt))

;;; ---------------------------------------------------------------- macros

(check-user "a macro writes names of its own library" #f (list kit)
  '(func (f) -> i32 (reveal)))
(check-user "they don't mean its user's" #f (list kit)
  '(func (hidden) -> f32 0.5)
  '(func (f) -> i32 (reveal)))
(check-user "an operand keeps its user's meaning" #f (list kit)
  '(var n i32 1)
  '(func (f) -> i32 (twice (+ n 1))))
(check-user "a bare name that means two things is refused"
  "means one thing"
  (list kit)
  '(var n i32 1)
  '(func (f) -> i32 (twice n)))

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

;;; ---------------------------------------------------------------- hooks

(check-user "a hook's signature holds" "signature" (list kit)
  '(func (on-event [what f32]) (nop)))
(check-user "a library fills a hook it imports" #f (list kit)
  '(func (on-event [what i32]) (nop)))
(check-user "a hook is filled once" "is imported from" (list kit)
  '(func (on-event [what i32]) (nop)))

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

(printf "~a of ~a meta checks pass\n" (- checked failed) checked)
(exit (if (zero? failed) 0 1))
