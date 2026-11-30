;;; meta/prelude.ss — schwa's own words, which every library can name:
;;; the operators that choose an instruction by their operands' types,
;;; the conversions, and the forms for control. Each stands for the one
;;; WAT instruction, or the few, that it names; nothing here runs in the
;;; module.

;; Returns the one type that the nodes with a type have, or lit if all
;; are literals.
(define (common-type who nodes)
  (let loop ([nodes nodes] [t 'lit])
    (cond
      [(null? nodes) t]
      [(lit? (car nodes)) (loop (cdr nodes) t)]
      [(not (value-type? (node-type (car nodes))))
       (schwa-error "~a: an operand has no value" who)]
      [(or (eq? t 'lit) (eq? t (node-type (car nodes))))
       (loop (cdr nodes) (node-type (car nodes)))]
      [else (schwa-error "~a: ~a and ~a don't mix" who t
                       (node-type (car nodes)))])))

;; Returns the instruction over a and b that their type calls for:
;; int-op or float-op, either of which may be #f. Two literals are worked
;; out here, by fold.
(define (binary who fold int-op float-op result a b)
  (let ([t (common-type who (list a b))])
    (if (eq? t 'lit)
        (make-node (fold (lit-value a) (lit-value b)) 'lit)
        (let ([name (if (int-type? t) int-op float-op)])
          (unless name (schwa-error "~a: not for ~a" who t))
          (make-node `(,(sym t "." name) ,(co a t who) ,(co b t who))
                     (or result t))))))

(define (unary who fold int-op float-op x)
  (let ([t (common-type who (list x))])
    (if (eq? t 'lit)
        (make-node (fold (lit-value x)) 'lit)
        (let ([name (if (int-type? t) int-op float-op)])
          (unless name (schwa-error "~a: not for ~a" who t))
          (make-node `(,(sym t "." name) ,(co x t who)) t)))))

(define (lit-is? n v) (and (lit? n) (eqv? (lit-value n) v)))

(define (truth b) (if b 1 0))

;;; ---------------------------------------------------------------- arithmetic

(define (add2 a b)
  (cond [(lit-is? a 0) b]
        [(lit-is? b 0) a]
        [else (binary '+ + 'add 'add #f a b)]))

(define (mul2 a b)
  (cond [(lit-is? a 1) b]
        [(lit-is? b 1) a]
        [else (binary '* * 'mul 'mul #f a b)]))

(define (sub2 a b)
  (if (lit-is? b 0) a (binary '- - 'sub 'sub #f a b)))

(define (negate x)
  (let ([t (common-type '- (list x))])
    (cond
      [(eq? t 'lit) (make-node (- (lit-value x)) 'lit)]
      [(int-type? t)
       (make-node `(,(sym t ".sub") (,(sym t ".const") 0) ,(co x t '-)) t)]
      [else (make-node `(,(sym t ".neg") ,(co x t '-)) t)])))

(define-op (+ a . more) (fold-left add2 a more))
(define-op (* a . more) (fold-left mul2 a more))
(define-op (- a . more)
  (if (null? more) (negate a) (fold-left sub2 a more)))
(define-op (/ a b) (binary '/ / 'div_s 'div #f a b))
(define-op (/u a b) (binary '/u quotient 'div_u #f #f a b))
(define-op (rem a b) (binary 'rem remainder 'rem_s #f #f a b))
(define-op (rem-u a b) (binary 'rem-u remainder 'rem_u #f #f a b))

(define-op (min a . more)
  (fold-left (lambda (a b) (binary 'min min #f 'min #f a b)) a more))
(define-op (max a . more)
  (fold-left (lambda (a b) (binary 'max max #f 'max #f a b)) a more))
(define-op (copysign a b)
  (binary 'copysign (lambda (a b) (if (< b 0) (- (abs a)) (abs a)))
          #f 'copysign #f a b))

(define-op (abs x) (unary 'abs abs #f 'abs x))
(define-op (sqrt x) (unary 'sqrt sqrt #f 'sqrt x))
(define-op (floor x) (unary 'floor floor #f 'floor x))
(define-op (ceil x) (unary 'ceil ceiling #f 'ceil x))
(define-op (trunc x) (unary 'trunc truncate #f 'trunc x))
(define-op (nearest x) (unary 'nearest round #f 'nearest x))

;;; ---------------------------------------------------------------- comparing

(define-syntax define-compare
  (syntax-rules ()
    [(_ name fold int-op float-op)
     (define-op (name a b)
       (binary 'name (lambda (a b) (truth (fold a b))) int-op float-op
               'i32 a b))]))

(define-compare = = 'eq 'eq)
(define-compare != (lambda (a b) (not (= a b))) 'ne 'ne)
(define-compare < < 'lt_s 'lt)
(define-compare <= <= 'le_s 'le)
(define-compare > > 'gt_s 'gt)
(define-compare >= >= 'ge_s 'ge)
(define-compare <u < 'lt_u #f)
(define-compare <=u <= 'le_u #f)
(define-compare >u > 'gt_u #f)
(define-compare >=u >= 'ge_u #f)

;;; ---------------------------------------------------------------- truth
;;; A truth is an i32: zero is false, and anything else true.

(define-op (not x)
  (let ([t (common-type 'not (list x))])
    (cond
      [(eq? t 'lit) (make-node (truth (eqv? (lit-value x) 0)) 'lit)]
      [(int-type? t) (make-node `(,(sym t ".eqz") ,(co x t 'not)) 'i32)]
      [else (schwa-error "not: not for ~a" t)])))

;; and and or work out only the operands they need, left to right.
(define-op (and a . more)
  (let loop ([a a] [more more])
    (if (null? more)
        (make-node (co a 'i32 'and) 'i32)
        (make-node `(if (result i32) ,(co a 'i32 'and)
                        (then ,(co (loop (car more) (cdr more)) 'i32 'and))
                        (else (i32.const 0)))
                   'i32))))

(define-op (or a . more)
  (let loop ([a a] [more more])
    (if (null? more)
        (make-node (co a 'i32 'or) 'i32)
        (make-node `(if (result i32) ,(co a 'i32 'or)
                        (then (i32.const 1))
                        (else ,(co (loop (car more) (cdr more)) 'i32 'or)))
                   'i32))))

;;; ---------------------------------------------------------------- bits

(define-op (bit-and a . more)
  (fold-left (lambda (a b) (binary 'bit-and bitwise-and 'and #f #f a b))
             a more))
(define-op (bit-or a . more)
  (fold-left (lambda (a b) (binary 'bit-or bitwise-ior 'or #f #f a b))
             a more))
(define-op (bit-xor a . more)
  (fold-left (lambda (a b) (binary 'bit-xor bitwise-xor 'xor #f #f a b))
             a more))
(define-op (shl a n)
  (binary 'shl bitwise-arithmetic-shift-left 'shl #f #f a n))
(define-op (shr a n)
  (binary 'shr bitwise-arithmetic-shift-right 'shr_s #f #f a n))
(define-op (shr-u a n)
  (binary 'shr-u bitwise-arithmetic-shift-right 'shr_u #f #f a n))

;;; ---------------------------------------------------------------- converting
;;; (f32 x), (f64 x), (i32 x) and (i64 x) give x that type, whatever type
;;; it has. A float becomes a whole number by dropping its fraction, and
;;; one too big becomes the biggest there is: nothing here traps.

(define (convert to x how)
  (let ([t (node-type x)])
    (cond
      [(eq? t 'lit) (make-node (lit->wat (lit-value x) to) to)]
      [(eq? t to) x]
      [(assq t how)
       => (lambda (row) (make-node `(,(cdr row) ,(co x t to)) to))]
      [else (schwa-error "~a: not from ~a" to t)])))

(define-op (f32 x)
  (convert 'f32 x '((i32 . f32.convert_i32_s) (i64 . f32.convert_i64_s)
                    (f64 . f32.demote_f64))))
(define-op (f64 x)
  (convert 'f64 x '((i32 . f64.convert_i32_s) (i64 . f64.convert_i64_s)
                    (f32 . f64.promote_f32))))
(define-op (i32 x)
  (convert 'i32 x '((i64 . i32.wrap_i64) (f32 . i32.trunc_sat_f32_s)
                    (f64 . i32.trunc_sat_f64_s))))
(define-op (i64 x)
  (convert 'i64 x '((i32 . i64.extend_i32_s) (f32 . i64.trunc_sat_f32_s)
                    (f64 . i64.trunc_sat_f64_s))))
;; The same from a whole number without a sign.
(define-op (f32-u x) (convert 'f32 x '((i32 . f32.convert_i32_u))))
(define-op (i64-u x) (convert 'i64 x '((i32 . i64.extend_i32_u))))

;;; ---------------------------------------------------------------- control

(macro (when test . body) `(if ,test (then ,@body)))
(macro (unless test . body) `(if (not ,test) (then ,@body)))

;; (cond [test form ...] ... [else form ...])
(macro (cond . clauses)
  (let loop ([clauses clauses])
    (cond
      [(null? clauses) '(begin)]
      [(eq? (caar clauses) 'else) `(begin ,@(cdar clauses))]
      [(null? (cdr clauses))
       `(if ,(caar clauses) (then ,@(cdar clauses)))]
      [else `(if ,(caar clauses)
                 (then ,@(cdar clauses))
                 (else ,(loop (cdr clauses))))])))

(macro (while test . body)
  (let ([out (fresh 'out)] [top (fresh 'top)])
    `(block ,out
       (loop ,top
         (br_if ,out (not ,test))
         ,@body
         (br ,top)))))

;; (for (i from to) form ...) runs the forms with i, an i32, from `from`
;; up to but not including `to`, which is worked out once.
(macro (for spec . body)
  (let ([i (car spec)]
        [end (fresh 'end)] [out (fresh 'out)] [top (fresh 'top)])
    `(let ([,i i32 ,(cadr spec)]
           [,end i32 ,(caddr spec)])
       (block ,out
         (loop ,top
           (br_if ,out (i32.ge_s ,i ,end))
           ,@body
           (set! ,i (i32.add ,i 1))
           (br ,top))))))

(macro (inc! place . by)
  `(set! ,place (+ ,place ,(if (null? by) 1 (car by)))))
(macro (dec! place . by)
  `(set! ,place (- ,place ,(if (null? by) 1 (car by)))))

;;; ---------------------------------------------------------------- tests
;;; (test name form ...) defines a function that the module exports as
;;; "test:name". It returns 0 if every check in it holds, or else the
;;; number of the first check that doesn't, counting from 1.

(define-syntax test
  (syntax-rules ()
    [(_ name . body)
     (let ([f (sym "test:" 'name)])
       (def-func! f '() (append '(-> i32) `body '(0)))
       (expose! (symbol->string f) f))]))

(macro (check test)
  (set! *checks* (+ *checks* 1))
  `(if (not ,test) (then (return ,*checks*))))

(macro (check-near a b eps)
  `(check (< (abs (- ,a ,b)) ,eps)))
