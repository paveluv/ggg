;;; meta/checked.ss — the closed, checked CPU subset. Every load needs
;;; a bounded index, either from a lookup or from a walk.

(define (checked-scalar? x)
  (and (id? x)
       (or (memq (id-name x) '(i32 i64 f32 f64))
           (let ([d (lookup x)])
             (or (nominal-def d)
                 (and (talias? d)
                      (memq (talias-type d) '(i32 i64 f32 f64))))))))

;; Only an already sealed layout has a trusted typed place here.
(define (checked-type? x)
  (or (checked-scalar? x)
      (and (list? x) (= (length x) 2) (id? (car x))
           (memq (id-name (car x)) '(@ @?))
           (sealed-tag (layout-named (cadr x))))))

(define (checked-definition! form)
  (define (public? t) (not (or (place? t) (nominal? t))))
  (define (outside)
    (schwa-error "S4000: definition outside the checked subset"))
  (unless (and (pair? form) (list? form)) (outside))
  (case (car form)
    [(buffer)
     (unless (and (= (length form) 4)
                  (integer? (cadddr form)) (exact? (cadddr form)))
       (schwa-error "S4000: checked needs a literal buffer count"))]
    [(layout)
     (unless (and (pair? (cdr form)) (symbol? (cadr form))
                  (for-all
                   (lambda (field)
                     (or (not (and (list? field) (= (length field) 3)))
                         (and (integer? (caddr field))
                              (exact? (caddr field)))))
                   (cddr form)))
       (schwa-error "S4000: checked needs a fixed layout"))]
    [(sum-layout)
     (unless (and (>= (length form) 3) (pair? (caddr form))
                  (eq? (caaddr form) 'sealed))
       (outside))]
    [(data)
     (unless (and (>= (length form) 3) (layout-named (caddr form)))
       (outside))]
    [(alias)
     (unless (and (= (length form) 3) (checked-scalar? (caddr form)))
       (outside))]
    [(const)
     (unless (and (= (length form) 3) (pair? (caddr form))
                  (let ([v (caddr form)])
                    (or (memq (car v) '(offset-of function))
                        (and (eq? (car v) 'wrap) (not (lookup 'wrap))
                             (= (length v) 3)
                             (integer? (caddr v)) (exact? (caddr v))))))
       (outside))]
    [(func signature)
     (unless (and (pair? (cdr form)) (pair? (cadr form))) (outside))
     (want-head form)
     (let ([tail (cddr form)])
       (unless (and (null? (anys-of tail))
                    (for-all (lambda (p)
                               (and (list? p) (= (length p) 2)
                                    (checked-type? (cadr p))))
                             (cdadr form))
                    (or (null? tail) (not (eq? (car tail) '->))
                        (and (pair? (cdr tail))
                             (checked-type? (cadr tail)))))
         (schwa-error "S4000: expected a checked value type")))]
    [(expose)
     (unless (and (= (length form) 3) (string? (cadr form))
                  (symbol? (caddr form))
                  (let ([f (lookup (caddr form))])
                    (and (fn? f) (eq? (fn-lib f) *lib*)
                         (public? (fn-result f))
                         (for-all (lambda (p) (public? (cdr p)))
                                  (fn-params f)))))
       (outside))]
    [(macro handle) (void)]
    [else (outside)]))

;; Positions count elements from the declaration, never bytes.
;; A pending step evaluates its operands before testing the new bound.
(define-record-type proof (fields root count bound offset index hit steps key))

;; Only checked-body issues these. Decide a guard when its code is
;; expanded, in execution order, with the ordinary branch facts.
(define-record-type checked-note (fields mode source code id key assert?))

(record-writer (record-type-descriptor checked-note)
  (lambda (x port write) (write (form->datum (checked-note-source x)) port)))

(define (guard-cost note other)
  (let ([x (checked-note-source note)])
    (when other
      (let origin ([p (caddr other)])
        (if (watch? p) (origin (watch-left p))
            (schwa-error "S4002: ~a requires a bounds check. Found ~a for \
                          an independent view. Need ~a <u len(~a)"
                         (short-form x) (short-form p)
                         (short-form (checked-note-id note))
                         (short-form (cadr x))))))
    (schwa-error "S4002: no-checks: ~a ~a"
                 (short-form x)
                 (case (checked-note-mode note)
                   [(call) "is an opaque call"]
                   [(slice-at?) "requires a presence test"]
                   [else "requires a bounds check"]))))

(define (ex-checked-note note vars hint)
  (let* ([x (checked-note-source note)] [code (checked-note-code note)]
         [mode (checked-note-mode note)] [id (checked-note-id note)]
         [key (checked-note-key note)] [b (and (id? id) (assq id vars))]
         [known (and b (index-fact b key *facts*))]
         [other (and b (assq b *facts*))]
         [guard? (not (memq mode '(<u >=u)))])
    (cond
      [(eq? mode 'loop)
       (for-each (lambda (name) (forget-index! (assq name vars))) id)
       (ex code vars hint)]
      [(eq? mode 'snapshot)
       (when known
         (set! *facts* (cons (list (assq code vars) (gensym)
                                    (caddr known) key)
                              *facts*)))
       (make-node '(%seq) 'void)]
      [(and guard? known)
       (if (eq? mode 'slice-at?) (make-node 1 'lit) (make-node '(%seq) 'void))]
      [else
       (when (and guard? (checked-note-assert? note) (not *observed*))
         (guard-cost note other))
       (let ([n (ex code vars hint)])
         (if b
             (let* ([version (if other (cadr other) (gensym))]
                    [yes (cons (list b version x key)
                               (if known (remq known *facts*) *facts*))])
               (case mode
                 [(slice-at) (set! *facts* yes) n]
                 [(>=u) (test-result n *facts* yes)]
                 [else (test-result n yes *facts*)]))
             n))])))

(define (checked-body forms params)
  (define home (base-lib))
  (define asserted? #f)
  (define (note mode x code id key)
    (make-checked-note mode x code id key asserted?))
  (define (cost mode x code)
    (if asserted? (note mode x code #f #f) code))
  ;; A marker belongs to one each. Only a write reaching past the
  ;; marker can change a scalar already in scope on loop entry.
  (define loop-id (gensym))
  (define (mark-writes! vars name)
    (let loop ([v (car vars)] [rest (cdr vars)])
      (unless (eq? (car v) name)
        (when (and (eq? (car v) loop-id) (not (memq name (cdr v))))
          (set-cdr! v (cons name (cdr v))))
        (loop (car rest) (cdr rest)))))
  (define (private name)
    (set! *serial* (+ *serial* 1))
    (make-ident name (make-expn 'checked home #f *serial*
                                (make-eq-hashtable) '() '())))
  (define (outside)
    (schwa-error "S4000: operation outside the checked subset"))
  (define (scalar x vars)
    (let ([v (value x vars)])
      (when (proof? v)
        (schwa-error "S4000: checked code needs a scalar value"))
      v))
  (define (body xs vars)
    (map (lambda (x) (scalar x vars)) xs))
  (define (view x vars)
    (let ([v (value x vars)])
      (unless (and (proof? v) (not (proof-index v)))
        (schwa-error "S4000: checked code expects an i32 buffer or view"))
      v))

  (define (capture v code)
    (fold-left (lambda (code step) (list (append step code)))
               code (proof-steps v)))
  (define (step v bs tests)
    (if (and (null? bs) (null? tests)) (proof-steps v)
        (cons (cons* 'let bs tests) (proof-steps v))))
  (define (arithmetic? x)
    (if (pair? x)
        (and (id? (car x))
             (let ([op (id-name (car x))])
               (or (memq op alike-ops)
                   (memq op '(not and or abs sqrt floor ceil trunc nearest
                              i32))))
             (for-all arithmetic? (cdr x)))
        (or (boolean? x) (char? x) (and (integer? x) (exact? x)))))
  (define (fold-number code)
    (let* ([n (ask-form code '() 'i32)]
           [v (if (eq? (node-type n) 'i32) (untyped n #f) n)])
      (and (lit? v) (integer? (lit-value v)) (exact? (lit-value v))
           (lit-value v))))
  (define (snap x vars)
    (let* ([code (scalar x vars)]
           [n (cond [(boolean? code) (if code 1 0)]
                    [(char? code) (char->integer code)]
                    [(and (integer? code) (exact? code)) code]
                    [(and (pair? code) (arithmetic? code)) (fold-number code)]
                    [else #f])])
      (if (and n (<= -2147483648 n 4294967295))
          (values n '())
          (let ([key (private 'index)])
            (values key (list (list key 'i32 code)))))))
  (define (impossible)
    (schwa-error "S4001: range or index is outside the source view"))
  (define (plus a b)
    (cond [(not a) b]
          [(and (integer? a) (integer? b)) (+ a b)]
          [else `(+ ,a ,b)]))
  (define (subview x vars sub?)
    (define (guard a b)
      (list `(if (>u ,a ,b) (then (unreachable)))))
    (unless (= (length x) (if sub? 4 3)) (outside))
    (let*-values ([(v) (view (cadr x) vars)]
                  [(a as) (if sub? (snap (caddr x) vars) (values 0 '()))]
                  [(size) (proof-count v)]
                  [(max) (proof-bound v)])
      (when (and (integer? a) (not (<= 0 a max))) (impossible))
      (let-values ([(n ns) (snap (if sub? (cadddr x) (caddr x)) vars)])
        (let* ([bound (if (integer? a) (- max a) max)]
               [shift? (not (eqv? a 0))]
               [check? (and shift? (not (and (integer? a) (integer? size))))]
               [limit (cond [check? `(- ,size ,a)] [shift? bound] [else size])]
               [offset (proof-offset v)]
               [tests (append (if check? (guard a size) '())
                              (if (and (integer? n)
                                       (or (= n 0) (integer? limit)))
                                  '() (guard n limit)))])
          (when (and (integer? n) (not (<= 0 n bound))) (impossible))
          (make-proof
           (proof-root v) n (if (integer? n) n bound)
           (if shift? (plus offset a) offset) #f #f
           (step v (append as ns)
                 (if (pair? tests)
                     (cons (cost 'guard x (car tests)) (cdr tests))
                     tests))
           (gensym))))))
  (define (lookup-at x vars maybe?)
    (unless (= (length x) 3) (outside))
    (let*-values ([(v) (view (cadr x) vars)]
                  [(i bs) (snap (caddr x) vars)]
                  [(id) (and (pair? bs) (id? (caddar bs)) (caddar bs))]
                  [(key) (proof-key v)]
                  [(limit) (proof-count v)]
                  [(bound) (proof-bound v)]
                  [(miss?) (or (= bound 0)
                               (and (integer? i) (not (and (<= 0 i)
                                                          (< i bound)))))]
                  [(test?) (not (or miss? (and (integer? i)
                                              (integer? limit))))])
      (when (and miss? (not maybe?)) (impossible))
      (make-proof (proof-root v) limit bound (proof-offset v) i
                  (and maybe? (cond [miss? 0]
                                    [test? (list x id `(<u ,i ,limit))]
                                    [else 1]))
                  (step v bs
                        (cond
                          [(and test? (not maybe?))
                           (let ([code `(if (>=u ,i ,limit)
                                          (then (unreachable)))])
                             (list (note 'slice-at x code id key)))]
                          [(and test? id)
                           (list (note 'snapshot x i id key))]
                          [else '()]))
                  key)))
  (define (element v i)
    (make-proof (proof-root v) (proof-count v) (proof-bound v)
                (proof-offset v) i #f '() (proof-key v)))
  (define (match-element x vars)
    (unless (and (memv (length x) '(3 4)) (list? (cadr x))
                 (= (length (cadr x)) 2) (id? (caadr x)))
      (outside))
    (let ([v (value (cadadr x) vars)])
      (cond
        [(not (proof? v))
         (when (lookup (car x)) (outside))
         (let ([inner (cons (cons (caadr x) 'scalar) vars)])
           (cons* (car x) (list (caadr x) v) (branch (caddr x) inner)
                  (map (lambda (b) (branch b vars)) (cdddr x))))]
        [(proof-hit v) (match-hit x vars v)]
        [else (outside)])))
  (define (match-hit x vars v)
      ;; A saved optional has its own snapshot. Its source index
      ;; could have changed or been shadowed before this match.
      (let* ([test (proof-hit v)]
             [hit (if (pair? test)
                      (note 'slice-at? (car test) (caddr test)
                            (if (pair? (proof-steps v)) (cadr test)
                                (proof-index v))
                            (proof-key v))
                      test)]
             [p (element v (if (eqv? hit 0) 'none (proof-index v)))]
             [inner (cons (cons (caadr x) p) vars)]
             [yes (branch (caddr x) inner)]
             [no (map (lambda (b) (branch b vars)) (cdddr x))])
        (car (capture v (list `(if ,hit ,yes ,@no))))))
  ;; Retain the original clause head for the ordinary exhaustiveness
  ;; check. Each arm sees only its own new lexical binding.
  (define (match-kind x vars)
    (define (clause c)
      (unless (and (pair? c) (list? c)) (outside))
      (let* ([head (car c)]
             [scope (cond
                      [(named? head 'else) vars]
                      [(and (pair? head) (list? head) (for-all id? head))
                       (if (named? (car head) '_) vars
                           (cons (cons (car head) 'scalar) vars))]
                      [else (outside)])])
        (cons head (body (cdr c) scope))))
    (unless (and (pair? (cdr x)) (not (lookup (car x)))) (outside))
    (cons* (car x) (scalar (cadr x) vars) (map clause (cddr x))))
  (define (each x vars)
    (unless (and (pair? (cdr x)) (list? (cadr x)) (= (length (cadr x)) 2)
                 (id? (caadr x)))
      (outside))
    (let* ([v (view (cadadr x) vars)]
           [count (proof-count v)] [i (private 'index)]
           [more (private 'more)]
           [a (proof-offset v)]
           [limit (plus a count)]
           [end (if (and a (not (integer? limit))) (private 'end) limit)]
           [init (if a `(,i i32 ,a) `(,i ,(private 'i32)))]
           [p (make-proof (proof-root v) count (proof-bound v) #f i #f '()
                          (proof-key v))]
           [writes (cons loop-id '())]
           [inner (cons* (cons (caadr x) p) writes vars)]
           [bs (if (eq? end limit) (list init)
                   (list init `(,end i32 (+ ,i ,count))))]
           [turn `(loop ,more
                    ,@(body (cddr x) inner)
                    (br_if ,more (<u (local.tee ,i (+ ,i 1)) ,end)))]
           [loop (if (null? (cdr writes)) turn
                     (note 'loop x turn (cdr writes) #f))])
      (car (capture v (list `(let ,bs (if ,count (then ,loop))))))))
  (define (read-one x vars)
    (unless (= (length x) 2) (outside))
    (let ([p (value (cadr x) vars)])
      (unless (and (proof? p) (proof-index p) (not (proof-hit p)))
        (schwa-error "S4000: checked read needs a proven element"))
      (if (eq? (proof-index p) 'none)
          '(i32 0)
          (let ([root (private (konst-name (proof-root p)))]
                [i (plus (proof-offset p) (proof-index p))])
            (car (capture p (list `(i32.load (+ ,root ,i)))))))))
  ;; Keep scalar bindings flat. Views and elements live only here, in a
  ;; lexical environment keyed by the same identifiers as the expander.
  (define (bindings x vars)
    (define (wrap bs forms) (if (null? bs) forms
                                (list `(let ,(reverse bs) ,@forms))))
    (unless (and (pair? (cdr x)) (list? (cadr x))) (outside))
    (let next ([rest (cadr x)] [vars vars] [bs '()] [depth 0])
      (when (> depth 200) (limit-hit "view depth" 200))
      (cond
        [(null? rest)
         (let ([forms (body (cddr x) vars)])
           (if (null? bs) forms (wrap bs forms)))]
        [else
         (let ([b (car rest)])
           (unless (and (list? b) (<= 2 (length b) 3) (id? (car b)))
             (outside))
           (let* ([name (car b)] [a (cadr b)] [typed? (pair? (cddr b))]
                  [bare? (and (not typed?) (checked-scalar? a)
                              (not (assq a vars)))]
                  [init (cond
                          [(and typed? (checked-type? a))
                           (scalar (caddr b) vars)]
                          [typed?
                           (unless (and (list? a) (= (length a) 2)
                                        (for-all id? a)
                                        (memq (id-name (car a)) '(@ @?))
                                        (eq? (id-name (cadr a)) 'i32))
                             (outside))
                           (let ([p (value (caddr b) vars)])
                             (unless (and (proof? p) (proof-index p)
                                          (eq? (eq? (id-name (car a)) '@?)
                                               (and (proof-hit p) #t)))
                               (outside))
                             p)]
                          [bare? a]
                          [else (value a vars)])])
             (define (go meaning bs)
               (next (cdr rest) (cons (cons name meaning) vars) bs
                     (if (and (proof? init)
                              (pair? (proof-steps init)))
                         (+ depth 1) depth)))
             (cond
               [(proof? init)
                (if (null? (proof-steps init))
                    (go init bs)
                    (let ([saved
                           (make-proof (proof-root init) (proof-count init)
                                       (proof-bound init) (proof-offset init)
                                       (proof-index init)
                                       (proof-hit init) '() (proof-key init))])
                      (wrap bs (capture init (go saved '())))))]
               [else
                (go 'scalar (cons (if typed? (list name a init)
                                     (list name init))
                                  bs))])))])))
  (define (branch x vars)
    (if (and (pair? x) (id? (car x)) (memq (id-name (car x)) '(then else)))
        (cons (car x) (body (cdr x) vars))
        (scalar x vars)))
  ;; Only a direct comparison against the length of a named view
  ;; certifies the current index. Neither operand can write it.
  (define (comparison x vars op code)
    (let* ([forward? (memq op '(<u >=u))]
           [id (if forward? (cadr x) (caddr x))]
           [len (if forward? (caddr x) (cadr x))])
      (if (and (id? id) (pair? len) (named? (car len) 'slice-len)
               (id? (cadr len)))
          (note (if (memq op '(<u >u)) '<u '>=u) x code id
                (proof-key (view (cadr len) vars)))
          code)))
  (define (operation x vars)
    (unless (and (list? x) (id? (car x))) (outside))
    (let ([head (id-name (car x))])
      (case head
        [(offset-of function) x]
        [(let) (cons 'begin (bindings x vars))]
        [(no-checks)
         (fluid-let ([asserted? #t]) (cons 'begin (body (cdr x) vars)))]
        [(if)
         (unless (pair? (cdr x)) (outside))
         (cons* 'if (scalar (cadr x) vars)
                (map (lambda (b) (branch b vars)) (cddr x)))]
        [(set! inc! dec! local.tee)
         (unless (and (pair? (cdr x)) (id? (cadr x))
                      (let ([p (assq (cadr x) vars)])
                        (and p (eq? (cdr p) 'scalar))))
           (schwa-error "S4000: checked code permits only scalar locals here"))
         (mark-writes! vars (cadr x))
         (cons* head (cadr x) (body (cddr x) vars))]
        [(slice-prefix slice-sub) (subview x vars (eq? head 'slice-sub))]
        [(slice-at slice-at?) (lookup-at x vars (eq? head 'slice-at?))]
        [(if-some) (match-element x vars)]
        [(case-is) (match-kind x vars)]
        [(is? wrap unwrap)
         (unless (and (= (length x) 3) (id? (cadr x)) (not (lookup (car x))))
           (outside))
         (list (car x) (cadr x) (scalar (caddr x) vars))]
        [(slice-len)
         (unless (= (length x) 2) (outside))
         (let ([v (view (cadr x) vars)])
           (car (capture v (list `(i32 ,(proof-count v))))))]
        [(each)
         (let ([m (lookup (car x))])
           (unless (macro? m) (outside))
           (in-macro m
             (let ([out (macro-expand m x)])
               (unless (and (pair? out) (id? (car out))
                            (eq? (id-name (car out)) 'each-view))
                 (outside))
               (each out vars))))]
        [(^) (read-one x vars)]
        [else
         (let ([d (lookup (car x))])
           (cond
             [(hashtable-ref *field-places* d #f)
              => (lambda (slot)
                   (unless (and (= (length x) 2)
                                (not (cdr (hashtable-ref *field-makers* d #f)))
                                (let ([of (place-of (cdr slot))])
                                  (or (assq of data-kinds) (nominal? of))))
                     (outside))
                   (when (tag-field? d)
                     (schwa-error "S5003: private tag field"))
                   (if (sealed-tag (car slot))
                       (list (car x) (scalar (cadr x) vars))
                       (begin
                         (unless (id? (cadr x)) (outside))
                         (let-values ([(k lib) (resolve (cadr x) vars)])
                           (unless (and (konst? k) (eq? (konst-lib k) home)
                                        (> (hashtable-ref *data-sizes* k 0) 0)
                                        (eq? (hashtable-ref *konst-types* k #f)
                                             (at-type (car slot) #f)))
                             (outside))
                           (list (car x) (private (id-name (cadr x))))))))]
             [(macro? d)
              (in-macro d (value (macro-expand d x) vars))]
             [(or (memq head alike-ops)
                  (memq head '(begin drop return select nop unreachable
                               i32 i64 f32 f64 i64-u f32-u not and or
                               abs sqrt floor ceil trunc nearest))
                  (and (or (fn? d) (sigdef? d)) (eq? (def-lib d) home)))
              (let ([code (cons (car x) (body (cdr x) vars))])
                (cond
                  [(or (fn? d) (sigdef? d)) (cost 'call x code)]
                  [(and (memq head '(<u >u <=u >=u)) (= (length x) 3))
                   (comparison x vars head code)]
                  [else code]))]
             [else (outside)]))])))
  (define (value x vars)
    (expansion-charge! 3 1)
    (cond
      [(or (number? x) (boolean? x) (char? x)) x]
      [(id? x)
       (let-values ([(d lib) (resolve x vars)])
         (cond
           [(pair? d) (if (eq? (cdr d) 'scalar) x (cdr d))]
           [(and (not d) (named? x 'none)) x]
           [(and (konst? d) (eq? (konst-lib d) home))
            (let ([bytes (hashtable-ref *data-sizes* d #f)])
              (cond
                [(not bytes) x] ; a scalar constant
                [(and (> bytes 0)
                      (sealed-tag
                       (place-of (hashtable-ref *konst-types* d #f))))
                 (private (konst-name d))]
                [(eq? (hashtable-ref *konst-types* d #f) (at-type 'i32 #f))
                 (let ([n (quotient bytes 4)])
                   (make-proof d n n #f #f #f '() d))]
                [else (outside)]))]
           [else (outside)]))]
      [(pair? x)
       (fluid-let ([*cur-forms* (if (prelude-id? (car x)) *cur-forms*
                                   (cons x *cur-forms*))])
         (operation x vars))]
      [else (outside)]))
  (body forms (map (lambda (p) (cons (car p) 'scalar)) params)))
