;;; Checked CPU effects. Only resolved operations from the checked
;;; pass contribute facts. Cross-library edges keep the defining
;;; library and declaration name. Re-resolve on every transaction,
;;; including a same-signature body replacement.

(define effect-order
  '(host wait lock alloc frame throw read write resize reset release escape))

(define (validate-profile! c)
  (unless (and (list? c) (= (length c) 3)
               (symbol? (cadr c)) (eq? (caddr c) 'audio))
    (schwa-error "S6003: expected (profile function audio)")))

;; A key is (kind . owner). #t means any owner, #f means a private
;; local, an integer names a formal by source position, and a symbol
;; names a global buffer. A session edit may rename the formals.
(define *effect-limits* (make-weak-eq-hashtable))
(define (effects-of d) (hashtable-ref *effect-limits* d #f))

(define (parse-effects form clause)
  (define name (caadr form))
  (define (bad) (schwa-error "S6003: invalid effects for ~a" name))
  (define (key item)
    (cond
      [(memq item effect-order) (cons item #t)]
      [(and (list? item) (= (length item) 2)
            (memq (car item) '(resize reset release escape)))
       (let loop ([ps (cdadr form)] [i 0])
         (cond
           [(null? ps) (bad)]
           [(eq? (caar ps) (cadr item))
            (unless (eq? (view-mode (cadar ps)) 'owner) (bad))
            (cons (car item) i)]
           [else (loop (cdr ps) (+ i 1))]))]
      [else (bad)]))
  (unless (list? clause) (bad))
  (let loop ([xs (cdr clause)] [seen '()])
    (if (null? xs)
        (begin
          (when (and (eq? (car form) 'host-func) (not (assq 'host seen)))
            (bad))
          (reverse seen))
        (let ([k (key (car xs))])
          (when (member k seen) (bad))
          (loop (cdr xs) (cons k seen))))))

;; Definition-local facts persist alongside the definition. Replacing
;; one, then rejecting the edit, needs no change to the old graph.
(define-record-type effects
  (fields (mutable direct) (mutable calls) (mutable entries) (mutable globals)))
(define *effect-sources* (make-weak-eq-hashtable))
(define *scanning* #f)
(define *effect-defaults* '())
(define *published* (make-weak-eq-hashtable))
(define *inline-evidence* '())

;; An impl can replace a default before either body has been checked.
;; Check both, without installing the displaced one in the module.
(define (keep-default! old)
  (when (and (fn? old) (fn-hook? old) (fn-body old)
             (not (hashtable-contains? *effect-sources* old)))
    (let ([f (make-fn* (fn-name old) (fn-params old) (fn-result old)
                       (fn-body old) #f #f)])
      (fn-where-set! f (fn-where old))
      (hashtable-set! *effect-limits* f (effects-of old))
      (set! *effect-defaults* (cons f *effect-defaults*)))))

(define (checked-define! form definer)
  (case (car form)
    [(func hook signature host-func impl)
     (let* ([kind (car form)] [name (caadr form)]
            [result? (and (pair? (cddr form)) (eq? (caddr form) '->))]
            [rest (if result? (cddddr form) (cddr form))]
            [given? (and (pair? rest) (clause? (car rest) 'effects))]
            [limit
             (cond
               [given?
                (when (or (eq? kind 'impl)
                          (and (pair? (cdr rest))
                               (clause? (cadr rest) 'effects)))
                  (schwa-error "S6003: invalid effects for ~a" name))
                (parse-effects form (car rest))]
               [(eq? kind 'impl) (effects-of (lookup name))]
               [(eq? kind 'func) #f]
               [else (schwa-error "S6003: missing effects for ~a" name)])])
       (when (eq? kind 'impl) (keep-default! (lookup name)))
       (definer (if given?
                    (append (list-head form (if result? 4 2)) (cdr rest))
                    form))
       (when limit (hashtable-set! *effect-limits* (lookup name) limit)))]
    [(data const)
     (fluid-let ([*scanning* (make-effects '() '() '() '())])
       (definer form)
       (when (pair? (effects-entries *scanning*))
         (hashtable-set! *effect-sources* (lookup (cadr form)) *scanning*)))]
    [else (definer form)]))

(define (effect-entry! s f)
  (when *scanning*
    (effects-entries-set! *scanning*
      (cons (cons s f)
            (effects-entries *scanning*)))))

(define (effect! kind owner op)
  (when *scanning*
    (let ([key (cons kind owner)] [xs (effects-direct *scanning*)])
      (unless (assoc key xs)
        (effects-direct-set! *scanning* (cons (list key op) xs))))))

;; The public effect remains read or write. Retain the exact global
;; for the instruction audit, including inline and macro expansions.
(define (global-effect! g op)
  (let ([lib (gvar-lib g)])
    (unless (and lib (lib-checked? lib) (not (lib-module? lib))
                 (not (gvar-import g)))
      (schwa-error "S4000: operation outside the checked subset")))
  (unless (eq? op 'set!)
    (effect! 'read #f (if (eq? op 'read) (gvar-name g) op)))
  (unless (eq? op 'read) (effect! 'write #f op))
  (when *scanning*
    (effects-globals-set! *scanning*
      (cons (cons op g) (effects-globals *scanning*)))))

(define-record-type effect-call (fields target mapping loans))

(define (effect-name d) (if (fn? d) (fn-name d) (sigdef-name d)))

(define (effect-call! target mapping loans)
  (when *scanning*
    (effects-calls-set! *scanning*
      (cons (make-effect-call target mapping loans)
            (effects-calls *scanning*)))))

(define (substitute-effect call key)
  (if (integer? (cdr key))
      (let ([m (assv (cdr key) (effect-call-mapping call))])
        (unless m (schwa-error "S6003: unknown owner"))
        (cons (car key) (cdr m)))
      key))

(define (effect-check! lib session? extra)
  (define defs (lib-defs lib))
  (define all (vector->list (hashtable-values defs)))
  (define defaults (filter (lambda (f) (eq? (fn-lib f) lib))
                           *effect-defaults*))
  (define functions
    (append defaults (if extra (list extra) '())
            (sort (lambda (a b) (< (fn-seq a) (fn-seq b)))
                  (filter fn? all))))
  (define (source d) (hashtable-ref *effect-sources* d #f))
  (define (target was)
    (let* ([home (def-lib was)]
           [def (hashtable-ref (lib-defs home) (effect-name was) #f)]
           [d (or (slot-of def) def)])
      (unless (or (fn? d) (sigdef? d))
        (schwa-error "S6003: unknown call effects"))
      d))
  (define (bound? d)
    (or (sigdef? d) (fn-import d) (hook-declared? d)
        (not (eq? lib (fn-lib d)))))
  ;; Each discovered (function, key) enters the worklist once.
  ;; Reverse edges give callers the fixed point through recursion.
  ;; Carry the first witness, sharing the suffix of its call path.
  (define incoming (make-eq-hashtable))
  (define known (make-eq-hashtable))
  (define queue '())
  (define (facts f) (hashtable-ref known f '()))
  (define (add! f key path)
    (unless (assoc key (facts f))
      (let ([fact (cons key (cons (fn-name f) path))])
        (hashtable-set! known f (cons fact (facts f)))
        (set! queue (cons (cons f fact) queue)))))
  (define (bound d)
    (let ([name (effect-name d)])
      (map (lambda (k) (list k name))
           (or (if (eq? lib (def-lib d))
                   (effects-of d)
                   (hashtable-ref *published* d #f))
               (schwa-error "S6003: missing effects for ~a" name)))))
  (define (uses d)
    (if (bound? d) (bound d) (facts d)))
  (define (callers f) (hashtable-ref incoming f '()))
  (define (prepare! f)
    (let ([s (source f)])
      (unless (or s (bound? f))
        (schwa-error "S6003: unknown function effects"))
      (when s
        (for-each (lambda (item) (add! f (car item) (cdr item)))
                  (reverse (effects-direct s)))
        (for-each
         (lambda (call)
           (let ([d (target (effect-call-target call))])
             (if (bound? d)
                 (for-each (lambda (fact) (add! f (car fact) (cdr fact)))
                           (bound d))
                 (hashtable-set! incoming d
                   (cons (cons f call) (callers d))))))
         (reverse (effects-calls s))))))
  (define (check! f summary limit label)
    (for-each
     (lambda (kind)
       (for-each
        (lambda (fact)
          (when (and (eq? (caar fact) kind)
                     (not (member (cons kind #t) limit))
                     (not (member (car fact) limit)))
            (fluid-let ([*cur-where* (fn-where f)])
              (schwa-error "S6003: ~a exceeds ~a: ~{~a~^ -> ~} may ~a"
                           (fn-name f) label (cdr fact) kind))))
        summary))
     effect-order))
  (define (interferes? k loans)
    (or (eq? (car k) 'host)
        (and (memq (car k) '(read write))
             (exists
              (lambda (p)
                (and (car p)
                     (or (eq? (cdr k) #t) (eq? (cdr k) (car p)))
                     (or (eq? (car k) 'write) (eq? (cdr p) 'exclusive))))
              loans))))
  (define (check-calls! f)
    (let ([s (source f)])
      (when s
        (for-each
         (lambda (call)
           (let* ([loans (effect-call-loans call)]
                  [facts (and (pair? loans)
                              (uses (target (effect-call-target call))))])
             (when (and facts
                        (or (member '(#f . pending) loans)
                            (member '(#f . cleanup) loans))
                        (exists (lambda (fact)
                                  (memq (caar fact) '(host throw)))
                                facts))
               (fluid-let ([*cur-where* (fn-where f)])
                 (schwa-error
                  "S6005: linear transfer or cleanup may throw or call host")))
             (when (and facts
                        (exists (lambda (fact)
                                  (interferes? (car fact) loans))
                                facts))
               (fluid-let ([*cur-where* (fn-where f)])
                 (schwa-error
                  "S6001: call conflicts with a borrowed buffer")))))
         (reverse (effects-calls s))))))
  (define (check-entries! d)
    (let ([s (source d)])
      (when s
        (for-each
         (lambda (entry)
           (let ([sig (target (car entry))] [f (target (cdr entry))])
             (unless (and (fn? f) (sigdef? sig))
               (schwa-error "S6003: unknown callback effects"))
             (check! f (uses f) (effects-of sig)
                     (format "effects of ~a" (sigdef-name sig)))))
         (reverse (effects-entries s))))))
  (for-each (lambda (f)
              (probe (lambda ()
                       (fluid-let ([*observed* #f]) (expand-fn! f)))))
            defaults)
  (when (lib-module? lib) (set! *effect-defaults* '()))
  (for-each prepare! functions)
  (let next ()
    (unless (null? queue)
      (let ([batch (reverse queue)])
        (set! queue '())
        (for-each
         (lambda (item)
           (expansion-charge! 3 1)
           (for-each
            (lambda (p)
              (add! (car p) (substitute-effect (cdr p) (cadr item))
                    (cddr item)))
            (callers (car item))))
         batch)
        (next))))
  ;; All declarations and table assignments count, even unused ones.
  (for-each
   (lambda (f)
     (when (effects-of f)
       (check! f (facts f) (effects-of f) "its effects")))
   functions)
  (for-each check-entries! (filter konst? all))
  (for-each check-entries! functions)
  (for-each
   (lambda (profile)
     (let* ([name (cadr profile)] [f (lib-ref lib name)])
       (cond
         [(checked-fn? f)
          (check! f (uses f)
                  '((read . #t) (write . #t) (resize . #t)
                    (reset . #t) (release . #t) (escape . #t))
                  "the audio profile")]
         [(or f (not session?))
          (fluid-let ([*cur-where* (format "~a:1" (lib-path lib))])
            (schwa-error "S6003: unknown profile entry ~a" name))])))
   (if (pair? (lib-checked? lib)) (lib-checked? lib) '()))
  (for-each check-calls! functions)
  ;; Publish only after the whole library passed. Its only access
  ;; to client memory is through arguments checked at the call site.
  (unless (lib-module? lib)
    (for-each
     (lambda (f)
       (hashtable-set! *published* f
         (map (lambda (k)
                (if (memq (car k) '(read write)) (cons (car k) #f) k))
              (or (effects-of f) (map car (facts f))))))
     functions)))

;; Once lowered to call_indirect only the physical type survives.
;; Check the exact nominal edge while the signature is available.
(define (audit-indirect! sig)
  (unless (exists (lambda (s)
                    (exists (lambda (call) (eq? (effect-call-target call) sig))
                            (effects-calls s)))
                  (cons *scanning* *inline-evidence*))
    (schwa-error "S6003: unaccounted instruction call_indirect")))

;; Check an inline body in its own environment, including retries.
;; Audit its instructions in the caller. The caller's effect graph
;; still has just the call edge against the published contract.
(define (inline-body f)
  (if (checked-fn? f)
      (let* ([s (make-effects '() '() '() '())]
             [forms (fluid-let ([*cur-fn* f] [*scanning* s])
                      (checked-body (fn-body f) (fn-params f)))])
        (when *scanning* (set! *inline-evidence* (cons s *inline-evidence*)))
        forms)
      (fn-body f)))

(define (checked-expand! f)
  (fluid-let ([*scanning* (make-effects '() '() '() '())]
              [*inline-evidence* '()])
    (expand-fn-of! f)
    (audit-effects! f)
    (hashtable-set! *effect-sources* f *scanning*)))

;; Check lowered instructions before trimming. Runtime calls are
;; admitted here only for the operations that generated them.
(define (audit-effects! f)
  (define runtime (hashtable-ref *libs* '(meta checked-runtime) #f))
  (define sources (cons *scanning* *inline-evidence*))
  (define kinds (map caar (apply append (map effects-direct sources))))
  (define calls (apply append (map effects-calls sources)))
  (define globals (apply append (map effects-globals sources)))
  (define edges (map effect-call-target calls))
  (define (admits? kind) (memq kind kinds))
  (define (called? g)
    (if (eq? (fn-lib g) runtime)
        (case (fn-name g)
          [(owned-alloc) (and (admits? 'alloc) (admits? 'write))]
          [(owned-free!) (and (admits? 'release) (admits? 'write))]
          [(region-words region-object vector-make)
           (and (admits? 'frame) (admits? 'write))]
          [(vector-reserve! vector-try-reserve!)
           (and (admits? 'resize) (admits? 'alloc))]
          [else #f])
        (memq g edges)))
  (define (admit? op w)
    (case op
      [(call return_call) (called? (cadr w))]
      [(call_indirect return_call_indirect)
       (and (eq? (cadr w) fn-table) (exists sigdef? edges))]
      [(global.get global.set)
       (or (and (admits? 'frame) (eq? (gvar-lib (cadr w)) runtime))
           (exists (lambda (p)
                     (and (eq? (cdr p) (cadr w))
                          (or (eq? (car p) 'with-saved)
                              (eq? (car p) (if (eq? op 'global.get)
                                               'read 'set!)))))
                   globals))]
      [(throw) (admits? 'throw)]
      [(throw_ref)
       (or (admits? 'throw)
           (and (pair? edges)
                (or (admits? 'frame) (admits? 'release)
                    (assq 'with-saved globals)
                    (exists (lambda (e)
                              (member '(#f . cleanup) (effect-call-loans e)))
                            calls))))]
      [(memory.grow memory.size memory.copy memory.fill atomic.fence) #f]
      [(i32.const i64.const f32.const f64.const %seq block loop if then
        else br br_if br_table return drop select local.get local.set
        local.tee try_table catch catch_ref catch_all catch_all_ref
        result param) #t]
      [else
       (cond
         [(hashtable-ref *memory-instrs* op #f)
          => (lambda (row) (admits? (if (vector-ref row 3) 'write 'read)))]
         [else (hashtable-contains? *instrs* op)])]))
  (define (walk w)
    (cond
      [(node? w) (walk (node-wat w))]
      [(pair? w)
       (unless (admit? (car w) w)
         (schwa-error "S6003: unaccounted instruction ~a" (car w)))
       (for-each walk (cdr w))]))
  (for-each walk (fn-wat f)))
