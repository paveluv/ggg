;;; meta/library.ss — schwa's libraries: finding a library's file, and
;;; giving its code the names it imports.
;;;
;;; A file begins with its header, and the rest of the file is its
;;; definitions:
;;;
;;;   (library (ggg gfx)
;;;     (layer 20)
;;;     (import (ggg base) (ggg math))
;;;     (export fill-box draw-text paint ...))
;;;
;;; The library (ggg gfx) is the file ggg/gfx.schwa, from the tree's root,
;;; and a library's parts are libraries in the folder of its name:
;;; (ggg gfx text) would be ggg/gfx/text.schwa. Building a module starts
;;; from one library, an app's, and loads what it imports, each library
;;; once.
;;;
;;;   layer    a number (schwa.ss). Checked libraries default to 0.
;;;            A module's top file has no layer and is above them all.
;;;   import   each library named gives its exports. (only library name
;;;            ...) gives those names, and (except library name ...) the
;;;            others. Two imports may not give one name two meanings.
;;;   export   the names that other libraries see: the library's own, or
;;;            names it imports and hands on, as a kit does its parts'.
;;;            Only unchecked layouts also export their field names.
;;;
;;; A test may import (internals library): everything the library
;;; exports or defines, with leave to set its globals. So a library
;;; exports nothing for a test's sake.
;;;
;;; A file is read as data: nothing in it is Chez's to evaluate.

(define *libs* (make-hashtable equal-hash equal?))  ; name -> library

;; Returns the file of the library named, as (ggg gfx) -> ggg/gfx.schwa.
(define (library-path name)
  (let loop ([parts (map symbol->string name)] [path ""])
    (cond
      [(null? parts) (string-append path ".schwa")]
      [(string=? path "") (loop (cdr parts) (car parts))]
      [else (loop (cdr parts) (string-append path "/" (car parts)))])))

