;;; meta/trim.ss — takes out of a function's code what it can do
;;; without.
;;;
;;;   (trim f)   returns the variables that function f, which is
;;;              expanded, still needs, and its code as WAT forms
;;;
;;; It does what the compiler in schwa does, in the same order, so that
;;; the two write the same bytes: schwa/trim.schwa says what is done and
;;; why. The code is trimmed before it is printed, so the WAT that a
;;; build leaves is what is assembled.
;;;
;;; A WAT form is made a record first, which can be changed: the forms
;;; themselves can't be, since the expander may put one form in the code
;;; twice.

;; An instruction: its name, or #f for one whose place is all that is
;; left of it, which writes only what is in it; what follows the name
;; that is no operand; its operands; the code inside it, of an if its
;; first branch; and an if's second branch, or #f.
(define-record-type instr
  (fields (mutable op) (mutable head) (mutable args) (mutable body)
          (mutable other)))

;; Whether what stands in a form is no operand of it: a name or a
;; number, a type, or what a try_table catches.
(define (in-head? x)
  (or (not (pair? x))
      (memq (car x) '(result param ref catch catch_ref catch_all
                             catch_all_ref))))

(define (form->instr x)
  (define (split rest head)
    (if (and (pair? rest) (in-head? (car rest)))
        (split (cdr rest) (cons (car rest) head))
        (values (reverse head) rest)))
  (define (all forms) (map form->instr forms))
  (cond
    [(not (pair? x)) (make-instr x '() '() '() #f)]
    [(memq (car x) '(block loop try_table))
     (let*-values ([(label rest) (if (and (pair? (cdr x)) (wat-id? (cadr x)))
                                     (values (list (cadr x)) (cddr x))
                                     (values '() (cdr x)))]
                   ;; an instruction that is a word alone is no head
                   [(head rest) (if (and (pair? rest) (pair? (car rest)))
                                    (split rest '())
                                    (values '() rest))])
       (make-instr (if (and (eq? (car x) 'block) (null? label)) #f (car x))
                   (append label head) '() (all rest) #f))]
    [(eq? (car x) 'if)
     (let*-values ([(head rest) (split (cdr x) '())])
       (let loop ([rest rest] [args '()])
         (if (eq? (caar rest) 'then)
             (make-instr 'if head (all (reverse args)) (all (cdar rest))
                         (and (pair? (cdr rest)) (all (cdadr rest))))
             (loop (cdr rest) (cons (car rest) args)))))]
    [else
     (let-values ([(head rest) (split (cdr x) '())])
       (make-instr (car x) head (all rest) '() #f))]))

;; Returns the forms that an instruction is written as: none, one, or of
;; one that is taken out, what is left in its place.
(define (instr->forms i)
  (define (all is) (apply append (map instr->forms is)))
  (let ([op (instr-op i)] [args (all (instr-args i))]
        [body (all (instr-body i))])
    (cond
      [(not op) (append args body)]
      [(eq? op 'if)
       `((if ,@(instr-head i) ,@args (then ,@body)
             ,@(if (instr-other i) `((else ,@(all (instr-other i)))) '())))]
      [else `((,op ,@(instr-head i) ,@args ,@body))])))

;;; ---------------------------------------------------------------- the tree

;; Takes an instruction out: all that is left in its place is `args`.
(define (bare! i args)
  (instr-op-set! i #f)
  (instr-args-set! i args)
  (instr-body-set! i '())
  (instr-other-set! i #f))

;; The instruction that leaves a row's value, or #f.
(define (leaver row)
  (and (pair? row)
       (let ([i (car (last-pair row))])
         (cond [(instr-op i) i]
               [(pair? (instr-body i)) (leaver (instr-body i))]
               [else (leaver (instr-args i))]))))

(define (nothing? row)
  (for-all (lambda (i)
             (and (not (instr-op i)) (nothing? (instr-args i))
                  (nothing? (instr-body i))))
           row))

(define (instr-is? i op) (and i (eq? (instr-op i) op)))

;; Whether an instruction is a number whose bits are all 0, or no
;; reference. A number that is too small for an f32 is 0 as one.
(define (all-zero? i)
  (let ([w (cons (instr-op i) (instr-head i))])
    (case (instr-op i)
      [(i32.const i64.const) (eqv? (cadr w) 0)]
      [(f32.const f64.const) (eqv? (real-of w) 0.0)]
      [(v128.const) (equal? (vector-bytes w) (make-bytevector 16 0))]
      [(ref.null) #t]
      [else #f])))

;; Of an instruction with two operands, one of them 0, the other as its
;; only operand; #f if neither is.
(define (beside-zero i)
  (let ([args (instr-args i)])
    (and (= (length args) 2)
         (cond [(all-zero? (cadr args)) (list (car args))]
               [(all-zero? (car args)) (cdr args)]
               [else #f]))))

;; Whether an instruction is an if that leaves an i32.
(define (i32-if? i)
  (let ([head (instr-head i)])
    (and (instr-is? i 'if) (pair? head) (null? (cdr head))
         (= (length (car head)) 2) (eq? (wasm-type (cadar head)) 'i32))))

;;; ---------------------------------------------------------------- compares

;; Each compare that has an opposite, which is true where it is not. A
;; float's < has none.
(define opposites
  (let ([pairs '((i32.eq . i32.ne) (i32.lt_s . i32.ge_s)
                 (i32.lt_u . i32.ge_u) (i32.gt_s . i32.le_s)
                 (i32.gt_u . i32.le_u) (i64.eq . i64.ne)
                 (i64.lt_s . i64.ge_s) (i64.lt_u . i64.ge_u)
                 (i64.gt_s . i64.le_s) (i64.gt_u . i64.le_u)
                 (f32.eq . f32.ne) (f64.eq . f64.ne))])
    (append pairs (map (lambda (p) (cons (cdr p) (car p))) pairs))))

(define (compare? op)
  (or (assq op opposites)
      (memq op '(i32.eqz i64.eqz f32.lt f32.gt f32.le f32.ge
                         f64.lt f64.gt f64.le f64.ge))))

(define (trim-compare! i)
  (case (instr-op i)
    [(i32.eqz)
     (let* ([args (instr-args i)]
            [opposite (and (pair? args)
                           (assq (instr-op (car args)) opposites))])
       (when opposite
         (instr-op-set! i (cdr opposite))
         (instr-args-set! i (instr-args (car args)))
         (trim-compare! i)))]
    [(i32.eq i64.eq)
     (let ([x (beside-zero i)])
       (when x
         (instr-op-set! i (if (instr-is? i 'i32.eq) 'i32.eqz 'i64.eqz))
         (instr-args-set! i x)
         (trim-compare! i)))]
    [(if) (trim-range! i)]
    [else (void)]))

;; Trims a row whose value is only asked whether it is 0.
(define (trim-truth! row)
  (let ([i (leaver row)])
    (case (and i (instr-op i))
      [(i32.eqz)
       (let ([of (leaver (instr-args i))])
         (when (instr-is? of 'i32.eqz)
           (bare! i (instr-args i))
           (bare! of (instr-args of))
           (trim-truth! row)))]
      [(i32.ne)
       (let ([x (beside-zero i)])
         (when x
           (bare! i x)
           (trim-truth! row)))]
      [(if)
       (when (i32-if? i)
         (trim-truth! (instr-body i))
         (trim-truth! (or (instr-other i) '()))
         ;; i32.or of two numbers is 0 where both are, and there alone
         (let-values ([(how second) (choice i)])
           (when (and (eq? how 'or) (or (only-reads? second) (quick? second))
                      (joins? (leaver (instr-args i)) #t))
             (joined! i 'i32.or second))))]
      [else (void)])))

;;; ---------------------------------------------------------------- and, or

;; Whether an instruction can be one of two joined: a compare, or, if
;; `any`, whatever leaves a number; but not = or != of floats.
(define (joins? i any)
  (and i (or any (compare? (instr-op i)))
       (not (memq (instr-op i) '(f32.eq f32.ne f64.eq f64.ne)))))

;; Whether an instruction only reads a variable or is a number.
(define (only-reads? i) (quiet? (list (instr-op i))))

;; Whether an instruction is such a compare, and takes about as long to
;; work out as to jump over.
(define (quick? i)
  (define (sum? i)
    (and (memq (instr-op i)
               '(i32.add i32.sub i32.and i64.add i64.sub i64.and
                         f32.add f32.sub f32.abs f64.add f64.sub f64.abs))
         (for-all only-reads? (instr-args i))))
  (and (joins? i #f)
       (let ([others (filter (lambda (x) (not (only-reads? x)))
                             (instr-args i))])
         (or (null? others)
             (and (null? (cdr others)) (sum? (car others)))))))

;; What an if of two truths is, `and`, `or`, `both` for (if a 1 0), or
;; #f; and the second of the two.
(define (choice i)
  (define (one? row) (and (pair? row) (null? (cdr row))))
  (if (and (i32-if? i) (one? (instr-args i)) (one? (instr-body i))
           (instr-other i) (one? (instr-other i)))
      (let* ([yes (car (instr-body i))]
             [no (car (instr-other i))]
             [either? (and (instr-is? yes 'i32.const)
                           (eqv? (car (instr-head yes)) 1))])
        (cond [(all-zero? no) (if either? (values 'both no) (values 'and yes))]
              [either? (values 'or no)]
              [else (values #f #f)]))
      (values #f #f)))

;; Makes an if an instruction with no jump, of its test and `second`.
(define (joined! i op second)
  (instr-op-set! i op)
  (instr-head-set! i '())
  (instr-args-set! i (append (instr-args i) (list second)))
  (instr-body-set! i '())
  (instr-other-set! i #f))

;; Of each compare of i32s that a range can be of: whether it says the
;; most or the least that its first operand is, whether that has a sign,
;; and what is to be added to the second for it.
(define limits
  '((i32.lt_s most #t -1) (i32.lt_u most #f -1)
    (i32.gt_s least #t 1) (i32.gt_u least #f 1)
    (i32.le_s most #t 0) (i32.le_u most #f 0)
    (i32.ge_s least #t 0) (i32.ge_u least #f 0)))

;; What a compare of a variable with a number written out, or for `or`
;; its opposite, says of the variable: a list of its name, whether the
;; number is the most or the least that it is, whether that has a sign,
;; and the number. Or #f.
(define (limit i how)
  (let* ([op (and i (instr-op i))]
         [opposite (and (eq? how 'or) (assq op opposites))]
         [found (assq (if opposite (cdr opposite) op) limits)]
         [args (if i (instr-args i) '())])
    (and found (= (length args) 2)
         (instr-is? (car args) 'local.get) (instr-is? (cadr args) 'i32.const)
         (let ([n (car (instr-head (cadr args)))])
           (list (car (instr-head (car args))) (cadr found) (caddr found)
                 (+ (if (caddr found) (signed n 32) (mod n (expt 2 32)))
                    (cadddr found)))))))

;; Makes one compare of a variable's two that are the ends of a range,
;; whether another test comes after them or not.
(define (trim-range! i)
  (let*-values ([(how second) (choice i)]
                [(again more) (if second (choice second) (values #f #f))]
                [(longer) (and how (eq? again how) second)]
                [(second) (if longer (car (instr-args longer)) second)]
                [(first) (leaver (instr-args i))]
                [(a) (limit first how)]
                [(b) (limit second how)])
    (when (and a b (eq? (car a) (car b)) (not (eq? (cadr a) (cadr b)))
               (eq? (caddr a) (caddr b)))
      (let ([low (cadddr (if (eq? (cadr a) 'least) a b))]
            [high (cadddr (if (eq? (cadr a) 'least) b a))]
            [x (car (instr-args first))])
        (define (const n)
          (make-instr 'i32.const (list (signed n 32)) '() '() #f))
        (when (<= low high)
          (if (= low 0)
              (bare! first (list x))
              (begin (instr-op-set! first 'i32.sub)
                     (instr-args-set! first (list x (const low)))))
          (when longer
            (instr-body-set! i (instr-body longer))
            (instr-other-set! i (instr-other longer))
            (instr-args-set! longer (instr-args i))
            (instr-args-set! i (list longer)))
          (joined! (or longer i) (if (eq? how 'and) 'i32.le_u 'i32.gt_u)
                   (const (- high low))))))))

;; Makes an if of two truths an instruction with no jump, where it can
;; be one.
(define (trim-choice! i)
  (let-values ([(how second) (choice i)])
    (let ([first (leaver (instr-args i))])
      (cond
        [(eq? how 'both)
         (if (and first (compare? (instr-op first)))
             (bare! i (instr-args i))
             (joined! i 'i32.ne second))]
        [(and how (quick? second) (joins? first #f))
         (joined! i (if (eq? how 'and) 'i32.and 'i32.or) second)]
        [else (void)]))))

;;; ---------------------------------------------------------------- variables

(define (trim f)
  (define params (map (lambda (p) ($ (car p))) (fn-params f)))
  (define is-read (make-eq-hashtable))  ; the variables read so far
  (define is-set (make-eq-hashtable))   ; and those set
  (define loops 0)                      ; how many loops are around
  (define just-set #f)                  ; the local.set written last, if
                                        ; nothing came after it
  (define sets '())                     ; each local.set and local.tee
  (define (name i) (car (instr-head i)))
  (define (sets-zero? i)
    (let ([args (instr-args i)])
      (and (= loops 0) (pair? args) (null? (cdr args)) (all-zero? (car args))
           (not (memq (name i) params))
           (not (hashtable-ref is-set (name i) #f)))))
  (define (trim-inside! row)
    (set! just-set #f)
    (trim-row! row)
    (set! just-set #f))
  (define (trim-row! row) (for-each trim-instr! row))
  (define (trim-instr! i)
    (cond
      [(and (instr-is? i 'local.set) (sets-zero? i)) (bare! i '())]
      [else
       (trim-compare! i)
       (trim-row! (instr-args i))
       (case (instr-op i)
         [(#f) (trim-row! (instr-body i))]
         [(nop) (bare! i '())]
         [(local.get)
          (cond
            ;; the value goes where it is read, which is written next
            [(and just-set (eq? (name just-set) (name i)))
             (instr-op-set! i 'local.tee)
             (instr-args-set! i (instr-args just-set))
             (bare! just-set '())
             (set! sets (cons i sets))]
            [else (hashtable-set! is-read (name i) #t)])
          (set! just-set #f)]
         [(local.set local.tee)
          (hashtable-set! is-set (name i) #t)
          (set! sets (cons i sets))
          (set! just-set (and (instr-is? i 'local.set) i))]
         [(block try_table) (trim-inside! (instr-body i))]
         [(loop)
          (set! loops (+ loops 1))
          (trim-inside! (instr-body i))
          (set! loops (- loops 1))]
         [(if)
          (trim-inside! (instr-body i))
          (when (instr-other i)
            (trim-inside! (instr-other i))
            (if (nothing? (instr-other i))
                (instr-other-set! i #f)
                (trim-choice! i)))
          (when (instr-is? i 'if) (trim-truth! (instr-args i)))]
         [(br_if select i32.eqz)
          (trim-truth! (instr-args i))
          ;; an if in it may be a compare by now
          (trim-compare! i)
          (set! just-set #f)]
         [else (set! just-set #f)])]))
  (let ([code (map form->instr (fn-wat f))])
    (trim-inside! code)
    ;; what is set and never read is not kept
    (for-each
     (lambda (i)
       (unless (hashtable-ref is-read (name i) #f)
         (case (instr-op i)
           [(local.tee) (bare! i (instr-args i))]
           [(local.set) (instr-op-set! i 'drop) (instr-head-set! i '())]
           [else (void)])))
     sets)
    (values (filter (lambda (l) (hashtable-ref is-read (car l) #f))
                    (fn-locals f))
            (apply append (map instr->forms code)))))
