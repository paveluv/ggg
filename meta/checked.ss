;;; meta/checked.ss — the closed, checked CPU subset. Every load needs
;;; a bounded index, either from a lookup or from a walk.

(define (checked-scalar? x)
  (and (id? x) (memq (id-name x) '(i32 i64 f32 f64))))

(define (checked-definition! form)
  (define (outside)
    (schwa-error "S4000: definition outside the checked subset"))
  (unless (and (pair? form) (list? form)) (outside))
  (case (car form)
    [(buffer)
     (unless (and (= (length form) 4) (eq? (caddr form) 'i32)
                  (integer? (cadddr form)) (exact? (cadddr form)))
       (schwa-error "S4000: checked needs an i32 buffer with a literal count"))]
    [(func)
     (unless (and (pair? (cdr form)) (pair? (cadr form))) (outside))
     (want-head form)
     (let ([tail (cddr form)])
       (unless (and (null? (anys-of tail))
                    (for-all (lambda (p)
                               (and (list? p) (= (length p) 2)
                                    (checked-scalar? (cadr p))))
                             (cdadr form))
                    (or (null? tail) (not (eq? (car tail) '->))
                        (and (pair? (cdr tail))
                             (checked-scalar? (cadr tail)))))
         (schwa-error "S4000: checked functions take and return scalars")))]
    [(expose)
     (unless (and (= (length form) 3) (string? (cadr form))
                  (symbol? (caddr form))
                  (let ([f (lookup (caddr form))])
                    (and (fn? f) (eq? (fn-lib f) *lib*))))
       (outside))]
    [(macro) (void)]
    [else (outside)]))

;; Positions count elements from the declaration, never bytes.
;; A pending step evaluates its operands before testing the new bound.
(define-record-type proof (fields root count bound offset index hit steps))

(define (checked-body forms params)
  (define home (base-lib))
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
               [offset (proof-offset v)])
          (when (and (integer? n) (not (<= 0 n bound))) (impossible))
          (make-proof
           (proof-root v) n (if (integer? n) n bound)
           (if shift? (plus offset a) offset) #f #f
           (step v (append as ns)
                 `(,@(if check? `((if (>u ,a ,size) (then (unreachable)))) '())
                   ,@(if (and (integer? n) (or (= n 0) (integer? limit))) '()
                         `((if (>u ,n ,limit) (then (unreachable))))))))))))
  (define (lookup-at x vars maybe?)
    (unless (= (length x) 3) (outside))
    (let*-values ([(v) (view (cadr x) vars)]
                  [(i bs) (snap (caddr x) vars)]
                  [(limit) (proof-count v)]
                  [(bound) (proof-bound v)]
                  [(miss?) (or (= bound 0)
                               (and (integer? i) (not (and (<= 0 i)
                                                          (< i bound)))))]
                  [(test?) (not (or miss? (and (integer? i)
                                              (integer? limit))))])
      (when (and miss? (not maybe?)) (impossible))
      (make-proof (proof-root v) limit bound (proof-offset v) i
                  (and maybe? (cond [miss? 0] [test? `(<u ,i ,limit)] [else 1]))
                  (step v bs (if (and test? (not maybe?))
                                 `((if (>=u ,i ,limit) (then (unreachable))))
                                 '())))))
  (define (element v i)
    (make-proof (proof-root v) (proof-count v) (proof-bound v)
                (proof-offset v) i #f '()))
  (define (match-element x vars)
    (unless (and (memv (length x) '(3 4)) (list? (cadr x))
                 (= (length (cadr x)) 2) (id? (caadr x)))
      (outside))
    (let ([v (value (cadadr x) vars)])
      (unless (and (proof? v) (proof-hit v)) (outside))
      (let* ([hit (proof-hit v)]
             [p (element v (if (eqv? hit 0) 'none (proof-index v)))]
             [inner (cons (cons (caadr x) p) vars)]
             [yes (branch (caddr x) inner)]
             [no (map (lambda (b) (branch b vars)) (cdddr x))])
        (car (capture v (list `(if ,hit ,yes ,@no)))))))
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
           [p (make-proof (proof-root v) count (proof-bound v) #f i #f '())]
           [inner (cons (cons (caadr x) p) vars)]
           [bs (if (eq? end limit) (list init)
                   (list init `(,end i32 (+ ,i ,count))))]
           [loop `(let ,bs
                    (if ,count
                      (then
                        (loop ,more
                          ,@(body (cddr x) inner)
                          (br_if ,more
                            (<u (local.tee ,i (+ ,i 1)) ,end))))))])
      (car (capture v (list loop)))))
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
                          [(and typed? (checked-scalar? a))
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
                                       (proof-hit init) '())])
                      (wrap bs (capture init (go saved '())))))]
               [else
                (go 'scalar (cons (if typed? (list name a init)
                                     (list name init))
                                  bs))])))])))
  (define (branch x vars)
    (if (and (pair? x) (id? (car x)) (memq (id-name (car x)) '(then else)))
        (cons (car x) (body (cdr x) vars))
        (scalar x vars)))
  (define (operation x vars)
    (unless (and (list? x) (id? (car x))) (outside))
    (let ([head (id-name (car x))])
      (case head
        [(let) (cons 'begin (bindings x vars))]
        [(if)
         (unless (pair? (cdr x)) (outside))
         (cons* 'if (scalar (cadr x) vars)
                (map (lambda (b) (branch b vars)) (cddr x)))]
        [(set! inc! dec! local.tee)
         (unless (and (pair? (cdr x)) (id? (cadr x))
                      (let ([p (assq (cadr x) vars)])
                        (and p (eq? (cdr p) 'scalar))))
           (schwa-error "S4000: checked code permits only scalar locals here"))
         (cons* head (cadr x) (body (cddr x) vars))]
        [(slice-prefix slice-sub) (subview x vars (eq? head 'slice-sub))]
        [(slice-at slice-at?) (lookup-at x vars (eq? head 'slice-at?))]
        [(if-some) (match-element x vars)]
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
             [(macro? d)
              (in-macro d (value (macro-expand d x) vars))]
             [(or (memq head alike-ops)
                  (memq head '(begin drop return select nop unreachable
                               i32 i64 f32 f64 i64-u f32-u not and or
                               abs sqrt floor ceil trunc nearest))
                  (and (fn? d) (eq? (fn-lib d) home)))
              (cons (car x) (body (cdr x) vars))]
             [else (outside)]))])))
  (define (value x vars)
    (expansion-charge! 3 1)
    (cond
      [(or (number? x) (boolean? x) (char? x)) x]
      [(id? x)
       (let-values ([(d lib) (resolve x vars)])
         (cond
           [(pair? d) (if (eq? (cdr d) 'scalar) x (cdr d))]
           [(and (konst? d) (eq? (konst-lib d) home))
            (let ([n (quotient (hashtable-ref *data-sizes* d #f) 4)])
              (make-proof d n n #f #f #f '()))]
           [else (outside)]))]
      [(pair? x)
       (fluid-let ([*cur-forms* (if (prelude-id? (car x)) *cur-forms*
                                   (cons x *cur-forms*))])
         (operation x vars))]
      [else (outside)]))
  (body forms (map (lambda (p) (cons (car p) 'scalar)) params)))
