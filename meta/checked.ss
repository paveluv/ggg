;;; meta/checked.ss — the closed, checked CPU subset. The only source
;;; of a load is an element of a bounded walk. No unchecked operation,
;;; user-supplied address or address type passes through this elaboration.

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

;; Identity is the buffer definition, never its address. The length
;; is either the declared count or a private immutable let binding.
;; A pending step captures its operand before testing the new bound.
(define-record-type checked-view (fields root count bound steps))
(define-record-type checked-element (fields root index))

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
      (when (or (checked-view? v) (checked-element? v))
        (schwa-error "S4000: checked code needs a scalar value"))
      v))
  (define (body xs vars)
    (map (lambda (x) (scalar x vars)) xs))
  (define (view x vars)
    (let ([v (value x vars)])
      (unless (checked-view? v)
        (schwa-error "S4000: checked code expects an i32 buffer or view"))
      v))

  ;; Work inward from the last prefix. The outermost binding is the
  ;; first one evaluated. A failed guard prevents all later operands.
  (define (capture v code)
    (fold-left
     (lambda (code step)
       (let ([name (car step)] [x (cadr step)] [limit (caddr step)])
         (list `(let ([,name i32 ,x])
                  ,@(if limit `((if (>u ,name ,limit) (then (unreachable))))
                        '())
                  ,@code))))
     code (checked-view-steps v)))
  (define (prefix x vars)
    (unless (= (length x) 3) (outside))
    (let* ([v (view (cadr x) vars)] [n (scalar (caddr x) vars)]
           [known (and (integer? n) (exact? n) n)]
           [limit (checked-view-count v)] [bound (checked-view-bound v)]
           [name (private 'count)])
      (when (and known (not (<= 0 known bound)))
        (schwa-error "S4001: slice-prefix count is outside the source view"))
      (let ([test (and (not (and known (or (= known 0) (integer? limit))))
                       limit)])
        (make-checked-view (checked-view-root v) name (or known bound)
                           (cons (list name n test) (checked-view-steps v))))))
  (define (each x vars)
    (unless (and (pair? (cdr x)) (list? (cadr x)) (= (length (cadr x)) 2)
                 (id? (caadr x)))
      (outside))
    (let* ([v (view (cadadr x) vars)]
           [count (checked-view-count v)] [i (private 'index)]
           [more (private 'more)]
           [p (make-checked-element (checked-view-root v) i)]
           [inner (cons (cons (caadr x) p) vars)]
           [loop `(let ([,i ,(private 'i32)])
                    (if ,count
                      (then
                        (loop ,more
                          ,@(body (cddr x) inner)
                          (br_if ,more
                            (<u (local.tee ,i (+ ,i 1)) ,count))))))])
      (car (capture v (list loop)))))
  (define (read-one x vars)
    (unless (= (length x) 2) (outside))
    (let ([p (value (cadr x) vars)])
      (unless (checked-element? p)
        (schwa-error "S4000: checked code requires an each element"))
      (let ([base (private (konst-name (checked-element-root p)))])
        `(i32.load (+ ,base ,(checked-element-index p))))))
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
                          [typed?
                           (unless (checked-scalar? a) (outside))
                           (scalar (caddr b) vars)]
                          [bare? a]
                          [else (value a vars)])])
             (define (go meaning bs)
               (next (cdr rest) (cons (cons name meaning) vars) bs
                     (if (and (checked-view? init)
                              (pair? (checked-view-steps init)))
                         (+ depth 1) depth)))
             (cond
               [(checked-view? init)
                (let ([saved (make-checked-view (checked-view-root init)
                                               (checked-view-count init)
                                               (checked-view-bound init) '())])
                  (if (null? (checked-view-steps init))
                      (go saved bs)
                      (wrap bs (capture init (go saved '())))))]
               [(checked-element? init) (go init bs)]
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
        [(slice-prefix) (prefix x vars)]
        [(slice-len)
         (unless (= (length x) 2) (outside))
         (let ([v (view (cadr x) vars)])
           (car (capture v (list `(i32 ,(checked-view-count v))))))]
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
              (make-checked-view d n n '()))]
           [else (outside)]))]
      [(pair? x)
       (fluid-let ([*cur-forms* (if (prelude-id? (car x)) *cur-forms*
                                   (cons x *cur-forms*))])
         (operation x vars))]
      [else (outside)]))
  (body forms (map (lambda (p) (cons (car p) 'scalar)) params)))