;; Returns the name of the library in the file at path.
(define (path->library-name path)
  (let ([stem (path-root path)])
    (let loop ([i 0] [from 0] [parts '()])
      (cond
        [(= i (string-length stem))
         (reverse (cons (string->symbol (substring stem from i)) parts))]
        [(char=? (string-ref stem i) #\/)
         (loop (+ i 1) (+ i 1)
               (cons (string->symbol (substring stem from i)) parts))]
        [else (loop (+ i 1) from parts)]))))

;;; ---------------------------------------------------------------- importing

;; Splits an import: the library's name, how much of it is wanted (all,
;; only, except or internals), the names listed, and the prefix that the
;; names are given, or #f.
(define (import-spec spec)
  (cond
    [(and (pair? spec) (eq? (car spec) 'prefix))
     (unless (and (pair? (cdr spec)) (pair? (cddr spec))
                  (symbol? (caddr spec)) (null? (cdddr spec)))
       (schwa-error "an import with a prefix is (prefix import p:)"))
     (let-values ([(name kind names prefix) (import-spec (cadr spec))])
       (values name kind names (caddr spec)))]
    [(and (pair? spec) (memq (car spec) '(only except internals))
          (pair? (cdr spec)) (pair? (cadr spec)))
     (values (cadr spec) (car spec) (cddr spec) #f)]
    [else (values spec 'all '() #f)]))

;; Index only and except once. A checked layout names its type alone,
;; even if a public function happens to have a private field's name.
(define (import-filter table names from)
  (and (pair? names)
       (let ([listed (make-eq-hashtable)])
         (define (add! n) (hashtable-set! listed n #t))
         (for-each
          (lambda (name)
            (let ([d (hashtable-ref table name #f)])
              (unless d
                (schwa-error "~a doesn't export ~s" (lib-label from) name))
              (add! name)
              (unless (lib-checked? from)
                (cond
                  [(layout-def? d) (for-each add! (layout-def-names d))]
                  [(structdef? d) (for-each add! (structdef-names d))]))))
          names)
         listed)))

;; Whether a library's code has a name already that an import would
;; bring as something else.
(define (import-clash? lib name d)
  (let ([old (lib-ref lib name)])
    (and old (not (eq? old d)))))

;; Keep unprefixed imports for diagnostics. Checked code also
;; retains prefixed dependencies to verify their private bodies.
(define *imports* (make-eq-hashtable))

;; Says that a name which the library being loaded imports can't be
;; defined, and how the import that brought it leaves it out.
(define (imported-said name old)
  (let loop ([imports (hashtable-ref *imports* *lib* '())])
    (if (null? imports)
        (format "~s is imported from ~a, and can't be defined"
                (as-read name) (lib-label (def-lib old)))
        (let* ([spec (caar imports)]
               [from (lib-label (cdar imports))]
               [said (format "~s is imported from ~a, and can't be defined: "
                             (as-read name) from)])
          ;; of an (only ...) that names it and an import of the whole,
          ;; the first is what the definition doesn't go before
          (if (and (eq? (hashtable-ref (lib-exports (cdar imports)) name #f)
                        old)
                   (or (eq? (car spec) 'only)
                       (not (noted? *listed-names* *lib* name))))
              (case (car spec)
                [(only) (format "~a(only ~a ...) names it" said from)]
                [(except) (format "~aname it in (except ~a ...)" said from)]
                [(internals) (loop (cdr imports))]
                [else (format "~aimport (except ~a ~s), or (only ~a name \
                               ...)"
                              said from (as-read name) from)])
              (loop (cdr imports)))))))

;;; Which of two meanings a name has in a file, one of them by an import,
;;; is as build.schwa says: what the file defines itself, and what an
;;; (only ...) names, go before what a library imported whole gives; and
;;; a name that two such give is neither's, and is refused where it is
;;; used. These are of a library that is a file's: the names that its
;;; forms define, those that an (only ...) names, and those that are
;;; neither's.
(define *own-names* (make-eq-hashtable))
(define *listed-names* (make-eq-hashtable))
(define *both-names* (make-eq-hashtable))

(define (noted? table lib name)
  (let ([names (hashtable-ref table lib #f)])
    (and names (hashtable-ref names name #f))))

;; The words of the forms that define the name after them.
(define naming-words
  '(func const consts var buffer data layout macro hook signature alias
    struct array tag table memory string-file shader shader-func
    shader-memory shader-texture elem-aside data-aside host-func host-tag
    host-table host-memory host-var))

;; Notes the names that a form of a file defines as the file's own.
(define (own-names! lib form)
  (define (note! x)
    (when (symbol? x)
      (hashtable-set! (hashtable-ref *own-names* lib #f) x #t)))
  (when (and (pair? form) (pair? (cdr form)))
    (cond
      [(eq? (car form) 'begin)
       (let loop ([forms (cdr form)])
         (when (pair? forms)
           (own-names! lib (car forms))
           (loop (cdr forms))))]
      [(eq? (car form) 'consts)
       (let loop ([names (cddr form)])
         (when (and (pair? names) (symbol? (car names)))
           (note! (car names))
           (loop (cdr names))))]
      [(memq (car form) naming-words)
       (let ([x (if (and (eq? (cadr form) 'inline) (pair? (cddr form)))
                    (caddr form)
                    (cadr form))])
         (note! (if (pair? x) (car x) x)))])))

;; Whether an import of a file gives way for a name that it brings, as
;; d, to what the file has of it: `whole?` is whether it is of a library
;; whole. If two give it and neither goes before, it is neither's.
(define (gives-way? lib name d whole?)
  (let ([old (hashtable-ref (lib-scope lib) name #f)])
    (cond
      [(not whole?)
       (when (and old (not (eq? old d)) (not (eq? (def-lib old) lib))
                  (not (noted? *listed-names* lib name)))
         (hashtable-delete! (lib-scope lib) name))
       (hashtable-delete! (hashtable-ref *both-names* lib #f) name)
       #f]
      [(noted? *both-names* lib name) #t]
      [(noted? *own-names* lib name) (not (hook-declared? d))]
      [(or (not old) (eq? old d) (eq? (def-lib old) lib)) #f]
      [else
       (unless (noted? *listed-names* lib name)
         (hashtable-delete! (lib-scope lib) name)
         (hashtable-set! (hashtable-ref *both-names* lib #f) name #t))
       #t])))

;; Gives a library's code a name that an import brings.
(define (import-name! lib name d)
  (when (lib-checked? lib)
    (checked-name! name)
    (when (or (own-word? name) (hashtable-ref *prelude* name #f))
      (schwa-error "S4000: reserved import name")))
  (let ([old (lib-ref lib name)])
    (cond
      [(eq? old d) (void)]
      [old (schwa-error "~s comes from both ~a and ~a" name
                        (lib-label (def-lib old)) (lib-label (def-lib d)))]
      [else (hashtable-set! (lib-scope lib) name d)])))

(define (import! lib spec)
  (let-values ([(name kind names prefix) (import-spec spec)])
    (let* ([from (load-library! name)]
           [_ (when (if (lib-checked? lib)
                        (or (eq? kind 'internals) (not (lib-checked? from)))
                        (lib-checked? from))
                (schwa-error "S4000: import requires matching checked modes \
                              and exports"))]
           ;; what is in a module's top file is for no other file, but a
           ;; test may look into that as it does into a library
           [_ (when (and (lib-module? from) (not (eq? kind 'internals)))
                (schwa-error "~a is a module's top file, which nothing \
                              imports but a test, as (internals ~a)"
                             (lib-label from) (lib-label from)))]
           ;; what a test sees inside of gives it what it exports too:
           ;; names of other libraries are among them, that it doesn't
           ;; define
           [table (if (eq? kind 'internals)
                      (let ([all (hashtable-copy (lib-exports from) #t)])
                        (let-values ([(keys defs)
                                      (hashtable-entries (lib-defs from))])
                          (vector-for-each
                           (lambda (n d) (hashtable-set! all n d))
                           keys defs))
                        all)
                      (lib-exports from))]
           [listed (import-filter table names from)])
      (unless (layer-may-import? (lib-layer lib) (lib-layer from))
        (schwa-error "~a, of ~a, may not import ~a, of ~a"
                     (lib-label lib) (layer-label (lib-layer lib))
                     (lib-label from) (layer-label (lib-layer from))))
      (when (eq? kind 'internals)
        (unless (eq? (car (lib-name lib)) 'tests)
          (schwa-error "only a test is given a library's internals"))
        (lib-internals-set! lib (cons from (lib-internals lib))))
      ;; Checked imports are also the graph used for validation.
      (when (or (not prefix) (lib-checked? lib))
        (hashtable-update! *imports* lib
                           (lambda (was) (append was (list (cons spec from))))
                           '()))
      (let-values ([(keys defs) (hashtable-entries table)])
        (define whole? (not (eq? kind 'only)))
        ;; whether it is a file's, with no prefix: what the file has goes
        ;; before it
        (define by-file?
          (and (not prefix) (not (lib-checked? lib))
               (hashtable-ref *own-names* lib #f) #t))
        (define (listed? n)
          (and listed (hashtable-contains? listed n)))
        (define (wanted? n)
          (case kind
            [(only) (listed? n)]
            [(except) (not (listed? n))]
            [else #t]))
        ;; those that the import gives: what gives way is asked once, for
        ;; it takes away what is neither's
        (define given
          (begin
            ;; a layout that the file defines too goes with all its fields
            (when (and by-file? whole?)
              (vector-for-each
               (lambda (n d)
                 (when (noted? *own-names* lib n)
                   (for-each
                    (lambda (field)
                      (hashtable-set! (hashtable-ref *own-names* lib #f)
                                      field #t))
                    (cond
                      [(layout-def? d) (layout-def-names d)]
                      [(structdef? d) (structdef-names d)]
                      [else '()]))))
               keys defs))
            (let loop ([i 0] [given '()])
              (if (= i (vector-length keys))
                  given
                  (let ([n (vector-ref keys i)] [d (vector-ref defs i)])
                    (loop (+ i 1)
                          (if (and (wanted? n)
                                   (not (and by-file?
                                             (gives-way? lib n d whole?))))
                              (cons (cons n d) given)
                              given)))))))
        ;; the name that the import gives a library's name
        (define (as n)
          (if prefix
              (string->symbol (string-append (symbol->string prefix)
                                             (symbol->string n)))
              n))
        ;; all of the names or none: a name that the library's code has
        ;; already, as something else, is said before any is given, and
        ;; of several the first by its letters, whatever order the
        ;; table has them in
        (let ([clash #f])
          (for-each
           (lambda (g)
             (when (and (import-clash? lib (as (car g)) (cdr g))
                        (or (not clash)
                            (string<? (symbol->string (car g))
                                      (symbol->string (car clash)))))
               (set! clash g)))
           given)
          (when clash (import-name! lib (as (car clash)) (cdr clash))))
        (for-each
         (lambda (g)
           (when (and by-file? (not whole?))
             (hashtable-set! (hashtable-ref *listed-names* lib #f)
                             (car g) #t))
           (import-name! lib (as (car g)) (cdr g)))
         given)))))

;; What an import, as it was said, brings of a name, or #f.
(define (brought spec from name)
  (let ([kind (and (pair? spec) (car spec))])
    (and (not (and (eq? kind 'except) (memq name (cddr spec))))
         (or (hashtable-ref (lib-exports from) name #f)
             (and (eq? kind 'internals)
                  (hashtable-ref (lib-defs from) name #f))))))

;; Of a name that two libraries, imported whole, both give: which.
(define (given-by-two lib name)
  (let loop ([imports (hashtable-ref *imports* lib '())] [one #f] [means #f])
    (if (null? imports)
        ""
        (let* ([from (cdar imports)]
               [d (brought (caar imports) from name)])
          (cond
            [(or (not d) (eq? d means)) (loop (cdr imports) one means)]
            [one (format ": ~a and ~a both export it: import (except ~a ~a)"
                         (lib-label one) (lib-label from) (lib-label from)
                         name)]
            [else (loop (cdr imports) from d)])))))

(define (export! lib name)
  (define (give! name)
    (let* ([d (hashtable-ref (lib-scope lib) name #f)]
           [out (cond
                  [(or (not d) (not (lib-checked? lib)) (opaque-layout? d)
                       (and (macro? d) (macro-lib d)
                            (lib-checked? (macro-lib d)))
                       (and (checked-fn? d) (checked-public? d #f))) d]
                  [(layout-def? d) (make-opaque-layout d)]
                  [else (schwa-error "S4000: private checked definition")])])
      (when out (hashtable-set! (lib-exports lib) name out))
      out))
  (let ([d (give! name)])
    (unless d
      (schwa-error "~a exports ~s, which it neither defines nor imports~a"
                   (lib-label lib) name (meant name wants-any '())))
    (when (layout-def? d)
      (for-each give! (layout-def-names d)))
    (when (structdef? d)
      (for-each give! (structdef-names d)))))

;;; ---------------------------------------------------------------- loading

;; Makes the definition that one of a library's forms is, with where
;; the form is for an error to say.
;; Notes where each list of a form that was read is, for a mistake in
;; it to say its own line.
(define (note-sources! x)
  (when (annotation? x)
    (when (pair? (annotation-stripped x))
      (hashtable-set! *form-sources* (annotation-stripped x)
                      (annotation-source x)))
    (let walk ([e (annotation-expression x)])
      (cond
        [(pair? e) (note-sources! (car e)) (walk (cdr e))]
        [(annotation? e) (note-sources! e)]))))

(define (load-form! lib x)
  (note-sources! x)
  (fluid-let ([*cur-where* (let ([line (form-line x)])
                             (if line
                                 (format "~a:~a" (lib-path lib) line)
                                 (lib-path lib)))])
    (define-form! (form-datum x))))

;; Whether a header's clause is of a kind.
(define (clause? c kind) (and (pair? c) (eq? (car c) kind)))

;; Returns the layer that a header's clauses say, or #f of a module's,
;; which has none; and refuses clauses that are mistaken.
(define (header-layer name module? clauses)
  (when (exists (lambda (c) (clause? c 'checked)) clauses)
    (unless (and (equal? (car clauses) '(checked))
                 (for-all (lambda (c)
                            (or (clause? c 'import)
                                (if module?
                                    (clause? c 'profile)
                                    (or (clause? c 'export)
                                        (clause? c 'layer)))))
                          (cdr clauses)))
      (schwa-error "S4000: invalid checked header"))
    (for-each validate-profile!
              (filter (lambda (c) (clause? c 'profile)) (cdr clauses))))
  (let ([layer #f] [exports? #f])
    (for-each
     (lambda (c)
       (cond
         [(clause? c 'layer)
          (for-each
           (lambda (n)
             ;; a module has none, which is said when every clause is read
             (unless (or module? (and (not layer) (layer? n)))
               (schwa-error "a layer is a whole number from 0 up, said \
                             once"))
             (set! layer n))
           (cdr c))]
         [(clause? c 'export) (when (pair? (cdr c)) (set! exports? #t))]
         [(clause? c 'import) (void)]
         [(or (clause? c 'checked)
              (and (clause? c 'profile) (equal? (car clauses) '(checked))))
          (void)]
         [(and (equal? c '(uninterruptible)) (not module?)) (void)]
         [(and (pair? c) (hashtable-ref *definers* (car c) #f))
          (let ([line (inner-line (list c))])
            (fluid-let ([*cur-where*
                         (if line
                             (format "~a:~a" (library-path name) line)
                             *cur-where*)])
              (schwa-error "the header's last ) is missing: ~a is no part \
                            of a ~a's header"
                           (car c) (if module? 'module 'library))))]
         [else
          (schwa-error "~s is no part of a ~a's header" c
                       (if module? 'module 'library))]))
     clauses)
    (cond
      [module?
       (when layer
         (schwa-error "a module's top file has no layer: it is above them \
                       all"))
       (when exports?
         (schwa-error "a module's top file exports nothing: no library \
                       imports it, and what the host is given, expose \
                       gives"))]
      [(and (not layer) (pair? clauses) (equal? (car clauses) '(checked)))
       (set! layer 0)]
      [(not layer)
       (schwa-error "a library says its layer, (layer n): what has none is \
                     a module's top file, (module ~s ...)"
                    name)])
    layer))

;; Makes the library named from its forms, the header first, and returns
;; it. A file begins (library name ...) if it is one that others
;; import, with its layer and what it exports; or (module name ...) if
;; it is the top file of a module, an app's or a game's or a test's,
;; which has no layer, exports nothing and is imported by nothing: it
;; is what a build begins from.
;;
;; A mistake in the header is said on the header's line, and so is one
;; in what it imports or exports. The header is checked as the compiler
;; in schwa checks it (load-source! and header-layer!, build.schwa): its
;; clauses in their order, so that the first mistake that each says is
;; the same, in the same words.
(define (load-library-forms! name path forms)
  (let* ([header (and (pair? forms) (form-datum (car forms)))]
         [where (let ([line (and (pair? forms) (form-line (car forms)))])
                  (if line (format "~a:~a" path line) path))]
         [clauses
          (fluid-let ([*cur-where* where])
            (when (pair? forms) (note-sources! (car forms)))
            (cond
              [(null? forms)
               (fluid-let ([*cur-where* (format "~a:1" path)])
                 (schwa-error "the file is empty"))]
              [(not (and (pair? header)
                         (memq (car header) '(library module))
                         (pair? (cdr header))))
               (schwa-error "the file doesn't begin (library name ...), \
                             nor (module name ...)")]
              ;; this compiler looks for a library in the tree's root
              ;; alone, so the name that it was loaded by says where the file is
              [(and (pair? (cadr header))
                    (memq (caadr header) '(import export layer)))
               (schwa-error "the file's header has no name: it is (module \
                             (folder name) ...), of ~a"
                            path)]
              [(not (equal? (cadr header) name))
               (schwa-error "the file's header names ~s, which is not \
                             where the file is~a"
                            (cadr header)
                            (if (and (pair? (cadr header))
                                     (list? (cadr header))
                                     (for-all symbol? (cadr header)))
                                (format ": ~a in the folder that names \
                                         begin from, and this is ~a"
                                        (library-path (cadr header)) path)
                                ""))]
              [else (cddr header)]))]
         [module? (eq? (car header) 'module)]
         [lib (make-lib name path #f (make-eq-hashtable)
                        (make-eq-hashtable) (make-eq-hashtable) '() #f
                        module? (and (pair? clauses)
                                     (equal? (car clauses) '(checked))
                                     (filter (lambda (c) (clause? c 'profile))
                                             (cdr clauses)))
                        (and (member '(uninterruptible) clauses) #t))])
    ;; what the clauses of a kind hold, all together
    (define (clause kind)
      (apply append
             (map cdr (filter (lambda (c) (clause? c kind)) clauses))))
    (hashtable-set! *libs* name lib)
    (guard (c [#t (hashtable-delete! *libs* name) (raise c)])
      (fluid-let ([*lib* lib]
                  [*more-exports* '()]
                  [*cur-fn* #f]
                  [*cur-forms* '()]
                  [*cur-where* where])
        (lib-layer-set! lib (header-layer name module? clauses))
        (for-each (lambda (table)
                    (hashtable-set! table lib (make-eq-hashtable)))
                  (list *own-names* *listed-names* *both-names*))
        (unless (lib-checked? lib)
          (for-each (lambda (x) (own-names! lib (form-datum x))) (cdr forms)))
        (for-each (lambda (spec) (import! lib spec)) (clause 'import))
        ;; what a session is typed later is no file's
        (hashtable-delete! *own-names* lib)
        (for-each
         (lambda (x)
           ;; A macro can synthesize the name of the frame form.
           (when (and (lib-checked? lib)
                      (not (hashtable-ref *libs* '(meta checked-runtime) #f))
                      (let needs? ([v (form-datum x)])
                        (if (pair? v)
                            (or (needs? (car v)) (needs? (cdr v)))
                            (memq v '(with-frame macro vec new-owned
                                      with-cleanup free! @own @own?)))))
             (load-library! '(meta checked-runtime)))
           (load-form! lib x))
         (cdr forms))
        ;; a layout that a field named a place of, and nothing defined
        (let ([p (find (lambda (p) (eq? (layout-def-lib (car p)) lib))
                       *promised*)])
          (when p
            (set! *promised* (remq p *promised*))
            (fluid-let ([*cur-where* (cdr p)])
              (schwa-error "(@ ~a): ~a is not defined~a"
                           (layout-def-name (car p))
                           (layout-def-name (car p))
                           (meant (layout-def-name (car p)) wants-thing
                                  '())))))
        (for-each (lambda (n) (export! lib n)) (clause 'export))
        ;; and what its definitions said to export, which a macro that
        ;; writes definitions does of the names it makes
        (for-each (lambda (n) (export! lib n)) (reverse *more-exports*))))
    (lib-ready?-set! lib #t)
    lib))

;; Returns the library named, loading its file if it isn't loaded yet.
(define (load-library! name)
  (cond
    [(hashtable-ref *libs* name #f)
     => (lambda (lib)
          (unless (lib-ready? lib)
            (schwa-error
             "~s is imported while it loads: the imports go in a circle"
             name))
          lib)]
    [else
     ;; said as the compiler in schwa says it, which may look in other
     ;; folders too (its --lib); this one looks in the tree's root alone
     (let ([path (library-path name)])
       (unless (file-exists? path)
         (schwa-error "there is no library ~s: no file ~a here" name path))
       (load-library-forms! name path (read-forms path)))]))

;; Loads schwa's own macros, the ones written in schwa (prelude.schwa),
;; and gives their names to every library, as the operators' are.
(define (load-prelude!)
  (let ([lib (load-library! '(meta prelude))])
    (let-values ([(names defs) (hashtable-entries (lib-exports lib))])
      (vector-for-each
       (lambda (name d) (hashtable-set! *prelude* name d))
       names defs))))
