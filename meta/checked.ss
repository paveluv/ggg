;;; meta/checked.ss — the checked CPU subset. Every load needs
;;; a bounded index, either from a lookup or from a walk.

(define (checked-fn? f)
  (and (fn? f) (fn-lib f) (lib-checked? (fn-lib f))))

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

;; Slice types occur only in a checked direct call or lexical binding.
;; Keep the source permissions for calls and edits. Only the private
;; base and count are parameters in the machine signature.
(define (slice-mode t)
  (define (pair-of? x word)
    (and (list? x) (= (length x) 2) (named? (car x) word)))
  (define (slice? x) (and (pair-of? x 'slice) (named? (cadr x) 'i32)))
  (cond [(slice? t) 'shared]
        [(and (pair-of? t 'mut) (slice? (cadr t))) 'exclusive]
        [else #f]))

(define (bad-linear)
  (schwa-error "S6005: invalid linear use"))
(define (unspent)
  (schwa-error "S6005: exit leaves a linear value unconsumed"))

(define (token-type x)
  (let ([t (and (id? x) (lookup x))])
    (and (linear-handle? t) t)))

(define (record-layout x name)
  (and (list? x) (= (length x) 2) (named? (car x) name)
       (id? (cadr x))
       (let* ([d (lookup (cadr x))]
              [l (if (opaque-layout? d)
                     (opaque-layout-declaration d)
                     (and (layout-def? d) (not (sealed-tag d))
                          (null? (layout-params d))
                          (positive? (layout-def-size d))
                          (eq? (layout-def-lib d) (base-lib))
                          (begin (before-seal! d) d)))])
         (when (and (not (eq? name '@)) (loan-only? l)) (bad-package))
         l)))

(define (owned-layout x) (record-layout x '@own))

(define (handle-loan t)
  (and (list? t) (= (length t) 2)
       (or (named? (car t) 'borrow) (named? (car t) 'mut))
       (token-type (cadr t))))

;; A permission belongs to the source declaration, including when
;; a session edit leaves the ABI unchanged. A loan passes the same
;; one word as an owner, either a typed place or a nominal handle.
(define (resource-param t)
  (cond
    [(token-type t) => (lambda (h) (list 'own h))]
    [(owned-layout t) => (lambda (l) (list 'own l))]
    [(record-layout t '@) => (lambda (l) (list 'read-loan l))]
    [(record-layout t '@mut) => (lambda (l) (list 'write-loan l))]
    [(handle-loan t)
     => (lambda (h)
          (list (if (named? (car t) 'mut) 'write-loan 'read-loan) h))]
    [else #f]))

(define (resource-param? t)
  (and (pair? t) (memq (car t) '(own read-loan write-loan))))

(define (linear-result f)
  (let ([t (fn-result f)])
    (cond
      [(linear-handle? t) t]
      [(and (place? t) (layout-def? (place-of t))
            (not (sealed-tag (place-of t))))
       (place-of t)]
      [else #f])))

;; Mutable vectors are borrowed by a direct helper, never published.
;; Pass one stable header in the private runtime's address type.
(define (view-mode t)
  (if (equal? t '(mut (vec i32))) 'owner
      (or (slice-mode t) (resource-param t))))

(define (slice-param? p)
  (or (memq (cdr p) '(shared exclusive owner))
      (resource-param? (cdr p))))

(define (slice-abi params)
  (let expand ([ps params])
    (cond
      [(null? ps) '()]
      [(resource-param? (cdar ps))
       (let ([t (caddar ps)])
         (cons (cons (gensym (symbol->string (caar ps)))
                     (if (linear-handle? t) t (at-type t #f)))
               (expand (cdr ps))))]
      [(eq? (cdar ps) 'owner)
       (let* ([lib (hashtable-ref *libs* '(meta checked-runtime) #f)]
              [t (at-type (lib-ref lib 'vector-header) #f)])
         (cons (cons (gensym (symbol->string (caar ps))) t)
               (expand (cdr ps))))]
      [(slice-param? (car ps))
       (let unique ([count (sym (caar ps) ".count")])
         (if (assq count params)
             (unique (sym count "_"))
             (cons* (cons (gensym (symbol->string (caar ps)))
                          (at-type 'i32 #f))
                    (cons (gensym (symbol->string count)) 'i32)
                    (expand (cdr ps)))))]
      [else (cons (car ps) (expand (cdr ps)))])))

;; Prefix and concrete layouts share one descriptor. A slot is a
;; nominal signature at machine level. Preserve the witness positions
;; and their permissions separately, keyed by that exact signature.
(define-record-type package (fields prefix bytes consumer))
(define *packages* (make-weak-eq-hashtable))
(define *slot-modes* (make-weak-eq-hashtable))
(define (package-of l) (hashtable-ref *packages* l #f))
;; Without an extent or a consumer the prefix and every implementation
;; can only be passed as shared loans.
(define (loan-only? l)
  (let ([p (package-of l)])
    (and p (not (or (package-bytes p) (package-consumer p))))))
(define (package-prefix? l)
  (let ([p (package-of l)]) (and p (eq? l (package-prefix p)))))
(define (consumer-of l)
  (let ([p (package-of l)]) (and p (package-consumer p))))
(define (slot-modes t) (hashtable-ref *slot-modes* t #f))
(define (slot-of op)
  (let* ([p (hashtable-ref *field-places* op #f)]
         [t (and p (place-of (cdr p)))])
    (and (slot-modes t) t)))
(define (bad-package)
  (schwa-error "S6006: invalid existential record"))

;; Only a constructor can supply an implementation. Instantiate the
;; witness with its concrete type before comparing source permissions.
(define (check-slot! id field sig f)
  (let* ([l (car (hashtable-ref *field-places* field #f))]
         [ps (and (fn? f) (fn-views f))])
    (unless (and (compiler-private? id) (not (package-prefix? l))
                 ps (eq? (fn-lib f) (sigdef-lib sig))
                 (equal? (fn-result f) (sigdef-result sig))
                 (equal? (map cdr ps)
                         (map (lambda (p mode)
                                (if mode (list mode l) (cdr p)))
                              (sigdef-params sig) (slot-modes sig))))
      (bad-package))))

(define (slot-type l witness name parts)
  (define who (sym (layout-def-name l) "." name))
  (define (numeric? t) (memq t '(i32 i64 f32 f64)))
  (unless (list? parts) (bad-package))
  (let walk ([xs parts] [params '()] [modes '()])
    (cond
      [(or (null? xs) (eq? (car xs) '->) (clause? (car xs) 'effects))
       ;; All receivers denote the same opening. Only shared loans repeat.
       (unless (if (or (memq 'own modes) (memq 'write-loan modes))
                   (= (length (filter symbol? modes)) 1)
                   (exists symbol? modes))
         (bad-package))
       (let* ([arrow (and (pair? xs) (eq? (car xs) '->))]
              [result (and arrow (pair? (cdr xs)) (cadr xs))])
         (when (and arrow (not (numeric? result))) (bad-package))
         (let ([end (if arrow (cddr xs) xs)]
               [sig (make-sigdef who (reverse params) result *lib*)])
           (unless (and (pair? end) (clause? (car end) 'effects))
             (schwa-error "S6003: missing effects for ~a" who))
           (when (pair? (cdr end))
             (unless (clause? (cadr end) 'effects) (bad-package))
             (schwa-error "S6003: invalid effects for ~a" who))
           (hashtable-set! *effect-limits* sig
             (parse-effects `(signature (,who)) (car end)))
           (hashtable-set! *slot-modes* sig (reverse modes))
           sig))]
      [else
       (let ([p (car xs)])
         (unless (and (list? p) (= (length p) 2) (symbol? (car p))
                      (not (assq (car p) params)))
           (bad-package))
         (let* ([t (cadr p)]
                [mode (cond [(equal? t `(@ ,witness)) 'read-loan]
                            [(equal? t `(@mut ,witness)) 'write-loan]
                            [(equal? t `(@own ,witness)) 'own]
                            [(numeric? t) #f]
                            [else (bad-package)])])
           (walk (cdr xs)
                 (cons (cons (car p) (if mode (at-type l #f) t)) params)
                 (cons mode modes))))])))

;; A composite is heap-only. Every stored place in one is an owning
;; link. Retain that distinction when lowering @own and @own? to @ and @?.
;; A marker during field validation becomes the plan once offsets
;; are known. Only complete layouts may be children.
(define-record-type release-plan (fields links cost depth helper obligation))
(define *composites* (make-weak-eq-hashtable))
(define (composite? l) (hashtable-ref *composites* l #f))
(define (release-helper plan) (and plan (release-plan-helper plan)))
(define (child-field? t) (or (clause? t '@own) (clause? t '@own?)))
(define (linear-field? t) (or (child-field? t) (token-type t)))
(define (loan-field? t)
  (or (clause? t '@mut) (clause? t 'borrow) (handle-loan t)))
(define (check-storage! t)
  (cond
    [(and (place-form? t) (pair? (cdr t))) (check-storage! (cadr t))]
    [(and (id? t) (opaque-layout? (lookup t)))
     (schwa-error "S4000: private layout")]
    [(or (linear-field? t) (loan-field? t)) (bad-linear)]
    [(package-of (layout-named t)) (bad-package)]
    [(composite? (layout-named t)) (bad-linear)]))

(define (checked-fields l base fields promised?)
  (define prefix? (and (pair? fields) (eq? (caar fields) 'exists)))
  ;; Every child predates its parent. On replacement the old parent
  ;; may be reachable from a proposed child, even through a package.
  (define seen (and *session-defs* (lookup (layout-def-name l))
                    (make-eq-hashtable)))
  (define (older? t depth)
    (cond
      ;; An imported library cannot depend on this one. Its layout
      ;; names may match ours without naming the same declaration.
      [(not (eq? (layout-def-lib t) *lib*)) #t]
      [(eq? (layout-def-name t) (layout-def-name l)) #f]
      [(or (not seen) (hashtable-ref seen t #f)) #t]
      [else
       (when (> depth 128) (limit-hit "owner depth" 128))
       (hashtable-set! seen t #t)
       (and (or (not (package-of t)) (package-prefix? t)
                (not (eq? (layout-def-name (layout-base t))
                          (layout-def-name l))))
            (let ([plan (composite? t)])
              (or (not plan)
                  (for-all
                   (lambda (f)
                     (let ([of (place-of (field-place f))])
                       (or (linear-handle? of)
                           (older? (place-of of) (+ depth 1)))))
                   (release-plan-links plan)))))]))
  (define (data-field f)
    (let* ([t (cadr f)] [d (field-word t)])
      (cond
        [(and (child-field? t) (or (not base) (consumer-of base)))
         ;; Resolve the declaration once. Its opaque name grants no
         ;; permission to use an ordinary place or inspect its fields.
         (let ([child (record-layout t (car t))])
           (unless (and child (= (length f) 2)
                        (not (and prefix? (eq? (cadr t) (cadar fields))))
                        (older? child 1))
             (bad-linear))
           (list (car f) (at-type child (eq? (car t) '@own?))))]
        [(and (= (length f) 2) (not (eq? (car f) 'exists))
              (or (memq t '(i32 i64 f32 f64))
                  (and (handledef? d)
                       (or (not (linear-handle? d))
                           (and (not prefix?)
                                (or (not base) (consumer-of base))))))) f]
        [(or base prefix?) (bad-package)]
        [else (bad-linear)])))
  (define (distinct! fields bad)
    (let ([seen (make-eq-hashtable)]
          [name (layout-def-name (or base l))])
      (when base
        (for-each (lambda (f) (hashtable-set! seen f #t))
                  (layout-def-names base)))
      (for-each
       (lambda (field)
         (let ([f (sym name "." (car field))])
           (when (hashtable-contains? seen f) (bad))
           (hashtable-set! seen f #t)))
       fields)))
  (define (register p)
    (when promised? (bad-package))
    (distinct! (if base fields (cdr fields)) bad-package)
    (hashtable-set! *packages* l p)
    (before-seal! l))
  (when (and base (not (lib-module? *lib*)) (not (package-prefix? base)))
    (bad-package))
  (when (or (and (composite? base) (package-of base) (not (consumer-of base)))
            (exists (lambda (f) (linear-field? (cadr f)))
                    (if prefix? (cdr fields) fields)))
    (when (or (and promised? (not prefix?) (not (package-of base)))
              (and base (not (package-of base)))
              (and base (not (older? base 0))))
      (bad-linear))
    (unless (or prefix? base) (distinct! fields bad-linear))
    (hashtable-set! *composites* l #t)
    (before-seal! l))
  (cond
    [prefix?
     (let ([w (cadar fields)] [bytes #f] [slot? #f] [consumer #f]
           [exclusive? #f])
       (define (transform f)
         (let ([name (car f)] [t (cadr f)])
           (unless (and (= (length f) 2) (not (eq? name 'exists))
                        (not (eq? t w)))
             (bad-package))
           (cond
             [(eq? t 'allocation-size)
              (when bytes (bad-package))
              (set! bytes name)
              (list name 'i32)]
             [(clause? t 'fn)
              (set! slot? #t)
              (let ([sig (slot-type l w name (cdr t))])
                (when (memq 'write-loan (slot-modes sig)) (set! exclusive? #t))
                (when (memq 'own (slot-modes sig))
                  (set! consumer (sigdef-name sig)))
                (list name sig))]
             [else (data-field f)])))
       (when (or base (and (pair? (cdr fields)) (eq? (caadr fields) 'sub)))
         (bad-package))
       (let ([result (map-in-order transform (cdr fields))])
         ;; A consuming implementation knows its own extent. Record the
         ;; required operation in the same plan used by enclosing owners.
         (unless (and slot? (or bytes consumer
                                (not (or exclusive? (composite? l)))))
           (bad-package))
         (when consumer
           (when (composite? l) (bad-package))
           (hashtable-set! *composites* l #t))
         (register (make-package l bytes consumer))
         result))]
    [(package-of base)
     => (lambda (pkg)
          (unless (and (eq? base (package-prefix pkg))
                       (eq? (layout-def-lib base) *lib*))
            (bad-package))
          (register pkg)
          (map-in-order data-field fields))]
    [(composite? base) (bad-linear)]
    [else
     (for-each
      (lambda (f)
        (let ([t (cadr f)])
          (when (or (eq? (car f) 'exists) (clause? t 'fn)
                    (eq? t 'allocation-size))
            (bad-package))
          (unless (linear-field? t) (check-storage! t))))
      fields)
     (if (composite? l) (map-in-order data-field fields) fields)]))

;; The field operators are in reverse declaration order. A child
;; already has its complete plan, so shared subtrees cost one lookup
;; per link. Saturate before counting the next occurrence.
(define (plan-release! l)
  (define cost 0)
  (define depth 0)
  ;; A ticket anywhere below this layout rules out structural release.
  ;; Keep all the linear fields for the split completeness check.
  (define obligation (and (package-prefix? l) (consumer-of l)))
  (define optional? #f)
  (define (link? f)
    (let ([of (place-of (field-place f))])
      (cond
        [(linear-handle? of)
         (expansion-charge! 3 1)
         (set! obligation (op-name f))
         #t]
        [(place? of)
         (let ([p (composite? (place-of of))])
           (expansion-charge! 3 1)
           (when (place-maybe? of) (set! optional? #t))
           (when (and p (release-plan-obligation p))
             ;; A foreign child's private ticket or slot stays hidden.
             (set! obligation
               (if (eq? (layout-def-lib (place-of of)) (layout-def-lib l))
                   (release-plan-obligation p)
                   (op-name f))))
           (set! cost (min 4 (+ cost 1 (if p (release-plan-cost p) 0))))
           (set! depth (max depth (+ 1 (if p (release-plan-depth p) 0))))
           #t)]
        [else #f])))
  (let* ([links (filter link? (hashtable-ref *layout-ops* l '()))]
         ;; A quote separates Schwa forms, even inside a name.
         [f (and (not obligation) (= cost 4) (<= depth 128)
                 (make-fn* (sym "release'" (layout-def-name l))
                           (list (list 'p 'own l)) #f '((free! p)) #f #f))])
    (when obligation
      (when (and (package-of l) (not (consumer-of l))) (bad-package))
      (when optional? (bad-linear)))
    (when f (def! (fn-name f) f))
    (hashtable-set! *composites* l
                    (make-release-plan links cost depth f obligation))))

(define (checked-name! name)
  (when (memq name '(checked no-checks slice-prefix slice-len slice-sub
                     slice-at slice-at? each each-view ^ if-some is?
                     case-is wrap unwrap effects with-frame with-saved
                     frame-zeroed new new-owned split-owned with-cleanup
                     free! pack unpack unpack-owned call @mut @own @own? borrow
                     exists fn allocation-size
                     vec-of with-view with-view! vec-count vec-reserve!
                     vec-try-reserve! vec-append-one! vec-pop! vec-clear!))
    (schwa-error "S4000: reserved checked operation ~a" name)))

;; Only libraries share opaque places. Linear handle signatures stay
;; private to the library implementing their protocol.
(define (checked-public? f host?)
  (define (allowed? t) (not (or (and host? (place? t)) (nominal? t))))
  (and (allowed? (fn-result f))
       (for-all (lambda (p) (allowed? (cdr p))) (fn-params f))))

(define (checked-definition! form inline?)
  (define library? (not (lib-module? *lib*)))
  (define (numeric? t) (memq t '(i32 i64 f32 f64)))
  ;; checked-fields validates all prefix fields and their concrete
  ;; extensions. Ordinary library layouts still cannot inherit.
  (define (private-field? f)
    (and (list? f) (= (length f) 2)
         (not (memq (car f) '(sub exists)))
         (or (numeric? (cadr f)) (linear-field? (cadr f)))))
  (define (outside)
    (schwa-error "S4000: definition outside the checked subset"))
  (unless (and (pair? form) (list? form)) (outside))
  (unless (or (not library?) (memq (car form) '(func macro var))
              (and (eq? (car form) 'handle) (= (length form) 4))
              (and (eq? (car form) 'layout) (>= (length form) 3)))
    (schwa-error "S4000: unsupported checked library definition"))
  ;; Reserve checked operations at the declaration, before resolving
  ;; calls, tail calls or macro uses. Locals remain independent.
  (when (pair? (cdr form))
    (let* ([head (cadr form)] [name (if (pair? head) (car head) head)])
      (checked-name! name)))
  (when (and (memq (car form) '(buffer data)) (>= (length form) 3))
    (check-storage! (caddr form)))
  (case (car form)
    [(var)
     (unless (and library? (= (length form) 4)
                  (numeric? (caddr form)) (real? (cadddr form))
                  (or (memq (caddr form) '(f32 f64))
                      (and (integer? (cadddr form)) (exact? (cadddr form)))))
       (outside))]
    [(buffer)
     (unless (and (= (length form) 4)
                  (integer? (cadddr form)) (exact? (cadddr form)))
       (schwa-error "S4000: checked needs a literal buffer count"))]
    [(layout)
     (when (and library? (not (clause? (caddr form) 'exists))
                (not (clause? (caddr form) 'sub))
                (not (for-all private-field? (cddr form))))
       (schwa-error "S4000: expected scalar, linear handle or owned child"))
     (unless (and (pair? (cdr form)) (symbol? (cadr form))
                  (for-all
                   (lambda (field)
                     (when (clause? field 'exists)
                       (unless (and (list? field) (= (length field) 2)
                                    (symbol? (cadr field))
                                    (not (memq (cadr field)
                                               '(i32 i64 f32 f64))))
                         (bad-package)))
                     (when (and (pair? field) (pair? (cdr field))
                                (not (clause? field 'exists))
                                (loan-field? (cadr field)))
                       (bad-linear))
                     (when (and (pair? field) (pair? (cdr field))
                                (or (slice-mode (cadr field))
                                    (equal? (cadr field) '(mut (vec i32)))))
                       (schwa-error "S4000: a view cannot be stored"))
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
     (when (and (= (length form) 3) (token-type (caddr form)))
       (bad-linear))
     (unless (and (= (length form) 3) (checked-scalar? (caddr form)))
       (outside))]
    [(const)
     (when (and (= (length form) 3) (list? (caddr form))
                (= (length (caddr form)) 3)
                (named? (caaddr form) 'wrap)
                (token-type (cadr (caddr form))))
       (bad-linear))
     (unless (and (= (length form) 3) (pair? (caddr form))
                  (let ([v (caddr form)])
                    (or (memq (car v) '(offset-of function))
                        (and (eq? (car v) 'wrap)
                             (= (length v) 3)
                             (integer? (caddr v)) (exact? (caddr v))))))
       (outside))]
    [(tag)
     (unless (and (= (length form) 2) (pair? (cadr form))
                  (list? (cadr form))
                  (for-all (lambda (p)
                             (and (list? p) (= (length p) 2)
                                  (memq (cadr p) '(i32 i64 f32 f64))))
                           (cdadr form)))
       (schwa-error "S4000: operation outside the checked subset"))]
    [(func signature hook impl host-func)
     (unless (and (pair? (cdr form)) (pair? (cadr form))) (outside))
     (want-head form)
     (let* ([tail (cddr form)]
            [body (if (and (pair? tail) (eq? (car tail) '->)
                           (pair? (cdr tail)))
                      (cddr tail)
                      tail)]
            [view? (cond [inline? slice-mode]
                         [library? (lambda (x)
                                     (or (slice-mode x) (resource-param x)))]
                         [else view-mode])]
            [type? (if (or inline? (eq? (car form) 'host-func))
                       numeric?
                       (lambda (x)
                         (when (and (not (eq? (car form) 'func))
                                    (or (token-type x) (owned-layout x)))
                           (bad-linear))
                         (or (checked-type? x) (owned-layout x))))])
       (unless (and (not (and (pair? body) (clause? (car body) 'effects)
                              (pair? (cdr body)) (clause? (cadr body) 'any)))
                    (null? (anys-of tail))
                    (for-all (lambda (p)
                               (and (list? p) (= (length p) 2)
                                    (or (type? (cadr p))
                                        (and (eq? (car form) 'func)
                                             (view? (cadr p))))))
                             (cdadr form))
                    (or (null? tail) (not (eq? (car tail) '->))
                        (and (pair? (cdr tail))
                             (type? (cadr tail)))))
         (schwa-error "S4000: expected a checked value type")))]
    [(expose)
     (unless (and (= (length form) 3) (string? (cadr form))
                  (symbol? (caddr form))
                  (let ([f (lookup (caddr form))])
                    (and (fn? f) (eq? (fn-lib f) *lib*)
                         (checked-public? f #t))))
       (outside))]
    [(macro handle) (void)]
    [else (outside)]))

;; Positions count elements from the declaration, never bytes.
;; A pending step evaluates its operands before testing the new bound.
(define-record-type proof
  (fields root count bound offset index hit steps key mode))

;; Every view of a vector captures its own base, but all those views
;; borrow the same owner. Only the latter identifies competing paths.
(define-record-type vector-source
  (fields owner base (mutable address) (mutable length)))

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
      [(eq? mode 'frame) (ex-frame-scope code vars hint #f)]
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

(define-record-type resource (fields type code mode))
;; Keep the same private address and live obligation. Only a direct
;; free! operand can open this wrapper. It grants no access to fields.
(define-record-type storage (fields obligation))
;; A projection is an unbound loan. The enclosing call, let or if-some
;; selects its permissions and pins the root for exactly its lifetime.
(define-record-type projection (fields root maybe?))
(define-record-type lent (fields value write?))

(define (checked-body forms params)
  (define home (base-lib))
  (define slices (and *cur-fn* (fn-views *cur-fn*)))
  (define asserted? #f)
  ;; Only declared bounds survive an edit to a callee's body.
  ;; Count each operand and each acquisition in its own scope.
  (define hazards 0)
  (define (hazard!) (set! hazards (+ hazards 1)))
  (define (call-hazard! d)
    (let ([bound (effects-of d)])
      (when (or (not bound) (assq 'throw bound) (assq 'host bound))
        (hazard!))))
  (define formals '())
  (define (formal v)
    (let ([p (assq v formals)]) (and p (cdr p))))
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
  (define (private name) (private-in name home))
  (define (runtime name)
    (private-in name (hashtable-ref *libs* '(meta checked-runtime) #f)))
  (define (owner? v) (and (proof? v) (eq? (proof-mode v) 'vector)))
  (define (scoped? v)
    (and (proof? v) (or (layout-def? (proof-mode v)) (owner? v))))
  (define (loaned? vars)
    (exists (lambda (b) (and (proof? (cdr b)) (not (scoped? (cdr b)))))
            vars))
  (define (lifetime)
    (schwa-error "S6002: invalid use of a frame region or scoped value"))
  (define (outside)
    (schwa-error "S4000: operation outside the checked subset"))
  ;; The lexical chain is also the stack of outstanding loans. Look
  ;; back to the actual binder, even if a later name shadows it. An
  ;; exclusive loan suspends all earlier paths. Even a shared child
  ;; suspends its exclusive parent for the lifetime of the reborrow.
  (define (conflict why)
    (schwa-error "S6001: ~a" why))
  (define (owner p)
    (let ([r (proof-root p)])
      (if (vector-source? r) (vector-source-owner r) r)))
  (define (loan-stack vars)
    (fold-left
     (lambda (xs b)
       (let ([p (cdr b)])
         (cond
           [(resource? p)
            (if (memq (resource-mode p)
                      '(auto read-loan write-loan open-read open-write))
                (cons '(#f . borrowed) xs) xs)]
           [(proof? p)
            (let ([k (owner p)])
              (cons (cons (and (konst? k) (konst-name k)) (proof-mode p))
                    xs))]
           [(memq p '(region allocated)) (cons '(#f . frame) xs)]
           [else xs])))
     (if (or pending (pair? live)) '((#f . pending)) '()) vars))
  (define (access! root mode vars stop)
    (let scan ([rest vars])
      (unless (null? rest)
        (let ([other (cdar rest)])
          (unless (eq? stop other)
            (when (and (proof? other) (not (scoped? other))
                       (eq? root (owner other))
                       (or (eq? mode 'exclusive)
                           (eq? (proof-mode other) 'exclusive)))
              (conflict "competing access to a borrowed buffer"))
            (scan (cdr rest)))))))
  (define (access p vars)
    (unless (scoped? p) (access! (owner p) (proof-mode p) vars p))
    p)
  (define (inherited p)
    (if (eq? 'root (proof-mode p)) 'shared (proof-mode p)))
  (define (borrow v mode vars)
    (let ([p (make-proof (proof-root v) (proof-count v) (proof-bound v)
                         (proof-offset v) (proof-index v) (proof-hit v) '()
                         (proof-key v) (or mode (inherited v)))])
      (when (eq? mode 'exclusive)
        (case (proof-mode v)
          [(root)
           (let ([k (owner v)])
             (when (konst? k)
               (effect! 'write (konst-name k) 'mut)))
           (access p vars)]
          [(exclusive) (void)]
          [else (conflict "a shared view cannot be borrowed for writing")]))
      p))
  ;; Bindings own their obligation. A temporary result is transferred to
  ;; the next consuming position before that position may publish it.
  ;; Every nonlocal transfer must also account for pending arguments.
  (define live '())
  (define pending #f)
  (define reachable? #t)
  (define targets '())
  (define frozen #f)
  (define result (and *cur-fn* (linear-result *cur-fn*)))
  (define (same? a b)
    (or (eq? a b)
        (and (= (length a) (length b)) (for-all eq? a b))))
  (define (linear-exit!)
    (when (or (pair? live) pending) (unspent))
    (set! reachable? #f))
  (define (jump! label)
    (let ([target (assq label targets)])
      (when (or pending (not (same? live (if target (cdr target) '()))))
        (bad-linear)))
    (set! reachable? #f))
  ;; Structured transfers across blocks, loops, matches and handlers
  ;; cannot change an outer obligation. A binding inside a scope may
  ;; still be created and completely consumed on that path.
  (define (steady k)
    (fluid-let ([frozen live] [reachable? #t])
      (let ([answer (k)])
        (unless (same? live frozen) (bad-linear))
        answer)))
  (define (resource-id x vars)
    (let ([b (and (id? x) (assq x vars))])
      (when (and b (storage? (cdr b))) (bad-linear))
      (and b (resource? (cdr b)) (cdr b))))
  ;; Each opening binds a fresh loan or a fresh linear receiver. Keep
  ;; the receiver itself (not just the layout) alongside every loaded
  ;; callback, even when it is saved under a local name.
  (define (opened? v)
    (and (resource? v)
         (memq (resource-mode v) '(open-read open-write open-own))))
  (define (obligated? v) (memq (resource-mode v) '(own open-own)))
  (define (callback? v)
    (and (resource? v) (eq? 'slot (resource-mode v))))
  ;; A macro can name private declarations. The caller still needs
  ;; authority over their representation, even for an unused opening.
  (define (local-prefix? t)
    (and (package-prefix? t) (eq? (layout-def-lib t) home)))
  (define (pack x vars)
    (unless (= (length x) 3) (bad-package))
    (let* ([l (layout-named (cadr x))] [v (value (caddr x) vars)]
           [t (cond [(proof? v) (proof-mode v)]
                    [(resource? v) (resource-type v)]
                    [else #f])])
      (unless (and (local-prefix? l) (eq? (layout-base t) l))
        (bad-package))
      (cond
        ;; Hiding a loan preserves the caller's scope and initializer.
        [(loan-only? l)
         (cond
           [(proof? v) (scoped l (base v) (proof-steps v))]
           [(eq? (resource-mode v) 'read-loan)
            (check-use! v vars #f)
            (scoped l (resource-code v) '())]
           [else (bad-package)])]
        [(and (resource? v)
              (memq (resource-mode v) '(own fresh constructed auto)))
         (let ([taken (take! v vars)])
           (make-resource l (resource-code taken) (resource-mode taken)))]
        [else (bad-package)])))
  (define (unpack x vars own?)
    (unless (and (>= (length x) 3) (list? (cadr x))
                 (= (length (cadr x)) 2) (id? (caadr x)))
      (bad-package))
    (let* ([arg (cadadr x)] [b (and (id? arg) (assq arg vars))]
           [v (if (and b (scoped? (cdr b)))
                  (make-resource (proof-mode (cdr b)) (base (cdr b)) 'read-loan)
                  (resource-id arg vars))]
           [t (and v (resource-type v))])
      (unless (and (local-prefix? t) (not (opened? v))) (bad-package))
      (when (and own? (not (consumer-of t))) (bad-package))
      (let* ([write? (not (eq? 'read-loan (resource-mode v)))]
             [outer (if own? (begin (take! v vars) vars) (lend v write? vars))]
             [id (private (id-name (caadr x)))]
             [mode (cond [own? 'open-own] [write? 'open-write]
                         [else 'open-read])]
             [p (bind t id mode)]
             [forms (body (cddr x) (cons (cons (caadr x) p) outer))])
        (when (memq p live) (unspent))
        `(let ([,id ,(resource-code v)]) ,@forms))))
  (define (invoke x vars)
    (define outer-pending pending)
    (unless (pair? (cdr x)) (bad-package))
    (let ([v (value (cadr x) vars)])
      (unless (callback? v) (bad-package))
      (let* ([sig (car (resource-type v))] [p (cdr (resource-type v))]
             [modes (slot-modes sig)])
        (define (operands modes args vars)
          (cond
            [(null? modes)
             (set! pending outer-pending)
             (effect-call! sig '() (loan-stack vars))
             '()]
            [(car modes)
             (unless (eq? p (value (car args) vars))
               (schwa-error
                "S6006: use the receiver from the same unpack as the callback"))
             (let ([scope
                    (if (eq? (car modes) 'own)
                        (begin
                          (unless (eq? (resource-mode p) 'open-own)
                            (schwa-error
                             "S6005: use unpack-owned for a consuming slot"))
                          (consume! p vars)
                          (set! pending #t)
                          vars)
                        (lend p (eq? (car modes) 'write-loan) vars))])
               (cons (resource-code p)
                     (operands (cdr modes) (cdr args) scope)))]
            [else
             (let ([a (scalar (car args) vars)])
               (cons a (operands (cdr modes) (cdr args) vars)))]))
        (unless (= (length modes) (length (cddr x))) (bad-package))
        (call-hazard! sig)
        (cost 'call x
              (cons* 'call (private (sigdef-name sig)) (resource-code v)
                     (operands modes (cddr x) vars))))))
  (define (bind type id mode)
    (let ([v (make-resource type id mode)])
      (when (obligated? v) (set! live (cons v live)))
      v))
  (define (check-use! v vars write?)
    (when (or (and (obligated? v) (not (memq v live)))
              (and write? (memq (resource-mode v) '(read-loan open-read)))
              (exists (lambda (b)
                        (and (lent? (cdr b)) (eq? (lent-value (cdr b)) v)
                             (or write? (lent-write? (cdr b)))))
                      vars))
      (bad-linear)))
  (define (projected? v)
    (and (resource? v) (projection? (resource-mode v))))
  (define (projected-root v maybe?)
    (let ([p (resource-mode v)])
      (unless (eq? (projection-maybe? p) maybe?) (bad-linear))
      (projection-root p)))
  (define (writable? p)
    (not (memq (resource-mode p) '(read-loan open-read))))
  (define (lend v write? vars)
    (check-use! v vars write?)
    (cons (cons #f (make-lent v write?)) vars))
  (define (consume! v vars)
    (when (and frozen (memq v frozen)) (bad-linear))
    (check-use! v vars #t)
    (set! live (remq v live)))
  (define (take! v vars)
    (unless (resource? v) (bad-linear))
    (case (resource-mode v)
      [(open-read open-write open-own slot) (bad-package)]
      [(fresh constructed) v]
      [(own)
       (consume! v vars)
       (make-resource (resource-type v) (resource-code v) 'fresh)]
      [else
       (schwa-error "S6005: cannot consume a borrowed or scoped value")]))
  (define (take-as! v vars t)
    (unless (and (resource? v) (eq? (resource-type v) t)) (bad-linear))
    (resource-code (take! v vars)))
  ;; Preserve a result type while building surrounding let or begin
  ;; forms. Ordinary scalar positions never erase an obligation.
  (define (carry v k)
    (if (resource? v)
        (make-resource (resource-type v) (k (resource-code v)) 'fresh)
        (k v)))
  (define (sequence xs vars)
    (cond
      [(null? xs) '()]
      [(null? (cdr xs))
       (let ([v (value (car xs) vars)])
         (carry (if (resource? v) (take! v vars) (ordinary v)) list))]
      [else
       (let ([first (scalar (car xs) vars)])
         (carry (sequence (cdr xs) vars)
                (lambda (tail) (cons first tail))))]))
  (define (returned xs)
    (cond
      [(resource? xs)
       (unless (eq? (resource-type xs) result) (bad-linear))
       (resource-code xs)]
      [(and result reachable?) (bad-linear)]
      [else xs]))
  ;; Check each arm with the same entry state. Ignore terminating arms
  ;; at a join. A missing else falls through with the entry state.
  (define (choose x vars)
    (unless (memv (length x) '(3 4)) (outside))
    (let* ([test (scalar (cadr x) vars)]
           [start live] [entry? reachable?]
           [seen? #f] [after #f] [type #f])
      (define (arm a)
        (set! live start)
        ;; Always check the nested join, even in unreachable source.
        (set! reachable? #t)
        (let ([v
               (cond
                 [(not a) 0]
                 [(and (pair? a) (id? (car a))
                       (memq (id-name (car a)) '(then else)))
                  (carry (sequence (cdr a) vars)
                         (lambda (xs) (cons (car a) xs)))]
                 [else
                  (let ([v (value a vars)])
                    (if (resource? v) (take! v vars) (ordinary v)))])])
          (when reachable?
            (let ([t (and (resource? v) (resource-type v))])
              (when (and seen? (not (same? live after)))
                (schwa-error "S6005: branches leave different owners"))
              (when (and seen? (not (eq? t type))) (bad-linear))
              (set! seen? #t)
              (set! after live)
              (set! type t)))
          (if (resource? v) (resource-code v) v)))
      (let* ([branches (map arm (cddr x))]
             [code (cons* (car x) test branches)])
        (when (< (length branches) 2) (arm #f))
        (set! reachable? (and entry? seen?))
        (when seen? (set! live after))
        (if type (make-resource type code 'fresh) code))))
  (define (ordinary v)
    (when (or (opened? v) (callback? v)) (bad-package))
    (when (resource? v) (bad-linear))
    (when (scoped? v) (lifetime))
    (when (proof? v)
      (schwa-error "S4000: checked code needs a scalar value"))
    v)
  (define (scalar x vars) (ordinary (value x vars)))
  (define (body xs vars)
    (map (lambda (x) (scalar x vars)) xs))
  (define (view x vars)
    (let ([v (value x vars)])
      (when (scoped? v) (lifetime))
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
  (define (extent p)
    (let ([r (proof-root p)])
      (when (and (vector-source? r) (eq? r (proof-key p)))
        (vector-source-length-set! r #t))
      (proof-count p)))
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
          (when (pair? tests) (extent v))
          (make-proof
           (proof-root v) n (if (integer? n) n bound)
           (if shift? (plus offset a) offset) #f #f
           (step v (append as ns)
                 (if (pair? tests)
                     (cons (cost 'guard x (car tests)) (cdr tests))
                     tests))
           (gensym) (proof-mode v))))))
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
      (when (and test? (not maybe?)) (extent v))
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
                  key (proof-mode v))))
  (define (element v i)
    (make-proof (proof-root v) (proof-count v) (proof-bound v)
                (proof-offset v) i #f '() (proof-key v) (inherited v)))
  (define (match-element x vars)
    (unless (and (memv (length x) '(3 4)) (list? (cadr x))
                 (= (length (cadr x)) 2) (id? (caadr x)))
      (outside))
    (let ([v (value (cadadr x) vars)])
      (cond
        [(projected? v)
         (let* ([p (projected-root v #t)] [write? (writable? p)]
                [id (private 'child)]
                [mode (if write? 'write-loan 'read-loan)]
                [q (bind (resource-type v) id mode)]
                [inner (cons (cons (caadr x) q) (lend p write? vars))])
           (cons* (car x) (list id (resource-code v)) (branch (caddr x) inner)
                  (map (lambda (b) (branch b vars)) (cdddr x))))]
        [(resource? v) (bad-linear)]
        [(not (proof? v))
         (let ([inner (cons (cons (caadr x) 'scalar) vars)])
           (cons* (car x) (list (caadr x) v) (branch (caddr x) inner)
                  (map (lambda (b) (branch b vars)) (cdddr x))))]
        [(proof-hit v) (match-hit x vars v)]
        [else (outside)])))
  (define (match-hit x vars v)
      (when (pair? (proof-hit v)) (extent v))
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
        (fluid-let ([reachable? #t]) (cons head (body (cdr c) scope)))))
    (unless (pair? (cdr x)) (outside))
    (cons* (car x) (scalar (cadr x) vars) (map clause (cddr x))))
  (define (each x vars)
    (unless (and (pair? (cdr x)) (list? (cadr x)) (= (length (cadr x)) 2)
                 (id? (caadr x)))
      (outside))
    (let* ([v (view (cadadr x) vars)]
           [count (extent v)] [i (private 'index)]
           [more (private 'more)]
           [a (proof-offset v)]
           [limit (plus a count)]
           [end (if (and a (not (integer? limit))) (private 'end) limit)]
           [init (if a `(,i i32 ,a) `(,i ,(private 'i32)))]
           [p (make-proof (proof-root v) count (proof-bound v) #f i #f '()
                          (proof-key v) (inherited v))]
           [writes (cons loop-id '())]
           [inner (cons* (cons (caadr x) p) writes vars)]
           [bs (if (eq? end limit) (list init)
                   (list init `(,end i32 (+ ,i ,count))))]
           ;; Use each's prelude labels, erased if never targeted.
           [e (ident-expn (car x))]
           [turn `(loop ,more
                    (block ,(expn-ident e 'continue) ,@(body (cddr x) inner))
                    (br_if ,more (<u (local.tee ,i (+ ,i 1)) ,end)))]
           [loop (if (null? (cdr writes)) turn
                     (note 'loop x turn (cdr writes) #f))]
           [walk `(block ,(expn-ident e 'break) ,loop)])
      (car (capture v (list `(let ,bs (if ,count (then ,walk))))))))
  (define (base p)
    (let ([root (proof-root p)])
      (cond [(konst? root) (private (konst-name root))]
            [(vector-source? root)
             (vector-source-address-set! root #t)
             (vector-source-base root)]
            [else root])))
  (define (at p offset)
    (if offset `(+ ,(base p) ,offset) (base p)))
  ;; An immediate store reserves the checked address before the RHS.
  ;; The exclusive view stays live, so a nested store is fine but a
  ;; resize is not. A named element keeps its own lexical loan.
  (define (access-one x vars store)
    (unless (= (length x) 2) (outside))
    (let ([p (value (cadr x) vars)])
      (unless (and (proof? p) (proof-index p) (not (proof-hit p)))
        (schwa-error "S4000: checked access needs a proven element"))
      (when (and store (not (eq? (proof-mode p) 'exclusive)))
        (conflict "a shared element is read-only"))
      (effect! (if store 'write 'read) #f (if store 'set! '^))
      (let* ([i (proof-index p)]
             [miss? (eq? i 'none)]
             [offset (and (not miss?) (plus (proof-offset p) i))]
             [code (cond
                     [store `(i32.store ,(at p offset)
                                       ,(scalar (caddr store) vars))]
                     [miss? '(i32 0)]
                     [else `(i32.load ,(at p offset))])])
        (car (capture p (list code))))))
  ;; One source argument may give two ABI words. Keep both inside a
  ;; single capture, exactly where this operand is evaluated. Only the
  ;; compile-time loan survives while checking subsequent arguments.
  (define (call x vars f)
    (define outer-pending pending)
    (define first-view #f)
    (define (operands ps args vars i mapping)
      (cond
        [(null? ps)
         ;; Pending transfers from this call now belong to the callee.
         (set! pending outer-pending)
         (effect-call! f mapping (loan-stack vars))
         '()]
        [(and (resource-param? (cdar ps)) (eq? (cadar ps) 'own))
         (let ([arg (take-as! (value (car args) vars) vars (caddar ps))])
           (set! pending #t)
           (cons arg (operands (cdr ps) (cdr args) vars (+ i 1) mapping)))]
        [(resource-param? (cdar ps))
         (let* ([a (car args)] [t (cdar ps)] [v (value a vars)]
                [write? (eq? (car t) 'write-loan)])
           (define (next arg scope)
             (cons arg (operands (cdr ps) (cdr args) scope (+ i 1) mapping)))
           (cond
             ;; Immutable frame objects already live through the call.
             ;; Keep a direct construction at its argument position.
             [(and (proof? v) (eq? (proof-mode v) (cadr t)) (not write?))
              (next (car (capture v (list (base v)))) vars)]
             [else
              (unless (and (resource? v) (or (id? a) (projected? v)))
                (bad-linear))
              (when (opened? v) (bad-package))
              (unless (eq? (resource-type v) (cadr t)) (bad-linear))
              (next (resource-code v)
                    (lend (if (projected? v) (projected-root v #f) v)
                          write? vars))]))]
        [(eq? (cdar ps) 'owner)
         (let* ([v (vector-operand (car args) vars 'exclusive #t)]
                [loan (make-proof v #f 0 #f #f #f '() v 'exclusive)])
           (cons v
                 (operands (cdr ps) (cdr args) (cons (cons #f loan) vars)
                           (+ i 1) (cons (cons i (formal v)) mapping))))]
        [(slice-param? (car ps))
         (let* ([v (view (car args) vars)]
                [p (borrow v (cdar ps) vars)]
                [pair `(values ,(at p (proof-offset p)) ,(extent p))])
           ;; Hoist only the first capture. Its arguments can now
           ;; borrow both ABI words without reordering other effects.
           (let ([first? (and (= i 0) (inline? f))])
             (when first? (set! first-view v))
             (cons (if first? pair (car (capture v (list pair))))
                   (operands (cdr ps) (cdr args) (cons (cons #f p) vars)
                             (+ i 1) mapping))))]
        [else
         (let ([arg (scalar (car args) vars)])
           (cons arg (operands (cdr ps) (cdr args) vars (+ i 1) mapping)))]))
    (call-hazard! f)
    (let* ([ps (and (fn? f) (fn-views f))]
           [args (cond
                   [ps
                    (unless (= (length (cdr x)) (length ps)) (outside))
                    (operands ps (cdr x) vars 0 '())]
                   [else
                    (let ([args (body (cdr x) vars)])
                      (effect-call! f '() (loan-stack vars))
                      args)])]
           [call (cost 'call x (cons (car x) args))]
           [code (if first-view (car (capture first-view (list call))) call)]
           [type (and (fn? f) (linear-result f))])
      (if type (make-resource type code 'fresh) code)))
  ;; Keep scalar bindings flat. Views and elements live only here, in a
  ;; lexical environment keyed by the same identifiers as the expander.
  ;; A direct constructor already has a private local for its stores.
  ;; Extend that let around the continuation instead of copying the word.
  (define (introduce v k)
    (let* ([code (resource-code v)]
           [ctor? (eq? (resource-mode v) 'constructed)]
           [bs (if ctor? (cadr code) (list (list (private 'owned) code)))]
           [writes (if ctor? (list-head (cddr code) (- (length code) 3))
                       '())])
      (carry (k (caar bs))
             (lambda (body) (list (cons* 'let bs (append writes body)))))))
  (define (bindings x vars)
    (define (wrap bs forms)
      (if (null? bs) forms
          (carry forms (lambda (body) (list `(let ,(reverse bs) ,@body))))))
    (unless (and (pair? (cdr x)) (list? (cadr x))) (outside))
    (let next ([rest (cadr x)] [vars vars] [bs '()] [depth 0])
      (when (> depth 200) (limit-hit "view depth" 200))
      (cond
        [(null? rest)
         (wrap bs (sequence (cddr x) vars))]
        [else
         (let ([b (car rest)])
           (unless (and (list? b) (<= 2 (length b) 3) (id? (car b)))
             (outside))
           (let* ([name (car b)] [a (cadr b)] [typed? (pair? (cddr b))]
                  [mode (and typed? (slice-mode a))]
                  [t (and typed? (or (owned-layout a) (token-type a)))]
                  [bare? (and (not typed?) (checked-scalar? a)
                              (not (assq a vars)))]
                  [init (cond
                          [t (value (caddr b) vars)]
                          [mode (view (caddr b) vars)]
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
               [(projected? init)
                (when typed? (bad-linear))
                (let* ([p (projected-root init #f)] [write? (writable? p)]
                       [id (private 'child)]
                       [mode (if write? 'write-loan 'read-loan)]
                       [q (bind (resource-type init) id mode)])
                  (next (cdr rest) (cons (cons name q) (lend p write? vars))
                        (cons (list id (resource-code init)) bs) depth))]
               [(callback? init)
                (when typed? (bad-package))
                (let ([id (private (id-name name))])
                  (go (make-resource (resource-type init) id 'slot)
                      (cons (list id (resource-code init)) bs)))]
               [(or t (resource? init))
                (let* ([v (take! init vars)] [type (resource-type v)])
                  (define (bound id bs)
                    (let* ([local (bind type id 'own)] [made (go local bs)])
                      (when (memq local live) (unspent))
                      made))
                  (when (and t (not (eq? t type))) (bad-linear))
                  (if (eq? (resource-mode v) 'constructed)
                      (wrap bs (introduce v (lambda (id) (bound id '()))))
                      (let ([id (private 'linear)])
                        (bound id (cons (list id (resource-code v)) bs)))))]
               [(and bare? (token-type a)) (bad-linear)]
               [(proof? init)
                (let ([saved (borrow init mode vars)])
                  (if (null? (proof-steps init))
                      (go saved bs)
                      (wrap bs (carry (go saved '())
                                (lambda (xs) (capture init xs))))))]
               [else
                (go 'scalar (cons (if typed? (list name a init)
                                     (list name init))
                                  bs))])))])))
  (define (branch x vars)
    (fluid-let ([reachable? #t])
      (if (and (pair? x) (id? (car x))
               (memq (id-name (car x)) '(then else)))
          (cons (car x) (body (cdr x) vars))
          (scalar x vars))))
  ;; Only a direct comparison against the length of a named view
  ;; certifies the current index. Neither operand can write it.
  (define (comparison x vars op code)
    (let* ([forward? (memq op '(<u >=u))]
           [id (if forward? (cadr x) (caddr x))]
           [len (if forward? (caddr x) (cadr x))]
           [v (and (id? id) (pair? len) (pair? (cdr len)) (id? (cadr len))
                   (cond
                     [(named? (car len) 'slice-len) (view (cadr len) vars)]
                     [(named? (car len) 'vec-count)
                      (whole-view vars
                        (vector-operand (cadr len) vars 'shared #f))]
                     [else #f]))])
      (if v
          (note (if (memq op '(<u >u)) '<u '>=u) x code id (proof-key v))
          code)))
  ;; Only the top frame can allocate. Consequently a scoped object
  ;; used as a field was allocated here or in an enclosing frame.
  (define (top-region vars)
    (find (lambda (b) (memq (cdr b) '(region allocated))) vars))
  (define (check-region! name vars)
    (let ([found (and (id? name) (assq name vars))])
      (unless (and found (eq? found (top-region vars))) (lifetime))
      (set-cdr! found 'allocated)
      found))
  (define (region x vars)
    (unless (and (pair? (cdr x)) (pair? (cddr x)) (list? (cadr x))
                 (= (length (cadr x)) 1) (id? (caadr x)))
      (outside))
    ;; Only allocations naming this binder can change its mark.
    (effect! 'frame #f 'with-frame)
    (let* ([r (cons (caadr x) 'region)] [before hazards]
           [forms (body (cddr x) (cons r vars))])
      (if (eq? (cdr r) 'region)
          (cons 'begin forms)
          (let* ([mark (private 'mark)]
                 [restore (list (runtime 'region-restore!) mark)]
                 [scope (cons* 'frame-scope restore forms)])
            `(let ([,mark (,(runtime 'region-mark))])
               ,(if (= before hazards) (note 'frame x scope #f #f)
                    scope))))))
  (define (with-saved x vars)
    (let-values ([(bindings restore) (saved-state x vars)])
      (let* ([before hazards] [forms (sequence (cddr x) vars)])
        (carry forms
          (lambda (code)
            (let ([scope (cons* 'frame-scope restore code)])
              `(let ,bindings ,(if (= before hazards)
                                  (note 'frame x scope #f #f) scope))))))))
  (define (zeroed x vars)
    (unless (and (= (length x) 4) (named? (caddr x) 'i32)) (outside))
    (check-region! (cadr x) vars)
    (let-values ([(n bs) (snap (cadddr x) vars)])
      ;; A statically excessive request still traps in the allocator.
      ;; It supplies no compile-time proof for a subsequent lookup.
      (when (and (integer? n) (not (<= 0 n 16384)))
        (let ([k (private 'index)])
          (set! bs (list (list k 'i32 n)))
          (set! n k)))
      (let* ([p (private 'base)]
             [alloc (cost 'call x (list (runtime 'region-words) n))]
             [take `(let ([,p ,alloc]))])
        (make-proof p n (if (integer? n) n 16384) #f #f #f
                    (if (null? bs) (list take) (list take (list 'let bs)))
                    p 'exclusive))))
  ;; Only the header is stable across growth. Retain its allocating
  ;; region on every alias so reserve cannot leave a younger base in it.
  (define (new-owner x vars)
    (unless (and (= (length x) 3) (named? (caddr x) 'i32)) (outside))
    (let* ([r (check-region! (cadr x) vars)]
           [v (private 'vector)]
           [make (cost 'call x (list (runtime 'vector-make)))])
      (make-proof v #f 0 #f #f #f (list `(let ([,v ,make]))) r 'vector)))
  (define (vector-operand id vars mode grows?)
    (let ([b (and (id? id) (assq id vars))])
      (unless (and b (owner? (cdr b))) (outside))
      (let* ([p (cdr b)] [v (proof-root p)])
        (access! v mode vars #f)
        (when (and grows? (not (eq? (proof-key p) (top-region vars))))
          (lifetime))
        v)))
  (define (whole-view vars v)
    (let scan ([vars vars])
      (and (pair? vars)
           (let ([p (cdar vars)])
             (if (and (proof? p) (eq? (owner p) v)
                      (eq? (proof-root p) (proof-key p)))
                 p
                 (scan (cdr vars)))))))
  (define (vector-view x vars mode)
    (unless (and (pair? (cdr x)) (list? (cadr x))
                 (= (length (cadr x)) 2) (id? (caadr x)))
      (outside))
    (let* ([v (vector-operand (cadadr x) vars mode #f)]
           [base (private (id-name (cadadr x)))] [count (private 'count)]
           [s (make-vector-source v base #f #f)]
           [p (make-proof s count 8192 #f #f #f '() s mode)]
           [forms (body (cddr x) (cons (cons (caadr x) p) vars))])
      `(let (,@(if (vector-source-address s)
                   `([,base (,(runtime 'vector-base) ,v)]) '())
             ,@(if (vector-source-length s)
                   `([,count (,(runtime 'vector-length) ,v)]) '()))
         ,@forms)))
  (define (vector-op x vars name)
    (let* ([read? (eq? name 'vector-length)]
           [grows? (memq name '(vector-reserve! vector-try-reserve!
                                vector-append!))])
      (unless (= (length x) (if grows? 3 2)) (outside))
      (let* ([mode (if read? 'shared 'exclusive)]
             [v (vector-operand (cadr x) vars mode grows?)]
             [p (and read? (whole-view vars v))]
             [code (if p `(i32 ,(extent p))
                       (cons* (runtime name) v (body (cddr x) vars)))])
        (let ([op (id-name (car x))])
          (unless (eq? name 'vector-clear!) (effect! 'read #f op))
          (unless read?
            (effect! 'write #f op)
            (effect! (if grows? 'resize 'reset) (formal v) op))
          (when grows?
            (effect! 'alloc #f op)
            (effect! 'frame #f op)))
        (if (or read? (eq? name 'vector-clear!)) code (cost 'call x code)))))
  (define (scoped layout place steps)
    (make-proof place #f 0 #f #f #f steps place layout))
  ;; Use the static row planner's field resolution, completeness and
  ;; ordering rules. All writes finish before the object becomes usable.
  (define (owned-field? t)
    (or (memq t '(i32 i64 f32 f64))
        (and (nominal? t) (not (linear-handle? t)))))
  (define (construct x vars)
    (define owned? (named? (car x) 'new-owned))
    (define writes '())
    (define (plan! layout dest fields depth)
      (when (> depth 200) (limit-hit "row depth" 200))
      (before-seal! layout)
      (when (and (not owned?) (composite? layout)) (bad-linear))
      (let ([pkg (package-of layout)])
        (when pkg
          (when (or (eq? owned? (loan-only? layout))
                    (eq? layout (package-prefix pkg)))
            (bad-package))
          (let ([bytes (package-bytes pkg)])
            (when bytes
              (when (exists (lambda (f) (and (pair? f) (named? (car f) bytes)))
                            fields)
                (bad-package))
              (let ([size (list bytes (layout-def-size layout))])
                (set! fields (append fields (list size))))))))
      (when (or (sealed-tag layout) (pair? (layout-params layout))
                (zero? (layout-def-size layout)))
        (row-error layout "expected a fixed layout"))
      (check-fields!
       layout
       (map (lambda (pair)
              (if (and (pair? pair) (ident? (car pair)))
                  (cons (id-name (car pair)) (cdr pair)) pair))
            fields)
       (lambda (f name init)
         (define (unsupported)
           (row-error layout "unsupported field ~a" name))
         (let* ([slot (list (private (op-name f)) dest)]
                [of (place-of (field-place f))])
           (define (write! v)
             (set! writes (cons (list 'set! slot v) writes)))
           ;; Every candidate is checked against this concrete witness.
           (define (target x)
             (unless (and (list? x) (= (length x) 3)
                          (named? (car x) 'function)
                          (named? (cadr x) (sigdef-name of))
                          (eq? (slot-of (lookup (cadr x))) of)
                          (id? (caddr x)))
               (bad-package))
             (list 'function (private (op-name f)) (caddr x)))
           (when (and owned? (not (owned-field? of))
                      (not (composite? layout)))
             (bad-linear))
           (cond
             [(cdr (hashtable-ref *field-makers* f #f)) (unsupported)]
             [(layout-def? of)
              (unless (and (pair? init) (list? init) (named? (car init) 'row))
                (row-error of "expected row"))
              (plan! of slot (cdr init) (+ depth 1))]
             [(and (composite? layout) (or (linear-handle? of) (place? of)))
              ;; A stored ownership obligation moves from a named local.
              (unless (and owned? (id? init)) (bad-linear))
              (if (and (place? of) (place-maybe? of) (named? init 'none)
                       (not (assq init vars)) (not (lookup init)))
                  (write! 'none)
                  (begin
                    (unless (assq init vars) (bad-linear))
                    (write! (take-as! (value init vars) vars
                                      (if (place? of) (place-of of) of)))))]
             [(place? of)
              (unless (and (layout-def? (place-of of)) (not (place-maybe? of)))
                (unsupported))
              (let ([v (value init vars)])
                (when (resource? v) (bad-linear))
                (unless (and (scoped? v) (eq? (proof-mode v) (place-of of)))
                  (lifetime))
                (write! (car (capture v (list (base v))))))]
             [(slot-modes of)
              (write!
               (if (and (list? init) (= (length init) 4)
                        (named? (car init) 'select))
                   (let* ([a (target (cadr init))] [b (target (caddr init))])
                     (list 'select a b (scalar (cadddr init) vars)))
                   (target init)))]
             [(or (nominal? of) (memq of '(i32 i64 f32 f64)))
              (write! (scalar init vars))]
             [else (unsupported)])))))
    (unless (>= (length x) (if owned? 2 3)) (outside))
    (unless owned? (check-region! (cadr x) vars))
    (let* ([info (if owned? (cdr x) (cddr x))]
           [l (layout-named (car info))] [p (private 'object)])
      (unless (and l (eq? (def-lib l) home))
        (if owned? (bad-linear) (outside)))
      (fluid-let ([pending (or owned? pending)])
        (plan! l p (cdr info) 0))
      (let* ([size (layout-def-size l)]
             [op (runtime (if owned? 'owned-alloc 'region-object))]
             [alloc (cost 'call x (list op size))]
             [init `(let ([,p ((@ ,(car info)) ,alloc)]) ,@(reverse writes))])
        (if owned?
            (make-resource l (append init (list p)) 'constructed)
            (scoped l p (list init))))))
  ;; Consume one concrete record, snapshot the listed fields, and put
  ;; each linear part on the same live list as a manual let binding.
  (define (split-owned x vars)
    (unless (and (>= (length x) 4)
                 (list? (cadr x)) (= (length (cadr x)) 2)
                 (id? (caadr x)) (list? (caddr x)))
      (bad-linear))
    (let* ([v (take! (resource-id (cadadr x) vars) vars)]
           [l (resource-type v)] [id (resource-code v)]
           [plan (composite? l)] [seen (make-eq-hashtable)]
           [scope vars])
      ;; Binding identities, field operators and linear resources
      ;; have disjoint keys, even when the source spellings coincide.
      (define (own type code)
        (let ([p (bind type code 'own)])
          (hashtable-set! seen p #t)
          p))
      (define (name! name meaning)
        (when (hashtable-contains? seen name)
          (schwa-error "S6005: duplicate split binding ~a" (id-name name)))
        (hashtable-set! seen name #t)
        (set! scope (cons (cons name meaning) scope)))
      (define (load-field b)
        (expansion-charge! 3 1)
        (unless (and (list? b) (= (length b) 2) (for-all id? b))
          (bad-linear))
        (let* ([who (sym (layout-def-name l) "." (id-name (car b)))]
               [f (lib-ref home who)] [name (cadr b)]
               [slot (hashtable-ref *field-places* f #f)])
          (unless (and slot (eq? (car slot) l)
                       (not (hashtable-contains? seen f)))
            (schwa-error "S6005: unknown or repeated split field ~a" who))
          (hashtable-set! seen f #t)
          (let* ([of (place-of (cdr slot))]
                 [linear? (or (linear-handle? of)
                              (and (place? of) plan (not (place-maybe? of))))]
                 [local (if linear? (private 'part) name)])
            (when (slot-modes of) (bad-package))
            (when (or (cdr (hashtable-ref *field-makers* f #f))
                      (not (or linear? (owned-field? of))))
              (bad-linear))
            (name! name (if linear?
                            (own (if (place? of) (place-of of) of) local)
                            'scalar))
            (list local (list (private who) id)))))
      (unless (layout-def? l) (bad-linear))
      (unless (eq? (layout-def-lib l) home)
        (schwa-error "S6005: only the defining library can split this owner"))
      (when (and (package-of l)
                 (or (package-prefix? l) (not (consumer-of l))))
        (bad-package))
      (unless (and (not (sealed-tag l))
                   (or (not (layout-base l)) (consumer-of l)))
        (bad-linear))
      (name! (caadr x) (make-storage (own l id)))
      (let ([bs (map-in-order load-field (caddr x))])
        (when plan
          (for-each
           (lambda (f)
             (expansion-charge! 3 1)
             (unless (hashtable-contains? seen f)
               (schwa-error "S6005: missing linear field ~a" (op-name f))))
           (release-plan-links plan)))
        (unless (null? bs) (effect! 'read #f 'split-owned))
        (let ([forms (sequence (cdddr x) scope)])
          (when (exists (lambda (v) (hashtable-contains? seen v)) live)
            (unspent))
          (carry forms (lambda (code) `(,(private 'let) ,bs ,@code)))))))
  ;; Emit a shared body just once, at its own definition. The same
  ;; call is valid for explicit disposal and for a scope's restoration.
  (define (release t code)
    (let* ([plan (composite? t)] [f (release-helper plan)])
      (when (and plan (release-plan-obligation plan))
        (unless (eq? (layout-def-lib t) home)
          (schwa-error "S6005: cannot free ~a. Use a consuming procedure"
                       (layout-def-name t)))
        (schwa-error "S6005: cannot free ~a with outstanding ~a"
                     (layout-def-name t) (release-plan-obligation plan)))
      (when (and plan (> (release-plan-depth plan) 128))
        (limit-hit "inline depth" 128))
      (cond
        [(and f (not (eq? f *cur-fn*)))
         (effect-call! f '() '((#f . cleanup)))
         (list (private-in (fn-name f) (fn-lib f)) code)]
        [else (direct t code plan)])))
  (define (direct t code plan)
    (let* ([pkg (and (package-prefix? t) (package-of t))]
           [id (if (or (id? code) (not (or pkg plan))) code
                   (private 'release))]
           [size (if pkg
                     (list (private-in (sym (layout-def-name t) "."
                                            (package-bytes pkg))
                                       (layout-def-lib t)) id)
                     (layout-def-size t))]
           [free `(,(runtime 'owned-free!) (i32 ,id) ,size)])
      (define (child f)
        (expansion-charge! 2 1)
        (let* ([of (place-of (field-place f))]
               [p (private 'child)]
               [get (list (private-in (op-name f) (layout-def-lib t)) id)]
               [drop (release (place-of of) p)])
          (if (place-maybe? of)
              `(if-some (,p ,get) ,drop (nop))
              `(let ([,p ,get]) ,drop))))
      (let ([body (if plan
                      `(,(private 'begin)
                        ,@(map child (release-plan-links plan)) ,free)
                      free)])
        (if (eq? code id) body `(let ([,id ,code]) ,body)))))
  (define (dispose! v storage-only?)
    (let ([t (resource-type v)])
      (unless (layout-def? t) (bad-linear))
      (effect! 'release #f 'free!)
      (effect! 'write #f 'free!)
      (if storage-only?
          (direct t (resource-code v) #f)
          (begin
            ;; The public operation reads children or a dynamic extent,
            ;; whether the traversal is inlined or shared.
            (when (or (composite? t) (package-prefix? t))
              (effect! 'read #f 'free!))
            (release t (resource-code v))))))
  ;; The designated consumer receives this exact binding on every exit.
  ;; M6D verifies the edge, including the no-throw/no-host obligation.
  (define (cleanup p name vars)
    (let* ([f (and (id? name) (lookup name))]
           [ps (and (checked-fn? f) (fn-views f))]
           [t (and (pair? ps) (null? (cdr ps)) (cdar ps))])
      (unless (and (resource-param? t) (eq? (car t) 'own)
                   (eq? (resource-type p) (cadr t)) (not (fn-result f)))
        (unless (id? name) (bad-linear))
        (schwa-error "S6005: ~a must consume ~a and return no value"
                     (id-name name) (type-label (list 'own (resource-type p)))))
      (effect-call! f '() (cons '(#f . cleanup) (loan-stack vars)))
      (list (private-in (fn-name f) (fn-lib f)) (resource-code p))))
  (define (with-cleanup x vars)
    (unless (and (pair? (cdr x)) (pair? (cddr x)) (list? (cadr x))
                 (pair? (cadr x)))
      (bad-linear))
    (let next ([bs (cadr x)] [vars vars] [depth 0])
      (when (> depth 200) (limit-hit "cleanup depth" 200))
      (if (null? bs)
          (sequence (cddr x) vars)
          (let ([b (car bs)])
            (unless (and (list? b) (= (length b) 3) (id? (car b)))
              (bad-linear))
            (let ([v (take! (value (cadr b) vars) vars)])
              (introduce v
                (lambda (id)
                  (let* ([p (bind (resource-type v) id 'auto)]
                         [restore (if (named? (caddr b) 'free!)
                                      (dispose! p #f)
                                      (cleanup p (caddr b) vars))]
                         [before hazards]
                         [scope (cons (cons (car b) p) vars)]
                         [forms (next (cdr bs) scope (+ depth 1))])
                    (carry forms
                      (lambda (code)
                        (let ([rest (cons* 'frame-scope restore code)])
                          (list (if (= before hazards)
                                    (note 'frame x rest #f #f) rest)))))))))))))
  (define (local-field f)
    (let ([slot (hashtable-ref *field-places* f #f)])
      (when (and slot (not (eq? (layout-def-lib (car slot)) home)))
        (schwa-error "S4000: private layout"))
      slot))
  (define (write-field x vars head)
    (let* ([q (cadr x)]
           [f (and (list? q) (= (length q) 2) (id? (car q))
                   (lookup (car q)))]
           [slot (local-field f)]
           [pkg (and slot (package-of (car slot)))])
      (unless slot (outside))
      (when (and pkg (< (hashtable-ref *field-offsets* f #f)
                        (layout-def-size (package-prefix pkg))))
        (bad-package))
      (unless (and (not (cdr (hashtable-ref *field-makers* f #f)))
                   (owned-field? (place-of (cdr slot))))
        (bad-linear))
      (let* ([arg (cadr q)]
             [v (if (id? arg) (resource-id arg vars)
                    (let ([v (value arg vars)])
                      (unless (projected? v) (bad-linear))
                      v))]
             [p (if (projected? v) (projected-root v #f) v)])
        (unless (and v (eq? (car slot) (resource-type v))) (outside))
        (check-use! p vars #t)
        (unless (eq? head 'set!) (effect! 'read #f head))
        (effect! 'write #f head)
        ;; Permit reads through this path while preventing a move or
        ;; release before the store, even for nested destinations.
        (cons* (car x) (list (car q) (resource-code v))
               (body (cddr x) (lend p #f vars))))))
  (define (project x p vars layout of)
    (let ([root (if (projected? p) (projected-root p #f) p)]
          [code (list (car x) (resource-code p))])
      (check-use! root vars #f)
      (unless (eq? (resource-type p) layout)
        (if (opened? p) (bad-package) (outside)))
      (cond
        [(linear-handle? of)
         (make-resource of code (make-projection root #f))]
        [(and (composite? layout) (place? of))
         (make-resource (place-of of) code
                        (make-projection root (place-maybe? of)))]
        [(slot-modes of)
         (unless (opened? p) (bad-package))
         (make-resource (cons of p) code 'slot)]
        [(owned-field? of) code]
        [else (bad-linear)])))
  (define (read-field x vars f slot)
    (unless (and (= (length x) 2)
                 (not (cdr (hashtable-ref *field-makers* f #f))))
      (outside))
    (when (tag-field? f) (schwa-error "S5003: private tag field"))
    (let* ([layout (car slot)] [of (place-of (cdr slot))]
           [word? (or (assq of data-kinds) (nominal? of))]
           [arg (cadr x)])
      (cond
        [(resource-id arg vars) => (lambda (p) (project x p vars layout of))]
        [(sealed-tag layout)
         (unless word? (outside))
         (list (car x) (scalar arg vars))]
        [else
         (let-values ([(k lib) (if (id? arg) (resolve arg vars)
                                   (values #f #f))])
           (cond
             [(konst? k)
              (unless (and word? (eq? (konst-lib k) home)
                           (> (hashtable-ref *data-sizes* k 0) 0)
                           (eq? (hashtable-ref *konst-types* k #f)
                                (at-type layout #f)))
                (outside))
              (list (car x) (private (id-name arg)))]
             [else
              (let ([v (value arg vars)])
                (cond
                  [(projected? v) (project x v vars layout of)]
                  [(resource? v) (bad-linear)]
                  [(and (scoped? v) (eq? (proof-mode v) layout))
                   (when (slot-modes of) (bad-package))
                   (let ([code (list (car x) (base v))])
                     (cond
                       [word? (car (capture v (list code)))]
                       [(layout-def? of) (scoped of code (proof-steps v))]
                       [(and (place? of) (not (place-maybe? of))
                             (layout-def? (place-of of)))
                        (scoped (place-of of) code (proof-steps v))]
                       [else (outside)]))]
                  [else (outside)]))]))])))
  ;; Each explicit loop has the same write barrier as a view walk.
  ;; Its condition can depend on a value assigned by a later turn.
  (define (checked-loop x vars)
    (let* ([writes (cons loop-id '())]
           [code (cons* (car x) (cadr x)
                        (body (cddr x) (cons writes vars)))])
      (if (null? (cdr writes)) code (note 'loop x code (cdr writes) #f))))
  (define (checked-try x vars)
    (define (part c)
      (cond
        [(not (catch-clause? c)) (scalar c vars)]
        [(not (list? c)) (outside)]
        [(named? (car c) 'catch_all) (cons (car c) (body (cdr c) vars))]
        [else
         (unless (and (pair? (cdr c)) (pair? (cadr c))
                      (list? (cadr c)) (for-all id? (cadr c)))
           (outside))
         (let ([inner (fold-left
                       (lambda (scope id)
                         (if (named? id '_) scope
                             (cons (cons id 'scalar) scope)))
                       vars (cdadr c))])
           (cons* (car c) (cadr c) (body (cddr c) inner)))]))
    (cons (car x) (map (lambda (c)
                         (if (catch-clause? c)
                             (fluid-let ([reachable? #t]) (part c))
                             (part c)))
                       (cdr x))))
  (define (operation x vars)
    (unless (and (list? x) (id? (car x))) (outside))
    (let ([head (id-name (car x))])
      (case head
        [(new-owned) (effect! 'alloc #f head) (effect! 'write #f head)]
        [(frame-zeroed vec-of new)
         (effect! 'frame #f head) (effect! 'write #f head)]
        [(with-view with-view! case-is is?) (effect! 'read #f head)]
        [(throw rethrow) (hazard!) (effect! 'throw #f head)])
      (case head
        [(offset-of)
         (when (and (= (length x) 2) (id? (cadr x)))
           (local-field (lookup (cadr x))))
         x]
        [(function) x]
        [(with-frame) (region x vars)]
        [(with-saved) (with-saved x vars)]
        [(frame-zeroed) (zeroed x vars)]
        [(vec-of) (new-owner x vars)]
        [(with-view) (vector-view x vars 'shared)]
        [(with-view!) (vector-view x vars 'exclusive)]
        [(vec-count) (vector-op x vars 'vector-length)]
        [(vec-reserve!) (vector-op x vars 'vector-reserve!)]
        [(vec-try-reserve!) (vector-op x vars 'vector-try-reserve!)]
        [(vec-append-one!) (vector-op x vars 'vector-append!)]
        [(vec-pop!) (vector-op x vars 'vector-pop!)]
        [(vec-clear!) (vector-op x vars 'vector-clear!)]
        [(pack) (pack x vars)]
        [(unpack unpack-owned) (unpack x vars (eq? head 'unpack-owned))]
        [(call) (invoke x vars)]
        [(new new-owned) (construct x vars)]
        [(split-owned) (split-owned x vars)]
        [(free!)
         (unless (= (length x) 2) (bad-linear))
         (let* ([arg (cadr x)] [b (and (id? arg) (assq arg vars))]
                [mem? (and b (storage? (cdr b)))]
                [v (if mem? (storage-obligation (cdr b)) (value arg vars))])
           (when (scoped? v) (lifetime))
           (cost 'call x (dispose! (take! v vars) mem?)))]
        [(with-cleanup)
         (carry (with-cleanup x vars)
                (lambda (code) (cost 'call x (cons 'begin code))))]
        [(return)
         (let ([r (returned (sequence (cdr x) vars))])
           (linear-exit!)
           (cons (car x) r))]
        [(block loop br throw return_call)
         (unless (and (pair? (cdr x)) (id? (cadr x))) (outside))
         (case head
           [(loop block)
            (fluid-let ([targets (cons (cons (cadr x) live) targets)])
              (steady
               (lambda ()
                 (if (eq? head 'loop)
                     (checked-loop x vars)
                     (cons* (car x) (cadr x) (body (cddr x) vars))))))]
           [(return_call)
            (let ([f (lookup (cadr x))])
              (unless (checked-fn? f) (outside))
              (when (or result (linear-result f)
                        (exists (lambda (p) (resource-param? (cdr p)))
                                (or (fn-views f) '())))
                (bad-linear))
              (when (or (fn-views f) (loaned? vars)) (lifetime))
              (call-hazard! f)
              (let ([args (body (cddr x) vars)])
                (effect-call! f '() (loan-stack vars))
                (linear-exit!)
                (cost 'call x (cons* head (cadr x) args))))]
           [else
            (when (and (eq? head 'br) (> (length x) 3)) (outside))
            (let ([code (cons* (car x) (cadr x) (body (cddr x) vars))])
              (if (eq? head 'br) (jump! (cadr x)) (linear-exit!))
              code)])]
        [(break continue rethrow)
         (unless (null? (cdr x)) (outside))
         (if (eq? head 'rethrow) (linear-exit!) (jump! #f))
         x]
        [(try) (steady (lambda () (checked-try x vars)))]
        [(begin let)
         (carry (if (eq? head 'let) (bindings x vars)
                    (sequence (cdr x) vars))
                (lambda (code) (cons 'begin code)))]
        [(no-checks)
         (fluid-let ([asserted? #t]) (cons 'begin (body (cdr x) vars)))]
        [(if) (choose x vars)]
        [(and or)
         (cons (car x)
               (map (lambda (a) (steady (lambda () (scalar a vars))))
                    (cdr x)))]
        [(set! inc! dec! local.tee)
         (cond
           [(and (eq? head 'set!) (= (length x) 3) (pair? (cadr x))
                 (named? (caadr x) '^))
            (access-one (cadr x) vars x)]
           [(and (pair? (cdr x)) (pair? (cadr x))
                 (not (eq? head 'local.tee)))
            (write-field x vars head)]
           [(and (pair? (cdr x)) (resource-id (cadr x) vars)) (bad-linear)]
           [(and (eq? head 'set!) (= (length x) 3) (saved-global (cadr x) vars))
            => (lambda (g)
                 (global-effect! g head)
                 (list head (cadr x) (scalar (caddr x) vars)))]
           [else
            (unless (and (pair? (cdr x)) (id? (cadr x))
                         (let ([p (assq (cadr x) vars)])
                           (when (and p (memq (cdr p) '(region allocated)))
                             (lifetime))
                           (and p (eq? (cdr p) 'scalar))))
              (schwa-error
               "S4000: checked code permits only scalar locals here"))
            (mark-writes! vars (cadr x))
            (cons* head (cadr x) (body (cddr x) vars))])]
        [(slice-prefix slice-sub) (subview x vars (eq? head 'slice-sub))]
        [(slice-at slice-at?) (lookup-at x vars (eq? head 'slice-at?))]
        [(if-some) (steady (lambda () (match-element x vars)))]
        [(case-is) (steady (lambda () (match-kind x vars)))]
        [(is? wrap unwrap)
         (unless (and (= (length x) 3) (id? (cadr x)))
           (outside))
         (let ([t (token-type (cadr x))])
           (cond
             [(and t (eq? head 'wrap))
              (let ([code (list (car x) (cadr x) (scalar (caddr x) vars))])
                (make-resource t code 'fresh))]
             [(and t (eq? head 'unwrap))
              (list (car x) (cadr x) (take-as! (value (caddr x) vars) vars t))]
             [else (list (car x) (cadr x) (scalar (caddr x) vars))]))]
        [(slice-len)
         (unless (= (length x) 2) (outside))
         (let ([v (view (cadr x) vars)])
           (car (capture v (list `(i32 ,(extent v))))))]
        [(each)
         (let ([m (lookup (car x))])
           (unless (macro? m) (outside))
           (in-macro m
             (let ([out (macro-expand m x)])
               (unless (and (pair? out) (ident? (car out))
                            (eq? (id-name (car out)) 'each-view))
                 (outside))
               (steady (lambda () (each out vars))))))]
        [(^) (access-one x vars #f)]
        [else
         (let ([d (lookup (car x))])
           (cond
             [(local-field d)
              => (lambda (slot)
                   (effect! 'read #f head)
                   (read-field x vars d slot))]
             [(macro? d)
              (in-macro d (value (macro-expand d x) vars))]
             [(and (or (fn? d) (sigdef? d)) (def-lib d)
                   (lib-checked? (def-lib d)))
              (call x vars d)]
             [(or (memq head alike-ops)
                  (memq head '(begin drop return select nop unreachable
                               i32 i64 f32 f64 i64-u f32-u not and or
                               abs sqrt floor ceil trunc nearest)))
              (let ([code (cons (car x) (body (cdr x) vars))])
                (cond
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
           [(pair? d)
            (case (cdr d)
              [(region allocated) (lifetime)]
              [(scalar) x]
              [else
               (let ([v (cdr d)])
                 (when (storage? v) (bad-linear))
                 (when (and (resource? v) (obligated? v)
                            (not (memq v live)))
                   (schwa-error "S6005: linear value already consumed"))
                 (if (resource? v) v (access v vars)))])]
           [(and (not d) (named? x 'none)) x]
           [(and (gvar? d) (eq? d (saved-global x vars)))
            (global-effect! d 'read)
            x]
           [(and (konst? d) (eq? (konst-lib d) home))
            (let ([bytes (hashtable-ref *data-sizes* d #f)])
              (cond
                [(not bytes) x] ; a scalar constant
                [(and (> bytes 0)
                      (sealed-tag
                       (place-of (hashtable-ref *konst-types* d #f))))
                 (private (konst-name d))]
                [(eq? (hashtable-ref *konst-types* d #f) (at-type 'i32 #f))
                 (effect! 'read (konst-name d) (konst-name d))
                 (let ([n (quotient bytes 4)])
                   (access (make-proof d n n #f #f #f '() d 'root) vars))]
                [else (outside)]))]
           [else (outside)]))]
      [(pair? x)
       (fluid-let ([*cur-forms* (if (prelude-id? (car x)) *cur-forms*
                                   (cons x *cur-forms*))])
         (operation x vars))]
      [else (outside)]))
  ;; A caller proves the supplied roots compatible with one another
  ;; and with every ambient access reachable from this function.
  (define (bindings-of ps abi i)
    (cond
      [(null? ps) '()]
      [(resource-param? (cdar ps))
       (let ([v (bind (caddar ps) (caar abi) (cadar ps))])
         (cons (cons (caar ps) v) (bindings-of (cdr ps) (cdr abi) (+ i 1))))]
      [(eq? (cdar ps) 'owner)
       (let ([v (make-proof (caar abi) #f 0 #f #f #f '() #f 'vector)])
         (set! formals (cons (cons (caar abi) i) formals))
         (cons (cons (caar ps) v) (bindings-of (cdr ps) (cdr abi) (+ i 1))))]
      [(slice-param? (car ps))
       (let* ([root (caar abi)] [count (caadr abi)]
              [v (make-proof root count #x1fffffff #f #f #f '()
                             root (cdar ps))])
         (cons (cons (caar ps) v) (bindings-of (cdr ps) (cddr abi) (+ i 1))))]
      [else
       (cons (cons (caar ps) 'scalar)
             (bindings-of (cdr ps) (cdr abi) (+ i 1)))]))
  (let* ([vars (bindings-of (or slices params) params 0)]
         [out (returned (sequence forms vars))])
    (when (pair? live) (unspent))
    out))
