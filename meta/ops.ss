;;; meta/ops.ss — schwa's operators, which every library can name: the
;;; ones that choose an instruction by their operands' types, and the
;;; conversions. Each stands for the one WAT instruction, or the few,
;;; that it names; nothing here runs in the module.
;;;
;;; An operator whose operands are all literals is worked out here, as
;;; the module is built. A literal is a whole number or a float: whole
;;; numbers stay exact, and one divided by another is whole if it goes
;;; evenly and a float if not.
;;;
;;; An operator takes vectors as it takes numbers, and stands for the
;;; instruction of their lanes: + of two f32x4 is f32x4.add. A literal
;;; beside a vector is in every lane, and a vector whose lanes aren't
;;; said, a v128, takes the lanes of the one beside it. A compare of
;;; vectors leaves a mask, a vector of whole numbers that are all ones
;;; where it held, and not a truth.

;; (define-op (name operand ...) body ...) defines an operator: body
;; returns a node, from its operands' nodes.
(define-syntax define-op
  (syntax-rules ()
    [(_ (name . args) body ...)
     (def! 'name (make-op 'name (lambda args body ...) #f *lib*))]))

;; Returns the one type that the nodes with a type have, or lit if all
;; are literals. A string is the i32 that its address is, and a v128 has
;; the lanes of the vector beside it.
(define (common-type who nodes)
  (let loop ([nodes nodes] [t 'lit])
    (cond
      [(null? nodes)
       (when (eq? t 'v128)
         (schwa-error "~a: nothing says the lanes of its vector: \
                       (f32x4 v) says them"
                      who))
       t]
      [(lit? (car nodes)) (loop (cdr nodes) t)]
      [else
       (let ([nt (if (str? (car nodes)) 'i32 (node-type (car nodes)))])
         (cond
           [(values-type? nt)
            (schwa-error "~a: an operand has several values" who)]
           [(not (value-type? nt))
            (schwa-error "~a: an operand has no value" who)]
           [(ref-type? nt)
            (schwa-error "~a: a reference is not a number" who)]
           [(eq? t 'lit) (loop (cdr nodes) nt)]
           [(unify-types t nt) => (lambda (t) (loop (cdr nodes) t))]
           [else (schwa-error "~a: ~a and ~a don't mix~a" who t nt
                              (unsaid-type-text t nt))]))])))

;; What is said after a mistake of two types of one kind and two
;; widths, of which the narrower is what a number written out is where
;; nothing says its type: an i32, or an f32 with a point.
(define (unsaid-type-text a b)
  (cond
    [(and (memq a '(f32 f64)) (memq b '(f32 f64)) (not (eq? a b)))
     ": a number written out is an f32 where nothing says its type, as a \
      let's [x 0.5] is; [x f64 0.5] says f64"]
    [(and (memq a '(i32 i64)) (memq b '(i32 i64)) (not (eq? a b)))
     ": a number written out is an i32 where nothing says its type, as a \
      let's [x 0] is; [x i64 0] says i64"]
    [else ""]))

;; Returns the instruction of lanes t that an operator stands for, over
;; its operands: the one named by the first of `names` that WebAssembly
;; has for those lanes. The instructions on bits are the same for any
;; lanes. A compare leaves a mask.
(define (lanes-instr who t names compare? nodes)
  (let loop ([names (filter values names)])
    (when (null? names)
      (schwa-error "~a: WebAssembly has no instruction for it on ~a" who t))
    (let ([name (if (memq (car names) '(and or xor not))
                    (sym "v128." (car names))
                    (sym t "." (car names)))])
      (if (hashtable-ref *instrs* name #f)
          (make-node `(,name ,@(map (lambda (n) (co n t who)) nodes))
                     (if compare? (mask-lanes t) t))
          (loop (cdr names))))))

;; The names to try for lanes t, of an operator that is int-op on whole
;; numbers and float-op on floats: the one for its kind of lanes first.
(define (lanes-names t int-op float-op)
  (if (float-lanes? t) (list float-op int-op) (list int-op float-op)))

;; A number beside a vector is in every lane of a vector like it: (* v
;; x) is v with each of its lanes times x. Returns the vector, or the
;; node as it is where it is none such.
(define (spread n beside who)
  (let ([t (and (not (lit? beside)) (not (str? beside))
                (node-type beside))])
    (if (and t (lanes-type? t) (not (lit? n)) (not (str? n))
             (eq? (node-type n) (lane-type t)))
        (make-node `(,(sym t ".splat") ,(co n (lane-type t) who)) t)
        n)))

;;; A constant of a type, one instruction that leaves a number or a
;;; vector, is known as the module is built too: an operator of two is
;;; worked out here as its instruction would work them out, and an if
;;; whose test is one is the branch that it takes. Not what a call left
;;; (stays!), nor a borrower's read, unless that is of a number given to
;;; a function that is written out, whose body never sets the parameter
;;; (number-read, vary!). Not where the instruction would trap, nor
;;; where it leaves a NaN, whose bits WebAssembly doesn't say.

;; Whether WAT form w is a constant of a type, known as the module is
;; built.
(define (known? w)
  (and (pair? w)
       (memq (car w) '(i32.const i64.const f32.const f64.const v128.const))
       (not (stays? w))))

;; A whole number's bits, as the number with a sign that they are.
(define (signed v bits)
  (let ([v (mod v (expt 2 bits))])
    (if (>= v (expt 2 (- bits 1))) (- v (expt 2 bits)) v)))

;; A float as an f32 has it.
(define (single x)
  (let ([bv (make-bytevector 4)])
    (bytevector-ieee-single-set! bv 0 x 'little)
    (bytevector-ieee-single-ref bv 0 'little)))

;; What an operator, `how`, leaves of whole numbers of `bits` bits, x and
;; y with their sign, as its instruction would: #f where that would
;; trap.
(define (fold-bits how bits x y)
  (let ([ux (mod x (expt 2 bits))]
        [uy (mod y (expt 2 bits))]
        [by (bitwise-and y (- bits 1))])
    (and (not (and (memq how '(/ /u rem rem-u))
                   (or (zero? y)
                       (and (eq? how '/) (= y -1)
                            (= x (- (expt 2 (- bits 1))))))))
         (case how
           [(+) (+ x y)]
           [(-) (- x y)]
           [(*) (* x y)]
           [(/) (quotient x y)]
           [(/u) (quotient ux uy)]
           [(rem) (remainder x y)]
           [(rem-u) (remainder ux uy)]
           [(bit-and) (bitwise-and x y)]
           [(bit-or) (bitwise-ior x y)]
           [(bit-xor) (bitwise-xor x y)]
           [(shl) (bitwise-arithmetic-shift-left x by)]
           [(shr) (bitwise-arithmetic-shift-right x by)]
           [(shr-u) (bitwise-arithmetic-shift-right ux by)]
           [(=) (truth (= x y))]
           [(!=) (truth (not (= x y)))]
           [(<) (truth (< x y))]
           [(<=) (truth (<= x y))]
           [(>) (truth (> x y))]
           [(>=) (truth (>= x y))]
           [(<u) (truth (< ux uy))]
           [(<=u) (truth (<= ux uy))]
           [(>u) (truth (> ux uy))]
           [(>=u) (truth (>= ux uy))]
           [(min) (min x y)]
           [(max) (max x y)]
           [(min-u) (if (< ux uy) x y)]
           [else (if (> ux uy) x y)]))))

;; The number that a constant of a float leaves: an f32's is that
;; exactly. Or #f, of one that is written as no number.
(define (real-of w)
  (let ([v (cadr w)])
    (and (real? v)
         (if (eq? (car w) 'f32.const) (single (inexact v)) (inexact v)))))

;; Whether a float's sign is -.
(define (minus? x) (or (fl< x 0.0) (eqv? x -0.0)))

;; The lesser of two numbers, both whole or both floats, and the greater,
;; as the instructions have them: of 0 and -0, min is -0 and max 0.
(define (least x y)
  (cond [(exact? x) (min x y)]
        [(fl= x y) (if (minus? x) x y)]
        [else (min x y)]))
(define (most x y)
  (cond [(exact? x) (max x y)]
        [(fl= x y) (if (minus? x) y x)]
        [else (max x y)]))

;; A float as it is written into the module: what is no number is the
;; one whose sign is clear, whichever sign the machine gave it, as schwac
;; writes it.
(define (float-out x)
  (let ([x (inexact x)])
    (if (nan? x) +nan.0 x)))

;; The sixteen bytes of a vector written out, or #f.
(define (vector-bytes w)
  (let ([shape (and (pair? (cdr w)) (assq (cadr w) simd-shapes))])
    (and shape (= (length (cddr w)) (cadr shape))
         (let ([size (caddr shape)]
               [float? (cadddr shape)]
               [bv (make-bytevector 16 0)])
           (let loop ([xs (cddr w)] [at 0])
             (cond
               [(null? xs) bv]
               [(and float? (real? (car xs)))
                (if (= size 4)
                    (bytevector-ieee-single-set! bv at (float-out (car xs))
                                                 'little)
                    (bytevector-ieee-double-set! bv at (float-out (car xs))
                                                 'little))
                (loop (cdr xs) (+ at size))]
               [(and (not float?) (exact? (car xs)) (integer? (car xs)))
                (bytevector-uint-set! bv at
                                      (mod (car xs) (expt 2 (* 8 size)))
                                      'little size)
                (loop (cdr xs) (+ at size))]
               [else #f]))))))

;; The constant of type t that an operator, `how`, leaves of two, a and
;; b, as its instruction would; or #f. An f32's is worked out as an f64
;; and then made an f32, which for + - * / is what the f32's own
;; instruction gives. A vector's, lane by lane, is of + - * / of lanes
;; of 32 or 64 bits, and of the operators on bits.
(define (fold-typed how t a b)
  (case t
    [(i32 i64)
     (let* ([bits (if (eq? t 'i32) 32 64)]
            [v (fold-bits how bits (signed (cadr a) bits)
                          (signed (cadr b) bits))])
       (cond
         [(not v) #f]
         [(memq how '(= != < <= > >= <u <=u >u >=u)) `(i32.const ,v)]
         [else `(,(car a) ,(signed v bits))]))]
    [(f32 f64)
     (let ([x (real-of a)]
           [y (real-of b)])
       (and x y (not (nan? x)) (not (nan? y))
            (let ([r (case how
                       [(+) (fl+ x y)]
                       [(-) (fl- x y)]
                       [(*) (fl* x y)]
                       [(/) (fl/ x y)]
                       [(min) (least x y)]
                       [(max) (most x y)]
                       [(copysign) (if (eq? (minus? x) (minus? y))
                                       x
                                       (fl* -1.0 x))]
                       [(=) (truth (fl= x y))]
                       [(!=) (truth (not (fl= x y)))]
                       [(<) (truth (fl< x y))]
                       [(<=) (truth (fl<= x y))]
                       [(>) (truth (fl> x y))]
                       [(>=) (truth (fl>= x y))]
                       [else #f])])
              (cond
                [(not r) #f]
                [(exact? r) `(i32.const ,r)]
                [(nan? r) #f]
                [(eq? t 'f32) `(f32.const ,(single r))]
                [else `(f64.const ,r)]))))]
    [else
     ;; a's lanes, b's, and what they leave
     (let ([x (vector-bytes a)]
           [y (vector-bytes b)]
           [size (caddr (assq t simd-shapes))]
           [lane (lane-type t)]
           [r (make-bytevector 16 0)])
       (and
        x y
        (cond
          [(memq how '(bit-and bit-or bit-xor))
           (do ([at 0 (+ at 1)]) ((= at 16) #t)
             (bytevector-u8-set!
              r at
              ((case how
                 [(bit-and) bitwise-and]
                 [(bit-or) bitwise-ior]
                 [else bitwise-xor])
               (bytevector-u8-ref x at) (bytevector-u8-ref y at))))]
          [(and (memq how '(+ - * /)) (memv size '(4 8)))
           (let loop ([at 0])
             (or (= at 16)
                 (let* ([of (lambda (bv)
                              (case lane
                                [(f32) `(f32.const
                                         ,(bytevector-ieee-single-ref
                                           bv at 'little))]
                                [(f64) `(f64.const
                                         ,(bytevector-ieee-double-ref
                                           bv at 'little))]
                                [else `(,(sym lane ".const")
                                        ,(bytevector-sint-ref bv at 'little
                                                              size))]))]
                        [v (fold-typed how lane (of x) (of y))])
                   (and v
                        (begin
                          (case lane
                            [(f32) (bytevector-ieee-single-set!
                                    r at (float-out (cadr v)) 'little)]
                            [(f64) (bytevector-ieee-double-set!
                                    r at (float-out (cadr v)) 'little)]
                            [else (bytevector-uint-set!
                                   r at (mod (cadr v) (expt 2 (* 8 size)))
                                   'little size)])
                          (loop (+ at size)))))))]
          [else #f])
        `(v128.const i64x2 ,(bytevector-s64-ref r 0 'little)
                     ,(bytevector-s64-ref r 8 'little))))]))

;; The node of an operator's instruction over two operands, n, of type
;; t: the constant that it leaves, of two constants, where that is
;; worked out here (fold-typed); or n.
(define (typed-node how t n)
  (let ([w (node-wat n)])
    (or (and (= (length w) 3) (known? (cadr w)) (known? (caddr w))
             (let ([r (fold-typed how t (cadr w) (caddr w))])
               (and r (make-node r (node-type n)))))
        n)))

;; Returns the instruction over a and b that their type calls for:
;; int-op or float-op, either of which may be #f. Two literals are worked
;; out here, by fold.
(define (binary who fold int-op float-op result a b)
  (let* ([tee (let ([tee *tee*]) (set! *tee* #f) tee)]
         [a (spread a b who)]
         [b (spread b a who)]
         [t (common-type who (list a b))])
    (cond
      [(eq? t 'lit)
       ;; a whole number beside a float is a float first: to Scheme a
       ;; whole 0 times a float is a whole 0, and less a float is that
       ;; float's negation, which makes -0.0 of 0.0
       (let ([x (lit-value a)] [y (lit-value b)])
         (make-node (if (and (exact? x) (exact? y))
                        (fold x y)
                        (fold (inexact x) (inexact y)))
                    'lit))]
      [(lanes-type? t)
       (typed-node who t
                   (lanes-instr who t (lanes-names t int-op float-op) result
                                (list a b)))]
      [else
       (let ([name (if (int-type? t) int-op float-op)])
         (unless name (schwa-error "~a: not for ~a" who t))
         (when (memq name '(div_s rem_s lt_s le_s gt_s ge_s shr_s))
           (sign-fits! who a t)
           (sign-fits! who b t))
         (let* ([ca (co a t who)]
                [cb (co b t who)]
                ;; a check's comparison keeps what it compares, and one
                ;; of how near two are the two (check)
                [tee (and tee (or result (eq? who '-))
                          (not (and (known? ca) (known? cb))))]
                [xa (and tee (new-local! 'checked t))]
                [ca (if tee `(local.tee ,(set-of! xa) ,ca) ca)]
                [xb (and tee (new-local! 'checked t))]
                [cb (if tee `(local.tee ,(set-of! xb) ,cb) cb)])
           (when tee (set! *teed* (list t xa xb)))
           (typed-node who t
                       (make-node `(,(sym t "." name) ,ca ,cb)
                                  (or result t)))))])))

;; A number from 2^31 up fits an i32 as its bits, and those are a
;; negative number to an operator that takes a sign: beside an i32 that
;; is worked out it is refused there, where it would be taken as the
;; number it isn't. The operator's like without a sign is named.
(define (sign-fits! who n t)
  (when (and (eq? t 'i32) (lit? n) (exact? (lit-value n))
             (integer? (lit-value n)) (> (lit-value n) 2147483647))
    (let* ([name (symbol->string who)]
           [last (string-ref name (- (string-length name) 1))])
      (schwa-error "~a: ~a is a negative number as an i32, and ~a takes \
                    its sign: ~a~au takes none"
                   who (lit-value n) who who
                   (if (char-alphabetic? last) "-" "")))))

(define (unary who fold int-op float-op x)
  (let ([t (common-type who (list x))])
    (cond
      [(eq? t 'lit) (make-node (fold (lit-value x)) 'lit)]
      [(lanes-type? t)
       (lanes-instr who t (lanes-names t int-op float-op) #f (list x))]
      [else
       (let ([name (if (int-type? t) int-op float-op)])
         (unless name (schwa-error "~a: not for ~a" who t))
         (make-node `(,(sym t "." name) ,(co x t who)) t))])))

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
  (if (and (lit-is? b 0) (not *tee*))
      a
      (binary '- - 'sub 'sub #f a b)))

(define (negate x)
  (let ([t (common-type '- (list x))])
    (cond
      [(eq? t 'lit) (make-node (- (lit-value x)) 'lit)]
      [(lanes-type? t) (lanes-instr '- t '(neg) #f (list x))]
      [(int-type? t)
       (make-node `(,(sym t ".sub") (,(sym t ".const") 0) ,(co x t '-)) t)]
      [else (make-node `(,(sym t ".neg") ,(co x t '-)) t)])))

(define-op (+ a . more) (fold-left add2 a more))
(define-op (* a . more) (fold-left mul2 a more))
(define-op (- a . more)
  (if (null? more) (negate a) (fold-left sub2 a more)))
;; Returns a over b as a literal: whole if it goes evenly, and else a
;; float: one float divided by another, as an engine would, and not the
;; float nearest to the ratio, which past 2^53 may be another.
(define (lit/ a b)
  (let ([q (/ a b)])
    (if (and (exact? q) (not (integer? q)))
        (/ (inexact a) (inexact b))
        q)))

;; Returns the square root of a literal, which may not be negative.
(define (lit-sqrt x)
  (when (< x 0) (schwa-error "sqrt: ~s is negative" x))
  (sqrt x))

(define-op (/ a b) (binary '/ lit/ 'div_s 'div #f a b))
(define-op (/u a b)
  (binary '/u (lambda (a b) ((unsigned '/u quotient) a b)) 'div_u #f #f
          a b))
(define-op (rem a b) (binary 'rem remainder 'rem_s #f #f a b))
(define-op (rem-u a b)
  (binary 'rem-u (lambda (a b) ((unsigned 'rem-u remainder) a b)) 'rem_u
          #f #f a b))

;; Returns the lesser or the greater of two whole numbers, by compare (an
;; instruction's name, as lt_s): each operand is worked out once, into a
;; variable of the function's if it is more than a name or a number. The
;; first is read after the second is worked out: if that is more than a
;; read, and may have changed it, the first is kept too (waits?).
(define (int-pick who t compare a b)
  (define (once w keep?)
    (if (and (simple? w) (not keep?))
        (values '() w)
        (let ([name (new-local! who t)])
          (values `((local.set ,(set-of! name) ,w))
                  `(local.get ,name)))))
  (let* ([wa (co a t who)]
         [wb (co b t who)])
    ;; of two constants, the one
    (if (and (known? wa) (known? wb))
        (let ([bits (if (eq? t 'i32) 32 64)])
          (make-node `(,(car wa)
                       ,(fold-bits (cdr (assq compare
                                              '((lt_s . min) (gt_s . max)
                                                (lt_u . min-u)
                                                (gt_u . max-u))))
                                   bits (signed (cadr wa) bits)
                                   (signed (cadr wb) bits)))
                     t))
        (let*-values ([(set-a a)
                       (once wa (and (simple? wa)
                                     (not (waits? wa *op-since*
                                                  (simple? wb)))))]
                      [(set-b b) (once wb #f)])
          (make-node `(%seq ,@set-a ,@set-b
                            (select ,a ,b (,(sym t "." compare) ,a ,b)))
                     t)))))

;; min and max of floats are instructions; of whole numbers, a choice.
;; Of vectors they are instructions, which for whole numbers say whether
;; the numbers have a sign, as the compare does.
(define (pick who fold float-op compare a b)
  (let* ([a (spread a b who)]
         [b (spread b a who)]
         [t (common-type who (list a b))])
    (cond
      [(lanes-type? t)
       (lanes-instr who t
                    (if (float-lanes? t)
                        (list float-op)
                        (list (cdr (assq compare
                                         '((lt_s . min_s) (gt_s . max_s)
                                           (lt_u . min_u) (gt_u . max_u))))))
                    #f (list a b))]
      [(int-type? t)
       (when (memq compare '(lt_s gt_s))
         (sign-fits! who a t)
         (sign-fits! who b t))
       (int-pick who t compare a b)]
      [else (binary who fold #f float-op #f a b)])))

(define-op (min a . more)
  (fold-left (lambda (a b) (pick 'min least 'min 'lt_s a b)) a more))
(define-op (max a . more)
  (fold-left (lambda (a b) (pick 'max most 'max 'gt_s a b)) a more))
;; Returns an operation on two literals that are taken without a sign.
;; A negative one has no value then until its place gives it a width, so
;; it is refused, where it would be compared as the small number it
;; isn't.
(define (unsigned who fold)
  (lambda (a b)
    (when (or (< a 0) (< b 0))
      (schwa-error "~a: a negative number has no value without a sign"
                   who))
    (fold a b)))

;; The same of whole numbers taken without a sign.
(define-op (min-u a . more)
  (fold-left (lambda (a b)
               (pick 'min-u (unsigned 'min-u min) #f 'lt_u a b))
             a more))
(define-op (max-u a . more)
  (fold-left (lambda (a b)
               (pick 'max-u (unsigned 'max-u max) #f 'gt_u a b))
             a more))
(define-op (copysign a b)
  (binary 'copysign (lambda (a b)
                      (if (minus? (inexact b)) (- (abs a)) (abs a)))
          #f 'copysign #f a b))

;; abs of a float or of a vector is an instruction; of a whole number,
;; a choice between it and what it is taken from 0, the number being
;; worked out once.
(define-op (abs x)
  (let ([t (common-type 'abs (list x))])
    (if (int-type? t)
        (let* ([w (co x t 'abs)]
               [name (and (not (simple? w)) (new-local! 'abs t))]
               [v (if name `(local.get ,name) w)]
               [zero `(,(sym t ".const") 0)])
          (make-node `(%seq ,@(if name
                                      `((local.set ,(set-of! name) ,w))
                                      '())
                            (select ,v (,(sym t ".sub") ,zero ,v)
                                    (,(sym t ".ge_s") ,v ,zero)))
                     t))
        (unary 'abs abs #f 'abs x))))
(define-op (sqrt x) (unary 'sqrt lit-sqrt #f 'sqrt x))
(define-op (floor x) (unary 'floor floor #f 'floor x))
(define-op (ceil x) (unary 'ceil ceiling #f 'ceil x))
(define-op (trunc x) (unary 'trunc truncate #f 'trunc x))
(define-op (nearest x) (unary 'nearest round #f 'nearest x))

;;; ---------------------------------------------------------------- strings

;; (str+ part ...) is the parts joined into one string, as the module
;; is built: strings written in the code, constants, and whole numbers
;; that are known by then, which are written in decimal.
(define-op (str+ . parts)
  (make-node
   (apply string-append
          (map (lambda (p)
                 (cond
                   [(str? p) (node-wat p)]
                   [(and (lit? p) (exact? (lit-value p))
                         (integer? (lit-value p)))
                    (number->string (lit-value p))]
                   [else
                    (not-joined)]))
               parts))
   'str))

(define (not-joined)
  (schwa-error "str+: a part isn't known as the module is built, which is a \
                string or a whole number: string-of joins what the code \
                works out"))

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
(define-compare <u (unsigned '<u <) 'lt_u #f)
(define-compare <=u (unsigned '<=u <=) 'le_u #f)
(define-compare >u (unsigned '>u >) 'gt_u #f)
(define-compare >=u (unsigned '>=u >=) 'ge_u #f)

;;; ---------------------------------------------------------------- truth
;;; A truth is an i32: zero is false, and anything else true.

(define-op (not x)
  (let ([t (common-type 'not (list x))])
    (cond
      [(eq? t 'lit) (make-node (truth (eqv? (lit-value x) 0)) 'lit)]
      [(int-type? t) (make-node `(,(sym t ".eqz") ,(co x t 'not)) 'i32)]
      [else (schwa-error "not: not for ~a" t)])))

;; and and or work out only the operands they need, left to right. A
;; literal ahead of the others settles it here, or drops out.
(define-op (and a . more)
  (let loop ([a a] [more more])
    (cond
      [(null? more) (if (lit? a) a (make-node (co a 'i32 'and) 'i32))]
      [(lit? a)
       (if (eqv? (lit-value a) 0)
           (make-node 0 'lit)
           (loop (car more) (cdr more)))]
      [else
       (make-node `(if (result i32) ,(co a 'i32 'and)
                       (then ,(co (loop (car more) (cdr more)) 'i32 'and))
                       (else (i32.const 0)))
                  'i32)])))

(define-op (or a . more)
  (let loop ([a a] [more more])
    (cond
      [(null? more) (if (lit? a) a (make-node (co a 'i32 'or) 'i32))]
      [(lit? a)
       (if (eqv? (lit-value a) 0)
           (loop (car more) (cdr more))
           (make-node 1 'lit))]
      [else
       (make-node `(if (result i32) ,(co a 'i32 'or)
                       (then (i32.const 1))
                       (else ,(co (loop (car more) (cdr more)) 'i32 'or)))
                  'i32)])))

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
;; A shift of a vector's lanes is by one count, an i32, for all of them.
(define (shift who fold name a n)
  (let ([t (node-type a)])
    (cond
      [(lanes-type? t)
       (unless (hashtable-ref *instrs* (sym t "." name) #f)
         (schwa-error "~a: WebAssembly has no instruction for it on ~a" who
                      t))
       (make-node `(,(sym t "." name) ,(co a t who) ,(co n 'i32 who)) t)]
      [(eq? t 'v128) (common-type who (list a))]
      [else
       ;; a count that is written out and is past the bits there are
       ;; would be taken as what is left of it over their number
       (let ([bits (case t [(i32) 32] [(i64) 64] [else #f])])
         (when (and bits (lit? n) (exact? (lit-value n))
                    (integer? (lit-value n)) (>= (lit-value n) bits))
           (schwa-error "~a: ~a has ~a bits, and this is by ~a" who t bits
                        (min (lit-value n) 1000000))))
       (binary who fold name #f #f a n)])))

(define-op (shl a n) (shift 'shl bitwise-arithmetic-shift-left 'shl a n))
(define-op (shr a n) (shift 'shr bitwise-arithmetic-shift-right 'shr_s a n))
(define-op (shr-u a n)
  (shift 'shr-u (unsigned 'shr-u bitwise-arithmetic-shift-right) 'shr_u
         a n))

;;; ---------------------------------------------------------------- converting
;;; (f32 x), (f64 x), (i32 x) and (i64 x) give x that type, whatever type
;;; it has. A float becomes a whole number by dropping its fraction, and
;;; one too big becomes the biggest there is: nothing here traps.

(define (convert to x how)
  (let ([t (node-type x)])
    (cond
      ;; a float written out becomes a whole number as one that is
      ;; worked out does: without its fraction, and the biggest there is
      ;; if it is past that
      [(and (eq? t 'lit) (flonum? (lit-value x)) (assq 'f64 how)
            (memq to '(i32 i64)))
       (let* ([v (lit-value x)]
              [most (expt 2 (if (eq? to 'i32) 31 63))]
              [whole (cond
                       [(nan? v) 0]
                       [(>= v most) (- most 1)]
                       [(< v (- most)) (- most)]
                       [else (exact (truncate v))])])
         (make-node (lit->wat whole to) to))]
      [(eq? t 'lit) (make-node (lit-node->wat x to) to)]
      [(eq? t to) x]
      [(assq t how)
       => (lambda (row) (make-node `(,(cdr row) ,(co x t to)) to))]
      [else (schwa-error "~a: not from ~a" to
                         (if (eq? t 'str) "a string" (type-label t)))])))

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

;;; ---------------------------------------------------------------- lanes
;;; A lanes type's name gives a value those lanes. (f32x4 x) is:
;;;
;;;   - of a number, the number in every lane;
;;;   - of a v128, the same vector, its lanes now said: no instruction;
;;;   - of an i32x4, its whole numbers as floats, and (i32x4 x) of an
;;;     f32x4 its floats as whole numbers, as (f32 n) and (i32 x) are of
;;;     one.
;;;
;;; (f32x4 a b c d) is a vector of the four. (v128 x) is a vector with
;;; its lanes forgotten, which any lanes can then be said of: that is how
;;; the same bits are read as other lanes, (i32x4 (v128 x)).

;; (lane v k) is lane k of a vector, a number: the first is 0, and k is
;; known as the module is built. Two floats or three, and two whole
;; numbers or three, are four to WebAssembly, as the compiler in schwa
;; has them.
(define-op (lane v k)
  (let* ([t (node-type v)]
         [four (case t [(f32x2 f32x3) 'f32x4] [(i32x2 i32x3) 'i32x4]
                 [else t])]
         [n (case t [(f32x2 i32x2) 2] [(f32x3 i32x3) 3]
              [else (and (lanes-type? t) (lanes-count t))])])
    (unless n
      (schwa-error "lane: ~a has no lanes" (type-label t)))
    (unless (and (lit? k) (exact? (lit-value k)) (integer? (lit-value k))
                 (<= 0 (lit-value k)) (< (lit-value k) n))
      (schwa-error "lane: ~a has ~a lanes, and which is a number known \
                    as the module is built"
                   t n))
    (make-node `(,(sym four (if (memq four '(i8x16 i16x8))
                                ".extract_lane_s"
                                ".extract_lane"))
                 ,(lit-value k) ,(co v t 'lane))
               (lane-type four))))

;; A vector of lanes `to` from one for each lane: those that are known
;; as the module is built are written out, and the others put in.
(define (lanes-of to nodes)
  (let* ([lane (lane-type to)]
         [filled (if (exists lit? nodes)
                     (lanes-const to (map (lambda (n)
                                            (if (lit? n) (lit-value n) 0))
                                          nodes))
                     `(,(sym to ".splat") ,(co (car nodes) lane to)))])
    (let loop ([nodes nodes] [i 0] [wat filled])
      (cond
        [(null? nodes) (make-node wat to)]
        [(or (lit? (car nodes)) (and (zero? i) (not (exists lit? nodes))))
         (loop (cdr nodes) (+ i 1) wat)]
        [else
         (loop (cdr nodes) (+ i 1)
               `(,(sym to ".replace_lane") ,i ,wat
                                          ,(co (car nodes) lane to)))]))))

(define (to-lanes to how . nodes)
  (cond
    [(null? nodes) (schwa-error "~a: of what?" to)]
    [(pair? (cdr nodes))
     (unless (= (length nodes) (lanes-count to))
       (schwa-error "~a takes one value, or one for each of its ~a lanes"
                    to (lanes-count to)))
     (lanes-of to nodes)]
    [else
     (let* ([x (car nodes)]
            [t (node-type x)])
       (cond
         [(eq? t 'lit) (make-node (lit->wat (lit-value x) to) to)]
         [(eq? t to) x]
         [(eq? t 'v128) (make-node (node-wat x) to)]
         [(eq? t (lane-type to))
          (make-node `(,(sym to ".splat") ,(co x t to)) to)]
         [(assq t how)
          => (lambda (row) (make-node `(,(cdr row) ,(co x t to)) to))]
         [(lanes-type? t)
          (schwa-error "~a: from ~a, say which instruction; or (v128 x), \
                        to read the same bits as other lanes"
                       to t)]
         [else
          (schwa-error "~a: a lane is an ~a, and is given ~a" to
                       (lane-type to) (type-label t))]))]))

(for-each
 (lambda (to)
   (def! to
         (make-op to
                  (lambda nodes
                    (apply to-lanes to
                           (case to
                             [(f32x4) '((i32x4 . f32x4.convert_i32x4_s))]
                             [(i32x4) '((f32x4 . i32x4.trunc_sat_f32x4_s))]
                             [else '()])
                           nodes))
                  #f *lib*)))
 lanes-types)

;; The same from whole numbers without a sign, and to them.
(define-op (f32x4-u x) (to-lanes 'f32x4 '((i32x4 . f32x4.convert_i32x4_u)) x))
(define-op (i32x4-u x)
  (to-lanes 'i32x4 '((f32x4 . i32x4.trunc_sat_f32x4_u)) x))

(define-op (v128 x)
  (let ([t (node-type x)])
    (unless (or (eq? t 'v128) (lanes-type? t))
      (schwa-error "v128: ~a is not a vector" (type-label t)))
    (make-node (node-wat x) 'v128)))

;;; ---------------------------------------------------------------- places
;;; A place is an address whose type says what is there (schwa.ss):
;;;
;;;   (i32 p)         its address
;;;   (+ p n) (- p n) the place n things on, or back: n times the bytes
;;;                   that one of them is
;;;   (- p q)         how many things from q to p, an i32
;;;   (= p q) (< p q) and the other compares, of two places of one thing
;;;
;;; A place that may be none is compared by = and !=, and nothing else is
;;; done to it.

(define (not-for-place who t)
  (when (eq? who 'str+) (not-joined))
  (if (place-maybe? t)
      (schwa-error "~a: ~a may be none: it is compared by = and !=, and a \
                    test makes ~a of it"
                   who (type-label t)
                   (type-label (place-sure t)))
      (schwa-error "~a: ~a is a place, which a number moves, by + and -, \
                    and which is compared with another of its type: ~a"
                   who (type-label t)
                   ;; a shader's memory has no addresses
                   (cond
                     [(and (place-memory t)
                           (hashtable-ref *shader-memories* (place-memory t)
                                          #f))
                      "(- p q) is how many apart two are"]
                     [(eq? (place-word t) 'i64) "(i64 x) is its address"]
                     [else "(i32 x) is its address"]))))

;; Whether a node is a whole number that a place is moved by.
(define (moves? n) (or (lit? n) (eq? (node-type n) 'i32)))

(define (whole n) (make-node n 'lit))

(define (power-of-two? n) (and (> n 0) (= (bitwise-bit-count n) 1)))

;; A count that a place is moved by, refused where it is a number with
;; a fraction: (+ p (/ 7 2)) is no place.
(define (whole-count who n)
  (when (and (lit? n) (not (integer? (lit-value n))))
    (schwa-error "~a: a place moves by a whole number of things, and this \
                  number has a fraction: (i32 ...) drops it" who))
  n)

;; So many things as the bytes that they are, each of `size`.
(define (things-bytes n size)
  (cond
    [(= size 1) n]
    [(and (power-of-two? size) (not (lit? n)))
     (shift 'shl bitwise-arithmetic-shift-left 'shl n
            (whole (- (integer-length size) 1)))]
    [else (binary '* * 'mul 'mul #f n (whole size))]))

;; So many things as a place of type t is moved by: an i64 in a
;; memory of 64-bit addresses, where an i32 that is worked out is made
;; one.
(define (wide-by n t)
  (if (and (eq? (place-word t) 'i64) (eq? (node-type n) 'i32))
      (make-node `(i64.extend_i32_s ,(node-wat n)) 'i64)
      n))

;; How big the thing is that a place is of, for what steps by it. A
;; place of a family is of one of its kinds: where one of those is
;; bigger than the family's own layout, the next is not that far on.
(define (step-of who t)
  (let ([step (place-step t)]
        [of (place-of t)])
    (when (zero? step)
      (schwa-error "~a: ~a is of a record of no bytes, which has no next"
                   who (type-label t)))
    (when (and (layout-def? of) (sum-of of)
               (exists (lambda (k)
                         (> (layout-def-size (car k)) (layout-def-size of)))
                       (cdr (sum-of of))))
      (schwa-error "~a: ~a is one of several layouts, which are not all \
                    of its size: there is no next"
                   who (type-label t)))
    step))

;; An operator of which an operand is a place. What is made of places
;; that are known as the module is built is known too.
(define (place-op who nodes)
  (define (place-node? n) (place? (node-type n)))
  (define (maybe-node? n)
    (and (place-node? n) (place-maybe? (node-type n))))
  (let ([t (node-type (find place-node? nodes))]
        [a (car nodes)])
    (when (and (memq who '(+ - i32 i64)) (sealed-tag (place-of t)))
      (schwa-error "S4000: checked record places have no address arithmetic"))
    (case who
      [(i32 i64)
       ;; an address is of the memory's width
       (unless (eq? who (place-word t)) (not-for-place who t))
       ;; a shader's memory has no addresses to say
       (when (and (place-memory t)
                  (hashtable-ref *shader-memories* (place-memory t) #f))
         (schwa-error "i32: ~a is a place in a shader's memory, which has \
                       no addresses: (- p ~a) is how many it is from the \
                       first"
                      (type-label t) (memdef-name (place-memory t))))
       (as-address a)]
      [(+ -)
       (when (and (eq? who '-) (null? (cdr nodes))) (not-for-place who t))
       (fold-left
        (lambda (a b)
          (let ([at (node-type a)]
                [bt (node-type b)])
            (when (maybe-node? a) (not-for-place who at))
            (when (maybe-node? b) (not-for-place who bt))
            (cond
              [(and (place? at) (or (moves? b) (eq? bt (place-word at))))
               (let* ([by (things-bytes (wide-by (whole-count who b) at)
                                        (step-of who at))]
                      [from (as-address a)]
                      [to (if (eq? who '+) (add2 from by) (sub2 from by))])
                 (let ([place (as-place to at)])
                   (when (and (lit? from) (lit? to))
                     (within-held! who a (lit-value from) (lit-value to) at)
                     (with-held-origin place (held-origin a)))
                   (when (eq? who '+) (by-offset! place to from a #t))
                   place))]
              [(and (eq? who '+) (place? bt)
                    (or (moves? a) (eq? at (place-word bt))))
               (let* ([from (as-address b)]
                      [to (add2 (things-bytes (wide-by (whole-count who a)
                                                        bt)
                                              (step-of who bt))
                                from)])
                 (let ([place (as-place to bt)])
                   (when (and (lit? from) (lit? to))
                     (within-held! who b (lit-value from) (lit-value to) bt)
                     (with-held-origin place (held-origin b)))
                   (by-offset! place to from b #f)
                   place))]
              [(and (eq? who '-) (place? at) (eq? at bt))
               (let ([size (step-of who at)]
                     [apart (binary '- - 'sub 'sub #f (as-address a)
                                    (as-address b))])
                 (cond
                   [(= size 1) apart]
                   [(power-of-two? size)
                    (shift 'shr bitwise-arithmetic-shift-right 'shr_s apart
                           (whole (- (integer-length size) 1)))]
                   [else
                    (binary '/ lit/ 'div_s 'div #f apart (whole size))]))]
              [else (not-for-place who t)])))
        a (cdr nodes))]
      [(= != < <= > >= <u <=u >u >=u)
       (let* ([b (cadr nodes)]
              [at (node-type a)]
              [bt (node-type b)]
              [equal? (memq who '(= !=))])
         ;; two places of one thing; and, by = and !=, a place and none
         (unless (or (and (place? at) (place? bt)
                          (or (place-up? at bt) (place-up? bt at)))
                     (and equal? (or (none? a) (none? b))))
           (when (and equal? (or (moves? a) (moves? b)))
             (schwa-error "~a: a place is compared with a place of its \
                           type, or with none: a number is neither"
                          who))
           (not-for-place who t))
         (unless equal?
           (when (maybe-node? a) (not-for-place who at))
           (when (maybe-node? b) (not-for-place who bt)))
         ;; an address has no sign
         ((op-proc (lookup (case who
                             [(<) '<u]
                             [(<=) '<=u]
                             [(>) '>u]
                             [(>=) '>=u]
                             [else who])))
          (if (place? at) (as-address a) (unnone a))
          (if (place? bt) (as-address b) (unnone b))))]
      [else (not-for-place who t)])))
