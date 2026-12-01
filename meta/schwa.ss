;;; meta/schwa.ss — schwa, the language the stack is written in:
;;; WebAssembly text with names, types, macros and libraries, all of them
;;; resolved as a module is built. Here it is in Chez; nothing in a schwa
;;; file is Chez's, so that schwa can one day build itself.
;;;
;;; A schwa file is a library (library.ss): a header that names it, what
;;; it imports and what it exports, then its definitions (func, var,
;;; const, layout, buffer, data, macro, ...). A function's body is WAT in
;;; folded form, with these conveniences:
;;;
;;;   names      a bare symbol is a local, a global or a constant, and a
;;;              form whose head is a function is a call;
;;;   types      every form has a type, found bottom-up, so a literal
;;;              takes the type its place wants and a mistake is an error
;;;              here, with the form that made it;
;;;   constants  what is made of numbers alone is worked out here, an if
;;;              on such a test keeping only the branch it takes;
;;;   macros     a macro is patterns and the templates they stand for,
;;;              written in schwa, and the names a template writes mean
;;;              what they do in the macro's own library;
;;;   libraries  a name is its library's own unless exported.
;;;
;;; What comes out is plain WAT (print-module), which asm.ss assembles.

;;; ---------------------------------------------------------------- errors

;; The function and the forms being expanded, innermost first, and where
;; the top-level form being loaded is ("path:line"), for an error's
;; message.
(define *cur-fn* #f)
(define *cur-forms* '())
(define *cur-where* #f)

(define (short-form x)
  (let ([s (format "~s" (form->datum x))])
    (if (> (string-length s) 160)
        (string-append (substring s 0 157) "...")
        s)))

(define (schwa-error fmt . args)
  (let ([where (cond
                 [*cur-fn*
                  (format "~a~a: "
                          (if (fn-where *cur-fn*)
                              (format "~a: " (fn-where *cur-fn*))
                              "")
                          (fn-name *cur-fn*))]
                 [*cur-where* (format "~a: " *cur-where*)]
                 [else ""])]
        [in (if (pair? *cur-forms*)
                (format "~%  in ~a" (short-form (car *cur-forms*)))
                "")]
        [around (if (and (pair? *cur-forms*) (pair? (cdr *cur-forms*)))
                    (format "~%  in ~a" (short-form (cadr *cur-forms*)))
                    "")])
    (errorf 'schwa "~a~a~a~a" where (apply format fmt args) in around)))

(define (schwa-error? c)
  (and (who-condition? c) (eq? (condition-who c) 'schwa)))

(define (condition-text c)
  (call-with-string-output-port (lambda (p) (display-condition c p))))

;;; ---------------------------------------------------------------- names

(define (sym . parts)
  (string->symbol
   (apply string-append
          (map (lambda (p) (if (string? p) p (format "~a" p))) parts))))

;; Returns name as WAT writes an identifier.
(define ($ name) (sym "$" name))

;;; ---------------------------------------------------------------- types

(define value-types '(i32 i64 f32 f64))
(define (value-type? t) (and (memq t value-types) #t))
(define (int-type? t) (and (memq t '(i32 i64)) #t))
(define (float-type? t) (and (memq t '(f32 f64)) #t))

;; Returns the value type that t names: itself, or what an alias stands
;; for ((alias paint i64) lets a signature say what a number is for).
(define (resolve-type t)
  (cond
    [(and (id? t) (value-type? (id-name t))) (id-name t)]
    [(and (id? t) (lookup t))
     => (lambda (d)
          (cond
            [(talias? d) (talias-type d)]
            [(sigdef? d) 'i32]
            [else (schwa-error "~s is not a type" (id-name t))]))]
    [else (schwa-error "~s is not a type" (form->datum t))]))

;;; ---------------------------------------------------------------- layers
;;; A library is of a layer, a whole number from 0 up, and names nothing
;;; of a layer above its own: it imports only libraries of its own layer
;;; and of the layers below it. A library that says no layer is above
;;; them all, as an app is. That is the whole rule, and it is schwa's,
;;; not a stack's: a layer's number means the same in every library.
;;;
;;; The rule is about names. A lower layer still calls up, through a hook
;;; that a library above it fills, without naming who answers.

;; Whether x is a layer's number.
(define (layer? x)
  (and (integer? x) (exact? x) (>= x 0)))

;; Returns a layer as a message says it; #f is the layer of a library
;; that says none.
(define (layer-label l)
  (if l (format "layer ~a" l) "no layer"))

;; Whether a library of layer `from` may import one of layer `to`.
(define (layer-may-import? from to)
  (or (not from)
      (and to (<= to from))))

;;; ---------------------------------------------------------------- libraries
;;; A library is a file's definitions and what it lets others see of them
;;; (library.ss reads the files). Its code can name what it defines and
;;; what its imports export, and nothing else.

(define-record-type lib
  (fields name                  ; as (ggg gfx)
          path                  ; its file
          (mutable layer)       ; a number, or #f for none
          defs                  ; what it defines: name -> definition
          scope                 ; what its code can name: its own and its
                                ; imports'
          exports               ; what it gives: name -> definition
          (mutable internals)   ; the libraries it sees the inside of
          (mutable ready?)))    ; loaded, exports and all

(define *lib* #f)                       ; the library being loaded

;; What schwa itself defines (ops.ss, prelude.schwa), which every library
;; can name.
(define *prelude* (make-eq-hashtable))

;; Returns what name means in a library's code, or #f.
(define (lib-ref lib name)
  (or (and lib (hashtable-ref (lib-scope lib) name #f))
      (hashtable-ref *prelude* name #f)))

(define (lib-label lib)
  (if lib (format "~s" (lib-name lib)) "schwa"))

;;; ---------------------------------------------------------------- definitions

(define-record-type fn
  (fields name
          (mutable params)      ; ((name . type) ...)
          result                ; a type, or #f
          (mutable body)        ; forms; #f for an import or an unfilled hook
          lib                   ; the library that defines it
          (mutable body-lib)    ; the library whose code its body is
          import                ; ("module" . "field"), or #f
          (mutable hook?)       ; declared, for a library above to define
          (mutable seq)         ; its place among the definitions
          (mutable where)       ; where it is defined, as "path:line"
          (mutable id)          ; its name in the WAT
          (mutable slot)        ; its place in the table of functions, if
                                ; its value is taken; else #f
          (mutable wat)         ; its body expanded, as WAT forms
          (mutable locals)      ; ((wat-name . type) ...)
          (mutable refs)))      ; the functions and globals its body names

;; A global's first value and a constant's value are numbers, or while
;; they wait for memory to be laid out, procedures that return them
;; (constants, below).
(define-record-type gvar
  (fields name type (mutable init) mutable? lib seq (mutable id)))
(define-record-type konst (fields name (mutable value) lib))
;; A macro's rules are ((pattern template ...) ...), tried in order.
(define-record-type macro (fields name rules lib))
;; An operator's proc takes its operands as nodes and returns a node, so
;; that it can choose an instruction by their types. One that names a
;; place in memory has a setter too, for set!. The operators are schwa's
;; own (ops.ss) and a layout's fields.
(define-record-type op (fields name proc setter lib))
(define-record-type talias (fields name type lib))
;; A signature is a kind of function: the name of a type, which is an
;; i32, and of the form that calls a function of the kind by its value.
(define-record-type sigdef (fields name params result lib))
;; A layout's own name stands for the names it defines, where names are
;; listed: in an export, an only, an except; and (size-of name) is its
;; size.
(define-record-type layout-def (fields name names size lib))

(define (def-lib d)
  (cond [(fn? d) (fn-lib d)]
        [(gvar? d) (gvar-lib d)]
        [(konst? d) (konst-lib d)]
        [(macro? d) (macro-lib d)]
        [(op? d) (op-lib d)]
        [(talias? d) (talias-lib d)]
        [(sigdef? d) (sigdef-lib d)]
        [(layout-def? d) (layout-def-lib d)]))

(define *seq* 0)

(define (next-seq!)
  (set! *seq* (+ *seq* 1))
  *seq*)

;; Defines name in the library being loaded, or in schwa itself while
;; none is.
(define (def! name d)
  (cond
    [(not (symbol? name)) (schwa-error "~s is not a name" name)]
    [(or (hashtable-ref *special* name #f)
         (hashtable-ref *instrs* name #f)
         (hashtable-ref *memory-instrs* name #f)
         (and *lib* (hashtable-ref *prelude* name #f)))
     (schwa-error "~s is schwa's own, and can't be defined" name)]
    [(not *lib*)
     (when (hashtable-ref *prelude* name #f)
       (schwa-error "~s is defined twice" name))
     (hashtable-set! *prelude* name d)]
    [(hashtable-ref (lib-scope *lib*) name #f)
     => (lambda (old)
          (if (eq? (def-lib old) *lib*)
              (schwa-error "~s is defined twice" name)
              (schwa-error "~s is imported from ~a, and can't be defined"
                           name (lib-label (def-lib old)))))]
    [else
     (hashtable-set! (lib-defs *lib*) name d)
     (hashtable-set! (lib-scope *lib*) name d)]))

;;; ---------------------------------------------------------------- identifiers
;;; A name in code is an identifier: a symbol, as the library's own code
;;; has it, or a symbol that a macro's template wrote, which remembers
;;; the use of the macro that it came from. So a name always means what
;;; it does where it was written:
;;;
;;;   - a symbol of a function's body is a local of the function, or else
;;;     a name of the body's library;
;;;   - a name that a template wrote is a variable that the same use of
;;;     the macro made (two uses, or the macro and its user, never share
;;;     one by accident), or else a name of the macro's library, even one
;;;     that the user can't see;
;;;   - and failing both, it is what the same name means where the macro
;;;     was used. That is how a macro can speak of its user's variables
;;;     when it means to.
;;;
;;; What a macro's operands hold is put into the template as it is, so it
;;; keeps the meaning it had where the user wrote it.
;;;
;;; A variable is a value, and is never what a form's head names: the
;;; head of a form is a form of schwa's, a macro, an operator or a
;;; function. So a variable may be called block or min, and (block ...)
;;; and (min a b) beside it mean what they always do.

;; One use of a macro, expanded.
(define-record-type expn
  (fields macro                 ; the macro's name
          lib                   ; the macro's library
          outer                 ; the use whose template wrote this one, or
                                ; #f if the library's own code did
          serial
          idents))              ; the names its template wrote: symbol ->
                                ; identifier

(define-record-type ident (fields name expn))

(define *serial* 0)

(define (make-expn* m head)
  (set! *serial* (+ *serial* 1))
  (make-expn (macro-name m) (macro-lib m)
             (and (ident? head) (ident-expn head))
             *serial* (make-eq-hashtable)))

;; Returns the identifier that a template's symbol is in a use of its
;; macro: one for each name, so that eq? tells whether two are the same.
(define (expn-ident e name)
  (or (hashtable-ref (expn-idents e) name #f)
      (let ([id (make-ident name e)])
        (hashtable-set! (expn-idents e) name id)
        id)))

(define (id? x) (or (symbol? x) (ident? x)))
(define (id-name x) (if (ident? x) (ident-name x) x))
(define (named? x name) (and (id? x) (eq? (id-name x) name)))

;; Returns a form as its user would have written it.
(define (form->datum x)
  (cond [(ident? x) (ident-name x)]
        [(pair? x) (cons (form->datum (car x)) (form->datum (cdr x)))]
        [else x]))

;; The library whose own code is being read: the function's being
;; expanded, or the one being loaded.
(define (base-lib)
  (if *cur-fn* (fn-body-lib *cur-fn*) *lib*))

;; Returns the identifier with id's name where id's macro was used.
(define (use-site-id id)
  (let ([outer (expn-outer (ident-expn id))])
    (if outer
        (expn-ident outer (ident-name id))
        (ident-name id))))

;; Whether a name is a word of schwa's own: a form that the expander
;; knows itself, or an instruction.
(define (own-word? name)
  (and (or (hashtable-ref *special* name #f)
           (hashtable-ref *instrs* name #f)
           (hashtable-ref *memory-instrs* name #f))
       #t))

;; Returns what an identifier means among the variables in scope, vars,
;; and the libraries: a variable's entry in vars, or a definition, or #f;
;; and the library whose code the name turned out to be. A word of
;; schwa's own that a template wrote is that word, and nothing of its
;; user's.
(define (resolve id vars)
  (cond
    [(assq id vars) => (lambda (b) (values b #f))]
    [(symbol? id) (values (lib-ref (base-lib) id) (base-lib))]
    [else
     (let* ([lib (expn-lib (ident-expn id))]
            [d (lib-ref lib (ident-name id))])
       (cond
         [d (values d lib)]
         [(own-word? (ident-name id)) (values #f #f)]
         [else (resolve (use-site-id id) vars)]))]))

;; Returns the definition that an identifier names, or #f.
(define (lookup id)
  (let-values ([(what lib) (resolve id '())])
    what))

;;; ---------------------------------------------------------------- macros
;;; A macro is rules, each a pattern and what it stands for:
;;;
;;;   (macro (when test body ...)
;;;     (if test (then body ...)))
;;;
;;;   (macro cond
;;;     [(cond) (begin)]
;;;     [(cond ['else body ...]) (begin body ...)]
;;;     [(cond [test body ...] more ...)
;;;      (if test (then body ...) (else (cond more ...)))])
;;;
;;; In a pattern a symbol is a variable, which takes whatever is there;
;;; _ takes it and forgets it; 'word is the word itself; a number or a
;;; string is itself; and a list takes a list, in which `part ...` takes
;;; any number of parts in a row. The first rule whose pattern fits is
;;; used. In its template a variable is what it took, `part ...` is
;;; written once for each part taken, and every other symbol is the
;;; macro's own word.

(define-record-type multi (fields items))   ; what a variable took by ...

(define (ellipsis? x) (eq? x '...))

(define (quoted? p)
  (and (pair? p) (eq? (car p) 'quote) (pair? (cdr p)) (null? (cddr p))))

;; Returns the variables of a pattern.
(define (pattern-vars p)
  (cond
    [(symbol? p) (if (or (eq? p '_) (ellipsis? p)) '() (list p))]
    [(quoted? p) '()]
    [(pair? p) (append (pattern-vars (car p)) (pattern-vars (cdr p)))]
    [else '()]))

;; Returns what the pattern's variables take if form fits it, as
;; ((variable . taken) ...) ahead of binds, or #f if it doesn't.
(define (match p form binds)
  (cond
    [(eq? p '_) binds]
    [(symbol? p) (cons (cons p form) binds)]
    [(quoted? p) (and (named? form (cadr p)) binds)]
    [(null? p) (and (null? form) binds)]
    [(not (pair? p)) (and (equal? p form) binds)]
    [(and (pair? (cdr p)) (ellipsis? (cadr p)))
     ;; (part ... then the rest, which is of a known length)
     (let ([after (length (cddr p))])
       (and (list? form)
            (>= (length form) after)
            (let* ([n (- (length form) after)]
                   [each (map (lambda (x) (match (car p) x '()))
                              (list-head form n))])
              (and (not (memq #f each))
                   (match (cddr p) (list-tail form n)
                          (append
                           (map (lambda (v)
                                  (cons v
                                        (make-multi
                                         (map (lambda (b) (cdr (assq v b)))
                                              each))))
                                (pattern-vars (car p)))
                           binds))))))]
    [(pair? form)
     (let ([binds (match (car p) (car form) binds)])
       (and binds (match (cdr p) (cdr form) binds)))]
    [else #f]))

;; Returns the symbols of a template.
(define (template-symbols t)
  (cond [(symbol? t) (list t)]
        [(pair? t) (append (template-symbols (car t))
                           (template-symbols (cdr t)))]
        [else '()]))

;; Returns a template written out for one use of its macro: its
;; variables as what they took, and its own words as identifiers of the
;; use.
(define (instantiate t binds e)
  (cond
    [(symbol? t)
     (cond
       [(assq t binds)
        => (lambda (b)
             (when (multi? (cdr b))
               (schwa-error "the macro ~s: ~s took many, and wants ... \
                             after it"
                            (expn-macro e) t))
             (cdr b))]
       [else (expn-ident e t)])]
    [(pair? t)
     (cond
       [(and (pair? (cdr t)) (ellipsis? (cadr t)))
        (append (instantiate-each (car t) binds e)
                (instantiate (cddr t) binds e))]
       [else (cons (instantiate (car t) binds e)
                   (instantiate (cdr t) binds e))])]
    [else t]))

;; Returns the template written once for each thing its variables took.
(define (instantiate-each t binds e)
  (let* ([vars (filter (lambda (v)
                         (let ([b (assq v binds)])
                           (and b (multi? (cdr b)))))
                       (template-symbols t))]
         [lists (map (lambda (v) (multi-items (cdr (assq v binds)))) vars)])
    (when (null? vars)
      (schwa-error "the macro ~s: nothing before a ... took many"
                   (expn-macro e)))
    (unless (apply = (map length lists))
      (schwa-error "the macro ~s: the parts before a ... took different \
                    numbers"
                   (expn-macro e)))
    (let loop ([lists lists])
      (if (null? (car lists))
          '()
          (cons (instantiate t (append (map cons vars (map car lists)) binds)
                             e)
                (loop (map cdr lists)))))))

;; Returns the form that a use of macro m stands for.
(define (macro-expand m form)
  (let ([e (make-expn* m (car form))])
    (let loop ([rules (macro-rules m)])
      (cond
        [(null? rules)
         (schwa-error "the macro ~s has no pattern that this fits"
                      (macro-name m))]
        [(match (cdaar rules) (cdr form) '())
         => (lambda (binds)
              (let ([forms (instantiate (cdar rules) binds e)])
                (if (and (pair? forms) (null? (cdr forms)))
                    (car forms)
                    (cons 'begin forms))))]
        [else (loop (cdr rules))]))))

;;; ---------------------------------------------------------------- memory
;;; The meta layer lays out the low end of memory for what a module uses:
;;; buffers (zeros, no bytes in the module), data and strings, each
;;; placed when something the module holds first names it. A library that
;;; a module loads and doesn't use takes no memory. Address 0 stays
;;; unused, so that it can mean "none".

(define *static-top* 16)
(define *segments* '())                 ; ((address . bytevector) ...)

(define (align-up n a) (* a (quotient (+ n a -1) a)))

;; Reserves size bytes of zeros, and returns their address.
(define (static-alloc! size align)
  (let ([at (align-up *static-top* align)])
    (set! *static-top* (+ at size))
    at))

;; Places bv's bytes in memory, and returns their address.
(define (static-data! bv align)
  (let ([at (static-alloc! (bytevector-length bv) align)])
    (set! *segments* (cons (cons at bv) *segments*))
    at))

;; A string in memory is its length in bytes, as a u32, then its UTF-8:
;; one address is all a function needs to take.
(define *strings* (make-hashtable string-hash string=?))

(define (intern-string! s)
  (or (hashtable-ref *strings* s #f)
      (let* ([bytes (string->utf8 s)]
             [n (bytevector-length bytes)]
             [bv (make-bytevector (+ 4 n))])
        (bytevector-u32-set! bv 0 n 'little)
        (bytevector-copy! bytes 0 bv 4 n)
        (let ([at (static-data! bv 4)])
          (hashtable-set! *strings* s at)
          at))))

;;; ---------------------------------------------------------------- constants
;;; A constant is a number that is known as the module is built. One that
;;; is an address in static memory, or is made from one, is known only
;;; once that memory is placed, which waits until something uses it: till
;;; then its value is a procedure that places the memory and returns it.

;; Whether memory may be placed now: while a function is expanded, and
;; not while definitions load.
(define *lazy-ok* #f)

;; Raised where a number is wanted of a constant that still waits.
(define later (list 'later))

;; Returns a constant's number, placing what it waits for.
(define (konst-number d)
  (let ([v (konst-value d)])
    (cond
      [(not (procedure? v)) v]
      [*lazy-ok*
       (let ([v (v)])
         (konst-value-set! d v)
         v)]
      [else (raise later)])))

;;; ---------------------------------------------------------------- nodes
;;; A node is a form expanded: its WAT and its type. The type is a value
;;; type; void (a statement); never (it jumps away); or lit, a number
;;; that hasn't been given a type yet, whose WAT is the number itself.
;;; A node's WAT may be (%seq form ...), several forms in a row, which
;;; becomes a block only where one form is needed.

(define-record-type node (fields wat type))

(define (lit? n) (eq? (node-type n) 'lit))
(define (lit-value n) (node-wat n))

(define (seq? w) (and (pair? w) (eq? (car w) '%seq)))

;; Returns the node's WAT as a list of forms.
(define (seq-forms n)
  (let ([w (node-wat n)])
    (if (seq? w) (cdr w) (list w))))

;; The type a literal takes where nothing says: a whole number is an i32,
;; any other an f32.
(define (default-type v)
  (if (and (exact? v) (integer? v)) 'i32 'f32))

(define (lit->wat v t)
  (case t
    [(i32 i64)
     (let ([bits (if (eq? t 'i32) 32 64)])
       (unless (and (exact? v) (integer? v))
         (schwa-error "~s is not a whole number, for an ~a" v t))
       (unless (and (>= v (- (expt 2 (- bits 1)))) (< v (expt 2 bits)))
         (schwa-error "~s doesn't fit an ~a" v t))
       `(,(sym t ".const") ,v))]
    [(f32 f64) `(,(sym t ".const") ,(inexact v))]
    [else (schwa-error "a number can't be ~a" t)]))

;; Returns n with a type, if it is a literal: hint's, or its default.
(define (materialize n hint)
  (if (lit? n)
      (let ([t (if (value-type? hint) hint (default-type (lit-value n)))])
        (make-node (lit->wat (lit-value n) t) t))
      n))

;; Whether WAT form w leaves any type on the stack by jumping away, so
;; that it can stand where a value is wanted.
(define (jump? w)
  (and (pair? w) (memq (car w) '(return br unreachable)) #t))

;; Whether WAT form w can be worked out twice, or later, for the cost and
;; effect of once and now: a name or a number.
(define (simple? w)
  (and (pair? w) (memq (car w) '(local.get global.get i32.const i64.const))
       #t))

;; Returns the node's WAT as forms that leave a t.
(define (tail-forms n t who)
  (let ([nt (node-type n)])
    (cond
      [(eq? nt 'lit) (list (lit->wat (lit-value n) t))]
      [(eq? nt t) (seq-forms n)]
      [(eq? nt 'never)
       (let ([forms (seq-forms n)])
         (if (and (pair? forms) (jump? (car (last-pair forms))))
             forms
             (append forms '((unreachable)))))]
      [(eq? nt 'void) (schwa-error "~a wants ~a, and has no value" who t)]
      [else (schwa-error "~a wants ~a, has ~a" who t nt)])))

;; Returns the node's WAT as one form that leaves a t: coerces it.
(define (co n t who)
  (let ([forms (tail-forms n t who)])
    (if (null? (cdr forms))
        (car forms)
        `(block (result ,t) ,@forms))))

;; Returns the node's WAT as statements.
(define (stmt-forms n who)
  (case (node-type n)
    [(void never) (seq-forms n)]
    [else (schwa-error "~a: a value is left unused (drop it)" who)]))

;; Returns statements, then a node, as one node.
(define (make-seq stmts tail hint)
  (if (null? stmts)
      tail
      (let ([tail (materialize tail hint)])
        (make-node `(%seq ,@stmts ,@(seq-forms tail)) (node-type tail)))))

;;; ---------------------------------------------------------------- expanding

;; What the function being expanded has gathered.
(define *locals* '())                    ; ((wat-name . type) ...), newest first
(define *local-names* #f)                ; the WAT names taken
(define *refs* '())                      ; the definitions it names
(define *checks* 0)                      ; a test's checks so far

(define (ref! d)
  (unless (memq d *refs*) (set! *refs* (cons d *refs*))))

;; Makes a local of the function for a variable, and returns its WAT name:
;; the variable's own where that is free, so that the WAT reads as the
;; source does.
(define (new-local! id type)
  (unless *local-names*
    (schwa-error "~s: a variable needs a function to be in" (id-name id)))
  (let loop ([n 0])
    (let ([wat-name (if (zero? n)
                        ($ (id-name id))
                        (sym "$" (id-name id) "." n))])
      (if (hashtable-ref *local-names* wat-name #f)
          (loop (+ n 1))
          (begin
            (hashtable-set! *local-names* wat-name #t)
            (set! *locals* (cons (cons wat-name type) *locals*))
            wat-name)))))

;; Returns a label's name in the WAT. A label that a macro's template
;; wrote is its use's own, so that a loop in a loop doesn't leave the
;; wrong one.
(define (label-id id)
  (if (ident? id)
      (sym "$" (ident-name id) "~" (expn-serial (ident-expn id)))
      ($ id)))

;; Calls an operator's procedure, which is the compiler's own: what goes
;; wrong in it is reported with the form it was expanding.
(define (apply-meta proc args)
  (guard (c [(not (schwa-error? c)) (schwa-error "~a" (condition-text c))])
    (apply proc args)))

(define *special* (make-eq-hashtable))

(define-syntax define-special
  (syntax-rules ()
    [(_ (name form vars hint) body ...)
     (hashtable-set! *special* 'name (lambda (form vars hint) body ...))]))

;; Expands a form to a node. vars is the variables in scope, as
;; ((identifier wat-name . type) ...); hint is the type its place wants,
;; or #f, which only literals with no other clue use.
(define (ex form vars hint)
  (cond
    [(number? form) (make-node form 'lit)]
    [(boolean? form) (make-node (if form 1 0) 'lit)]
    [(char? form) (make-node (char->integer form) 'lit)]
    [(string? form)
     (make-node `(i32.const ,(intern-string! form)) 'i32)]
    [(id? form) (ex-id form vars)]
    [(and (pair? form) (list? form))
     (fluid-let ([*cur-forms* (cons form *cur-forms*)])
       (ex-pair form vars hint))]
    [else (schwa-error "~s is not a form" form)]))

(define (ex-id id vars)
  (let-values ([(what lib) (resolve id vars)])
    (cond
      [(pair? what) (make-node `(local.get ,(cadr what)) (cddr what))]
      [(konst? what) (make-node (konst-number what) 'lit)]
      [(gvar? what)
       (ref! what)
       (make-node `(global.get ,what) (gvar-type what))]
      [what (schwa-error "~s is not a value" (id-name id))]
      [(hashtable-ref *instrs* (id-name id) #f)
       (ex-pair (list id) vars #f)]
      [else (schwa-error "~s is not defined" (id-name id))])))

(define (ex-pair form vars hint)
  (let ([head (car form)])
    (unless (id? head) (schwa-error "~s is not a form" form))
    ;; a head is never a variable, so the variables are left out
    (let-values ([(what lib) (resolve head '())])
      (let ([name (id-name head)])
        (cond
          [(hashtable-ref *special* name #f)
           => (lambda (p) (p form vars hint))]
          [(macro? what) (ex (macro-expand what form) vars hint)]
          [(op? what)
           (apply-meta (op-proc what)
                       (map (lambda (f) (ex f vars #f)) (cdr form)))]
          [(fn? what) (ex-call what (cdr form) vars)]
          [(sigdef? what) (ex-call-through what (cdr form) vars)]
          [what (schwa-error "~s is not a function" name)]
          [(hashtable-ref *instrs* name #f)
           => (lambda (row) (ex-instr name row (cdr form) vars))]
          [(hashtable-ref *memory-instrs* name #f)
           => (lambda (row) (ex-memory name row (cdr form) vars))]
          [(assq head vars)
           (schwa-error "~s is a variable, not a function" name)]
          [else (schwa-error "~s is not defined" name)])))))

;; Expands forms in a row: all but the last are statements.
(define (ex-body forms vars hint)
  (if (null? forms)
      (make-node '(%seq) 'void)
      (let loop ([forms forms] [stmts '()])
        (if (null? (cdr forms))
            (make-seq (reverse stmts) (ex (car forms) vars hint) hint)
            (loop (cdr forms)
                  (append (reverse (stmt-forms (ex (car forms) vars #f)
                                               "a body"))
                          stmts))))))

(define (ex-args who args types vars)
  (unless (= (length args) (length types))
    (schwa-error "~a takes ~a, and is given ~a" who (length types)
                 (length args)))
  (map (lambda (a t) (co (ex a vars t) t who)) args types))

(define (ex-call f args vars)
  (ref! f)
  (make-node `(call ,f
                    ,@(ex-args (fn-name f) args (map cdr (fn-params f))
                               vars))
             (or (fn-result f) 'void)))

;;; A function's value is its place in the module's table of functions,
;;; an i32; 0 is no function. Only the functions whose value something
;;; takes are in the table.

(define *table-fns* '())                ; the functions in it, last first
(define *table-used?* #f)               ; whether anything calls through it

;; Returns a function's place in the table, giving it one if it has none.
(define (fn-slot! f)
  (or (fn-slot f)
      (begin
        (set! *table-fns* (cons f *table-fns*))
        (fn-slot-set! f (length *table-fns*))
        (fn-slot f))))

;; (kind f arg ...) calls the function whose value f is, as one of the
;; signature `kind`. f is worked out first, as it is written first.
(define (ex-call-through sig operands vars)
  (let ([who (sigdef-name sig)]
        [types (map cdr (sigdef-params sig))]
        [result (sigdef-result sig)])
    (when (null? operands)
      (schwa-error "~s takes a function's value first" who))
    (set! *table-used?* #t)
    (let* ([f (co (ex (car operands) vars 'i32) 'i32 who)]
           [keep (and (not (simple? f)) (new-local! who 'i32))]
           [args (ex-args who (cdr operands) types vars)])
      (make-node
       `(%seq ,@(if keep `((local.set ,keep ,f)) '())
              (call_indirect ,@(if (null? types) '() `((param ,@types)))
                             ,@(if result `((result ,result)) '())
                             ,@args
                             ,(if keep `(local.get ,keep) f)))
       (or result 'void)))))

(define (ex-instr name row args vars)
  (make-node `(,name ,@(ex-args name args (vector-ref row 1) vars))
             (vector-ref row 2)))

(define (memarg? x)
  (and (id? x)
       (let ([s (symbol->string (id-name x))])
         (define (starts? p)
           (and (>= (string-length s) (string-length p))
                (string=? (substring s 0 (string-length p)) p)))
         (or (starts? "offset=") (starts? "align=")))))

(define (ex-memory name row args vars)
  (let loop ([args args] [memargs '()])
    (if (and (pair? args) (memarg? (car args)))
        (loop (cdr args) (cons (id-name (car args)) memargs))
        (let ([type (vector-ref row 1)] [store? (vector-ref row 3)])
          (make-node
           `(,name ,@(reverse memargs)
                   ,@(ex-args name args
                              (if store? (list 'i32 type) '(i32))
                              vars))
           (if store? 'void type))))))

;;; -- the forms that the expander knows itself

(define-special (begin form vars hint)
  (ex-body (cdr form) vars hint))

;; Whether x names a type where a variable's value could be.
(define (type-name? x vars)
  (and (id? x)
       (not (assq x vars))
       (or (value-type? (id-name x))
           (let ([d (lookup x)])
             (and d (or (talias? d) (sigdef? d)) #t)))))

;; (let ([name init] [name type init] [name type] ...) body ...): each
;; variable is a local of the function, in scope for what follows it.
(define-special (let form vars hint)
  (let loop ([bindings (cadr form)] [vars vars] [sets '()])
    (if (null? bindings)
        (make-seq (reverse sets) (ex-body (cddr form) vars hint) hint)
        (let* ([b (car bindings)]
               [name (car b)]
               [typed? (and (pair? (cdr b)) (pair? (cddr b)))]
               [bare? (and (pair? (cdr b)) (null? (cddr b))
                           (type-name? (cadr b) vars))]
               [type (and (or typed? bare?) (resolve-type (cadr b)))]
               [init (cond [bare? #f]
                           [typed? (ex (caddr b) vars type)]
                           [else (materialize (ex (cadr b) vars #f) #f)])]
               [type (or type (node-type init))])
          (unless (id? name)
            (schwa-error "~s is not a variable's name" (form->datum name)))
          (unless (value-type? type)
            (schwa-error "~s is given no value" (id-name name)))
          (let ([wat-name (new-local! name type)])
            (loop (cdr bindings)
                  (cons (cons* name wat-name type) vars)
                  (if init
                      (cons `(local.set ,wat-name
                                        ,(co init type (id-name name)))
                            sets)
                      sets)))))))

;; The type of an if's two branches together.
(define (branch-type a b hint)
  (let ([ta (node-type a)] [tb (node-type b)])
    (define (stmt? t) (memq t '(void never)))
    (cond
      [(and (eq? ta 'never) (eq? tb 'never)) 'never]
      [(and (stmt? ta) (stmt? tb)) 'void]
      [(and (eq? ta 'lit) (eq? tb 'lit))
       (cond [(value-type? hint) hint]
             [(and (eq? (default-type (lit-value a)) 'i32)
                   (eq? (default-type (lit-value b)) 'i32))
              'i32]
             [else 'f32])]
      [(memq ta '(lit never))
       (if (value-type? tb) tb (schwa-error "if: one branch has no value"))]
      [(memq tb '(lit never))
       (if (value-type? ta) ta (schwa-error "if: one branch has no value"))]
      [(eq? ta tb) ta]
      [else (schwa-error "if: its branches are ~a and ~a" ta tb)])))

;; (if test (then form ...) (else form ...)) as WAT has it, or
;; (if test form form) as Scheme does; either way the else is optional,
;; and the result's type is the branches'. Where the test is known as the
;; module is built, the if is the branch it takes and the other is never
;; looked at: this is how a macro chooses, and how one that uses itself
;; comes to an end.
(define-special (if form vars hint)
  (let* ([test (ex (cadr form) vars 'i32)]
         [rest (cddr form)]
         [wat? (and (pair? rest) (pair? (car rest))
                    (named? (caar rest) 'then))]
         [then-node (lambda ()
                      (if wat?
                          (ex-body (cdar rest) vars hint)
                          (ex (car rest) vars hint)))]
         [else-node (and (pair? (cdr rest))
                         (lambda ()
                           (if wat?
                               (ex-body (cdadr rest) vars hint)
                               (ex (cadr rest) vars hint))))])
    (cond
      [(lit? test)
       (unless (and (exact? (lit-value test)) (integer? (lit-value test)))
         (schwa-error "if: ~s is not a truth" (lit-value test)))
       (cond [(not (zero? (lit-value test))) (then-node)]
             [else-node (else-node)]
             [else (make-node '(%seq) 'void)])]
      [(not else-node)
       (make-node `(if ,(co test 'i32 "if's test")
                       (then ,@(stmt-forms (then-node) "if")))
                  'void)]
      [else
       (let* ([test (co test 'i32 "if's test")]
              [a (then-node)]
              [b (else-node)]
              [t (branch-type a b hint)])
         (if (value-type? t)
             (make-node `(if (result ,t) ,test
                             (then ,@(tail-forms a t "if"))
                             (else ,@(tail-forms b t "if")))
                        t)
             (make-node `(if ,test
                             (then ,@(stmt-forms a "if"))
                             (else ,@(stmt-forms b "if")))
                        t)))])))

(define (ex-block form vars hint)
  (let* ([kind (id-name (car form))]
         [label (and (pair? (cdr form)) (id? (cadr form)) (cadr form))]
         [head (if label (list kind (label-id label)) (list kind))]
         [body (materialize
                (ex-body (if label (cddr form) (cdr form)) vars hint)
                hint)]
         [t (node-type body)])
    ;; a block that ends by jumping is left by its label, with no value
    (if (value-type? t)
        (make-node `(,@head (result ,t) ,@(seq-forms body)) t)
        (make-node `(,@head ,@(seq-forms body)) 'void))))

(define-special (block form vars hint) (ex-block form vars hint))
(define-special (loop form vars hint) (ex-block form vars hint))

(define-special (br form vars hint)
  (make-node `(br ,(label-id (cadr form))) 'never))

(define-special (br_if form vars hint)
  (make-node `(br_if ,(label-id (cadr form))
                     ,(co (ex (caddr form) vars 'i32) 'i32 'br_if))
             'void))

(define-special (return form vars hint)
  (unless *cur-fn* (schwa-error "return: there is no function to leave"))
  (let ([r (fn-result *cur-fn*)])
    (cond
      [(null? (cdr form))
       (when r (schwa-error "return: the function returns ~a" r))
       (make-node '(return) 'never)]
      [else
       (unless r (schwa-error "return: the function returns nothing"))
       (make-node `(return ,(co (ex (cadr form) vars r) r 'return))
                  'never)])))

(define-special (drop form vars hint)
  (let ([n (materialize (ex (cadr form) vars #f) #f)])
    (make-node `(drop ,(co n (node-type n) 'drop)) 'void)))

(define-special (select form vars hint)
  (let* ([a (ex (cadr form) vars hint)]
         [b (ex (caddr form) vars hint)]
         [t (branch-type a b hint)])
    (unless (value-type? t)
      (schwa-error "select: its operands have no value"))
    (make-node `(select ,(co a t 'select) ,(co b t 'select)
                        ,(co (ex (cadddr form) vars 'i32) 'i32 'select))
               t)))

;; Whether code of library `lib` may set global d: its own library's
;; code may, and code that was given the library's internals.
(define (may-set? d lib)
  (and lib
       (or (eq? lib (gvar-lib d))
           (and (memq (gvar-lib d) (lib-internals lib)) #t))))

;; The instruction that stores what each load reads.
(define load-stores
  '((i32.load . i32.store) (i64.load . i64.store)
    (f32.load . f32.store) (f64.load . f64.store)
    (i32.load8_s . i32.store8) (i32.load8_u . i32.store8)
    (i32.load16_s . i32.store16) (i32.load16_u . i32.store16)
    (i64.load8_s . i64.store8) (i64.load8_u . i64.store8)
    (i64.load16_s . i64.store16) (i64.load16_u . i64.store16)
    (i64.load32_s . i64.store32) (i64.load32_u . i64.store32)))

;; Stores value through a place, (operator arg ...): an operator with a
;; setter, such as a layout's field; a load, whose place is the memory
;; it reads; or a macro that stands for either.
(define (ex-set-place place value vars hint)
  (let-values ([(what lib) (if (id? (car place))
                               (resolve (car place) '())
                               (values #f #f))])
    (cond
      [(and what (macro? what))
       (ex `(set! ,(macro-expand what place) ,value) vars hint)]
      [(and what (op? what) (op-setter what))
       (let* ([operands (map (lambda (f) (ex f vars #f)) (cdr place))]
              [v (ex value vars #f)])
         (apply-meta (op-setter what) (append operands (list v))))]
      ;; a load names the place it reads, which its store writes
      [(and (not what) (id? (car place))
            (assq (id-name (car place)) load-stores))
       => (lambda (pair)
            (ex `(,(cdr pair) ,@(cdr place) ,value) vars hint))]
      [else (schwa-error "~s is not a place" (form->datum (car place)))])))

;; (set! name value) sets a local or a global; (set! (place arg ...)
;; value) stores through what names a place in memory: a layout's field,
;; or a load, as in (set! (i32.load p) 1). A global is set only by its
;; own library's code: to the libraries that import it, it is read-only.
;; Whose code a set! is goes by who wrote the global's name.
(define-special (set! form vars hint)
  (let ([place (cadr form)] [value (caddr form)])
    (if (pair? place)
        (ex-set-place place value vars hint)
        (let-values ([(what lib) (resolve place vars)])
          (cond
            [(pair? what)
             (make-node `(local.set ,(cadr what)
                                    ,(co (ex value vars (cddr what))
                                         (cddr what) (id-name place)))
                        'void)]
            [(not what)
             (schwa-error "~s is not defined" (form->datum place))]
            [(not (and (gvar? what) (gvar-mutable? what)))
             (schwa-error "~s can't be set" (id-name place))]
            [(not (may-set? what lib))
             (schwa-error "~s is ~a's, and only its own code sets it"
                          (id-name place) (lib-label (gvar-lib what)))]
            [else
             (ref! what)
             (make-node `(global.set ,what
                                     ,(co (ex value vars (gvar-type what))
                                          (gvar-type what) (id-name place)))
                        'void)])))))

;; (call name arg ...), as WAT has it.
(define-special (call form vars hint)
  (let ([d (and (id? (cadr form)) (lookup (cadr form)))])
    (unless (and d (fn? d))
      (schwa-error "~s is not a function" (form->datum (cadr form))))
    (ex-call d (cddr form) vars)))

(for-each
 (lambda (t)
   (hashtable-set! *special* (sym t ".const")
                   (lambda (form vars hint)
                     (make-node (lit->wat (cadr form) t) t))))
 value-types)

;; Returns the number that a form is, as the module is built: a
;; definition's own form, or one among a function's variables.
(define const-value
  (case-lambda
    [(form who) (const-value form who '())]
    [(form who vars)
     (let ([n (ex form vars #f)])
       (unless (lit? n)
         (schwa-error "~a must be known as the module is built, and ~a isn't"
                      who (short-form form)))
       (lit-value n))]))

;; Returns a procedure that returns a form's number once memory may be
;; placed, read in the library and at the place where the form is.
(define (later-value form who)
  (let ([lib *lib*] [where *cur-where*])
    (lambda ()
      (fluid-let ([*lib* lib]
                  [*cur-fn* #f]
                  [*cur-where* where]
                  [*cur-forms* '()]
                  [*local-names* #f]
                  [*lazy-ok* #t])
        (const-value form who)))))

;; Returns a definition's number, or if it waits for memory to be placed,
;; a procedure that returns it then.
(define (const-value-or-later form who)
  (guard (c [(eq? c later) (later-value form who)])
    (const-value form who)))

;; Returns a number that a definition needs at once.
(define (const-value-now form who)
  (guard (c [(eq? c later)
             (schwa-error "~a can't wait for memory to be placed, as ~a does"
                          who (short-form form))])
    (const-value form who)))

;; (static-assert test "message") refuses to build the module, with the
;; message, unless the test holds; the test must be known by then.
(define-special (static-assert form vars hint)
  (when (zero? (const-value (cadr form) "what static-assert tests" vars))
    (schwa-error "~a" (caddr form)))
  (make-node '(%seq) 'void))

;; (function kind f) is the value of function f, as one of the signature
;; `kind`, which f's parameters and result must be.
(define-special (function form vars hint)
  (unless (and (= (length form) 3) (id? (cadr form)) (id? (caddr form)))
    (schwa-error "it is (function kind name)"))
  (let ([sig (lookup (cadr form))]
        [f (lookup (caddr form))])
    (unless (and sig (sigdef? sig))
      (schwa-error "~s is not a signature" (id-name (cadr form))))
    (unless (and f (fn? f))
      (schwa-error "~s is not a function" (id-name (caddr form))))
    (unless (and (equal? (map cdr (fn-params f)) (map cdr (sigdef-params sig)))
                 (eq? (fn-result f) (sigdef-result sig)))
      (schwa-error "~s is not a ~s: it takes ~s and returns ~s"
                   (fn-name f) (sigdef-name sig) (map cdr (fn-params f))
                   (or (fn-result f) 'nothing)))
    (ref! f)
    (make-node `(i32.const ,(fn-slot! f)) 'i32)))

;; (size-of layout) is the size in bytes of a layout's record.
(define-special (size-of form vars hint)
  (let ([d (and (pair? (cdr form)) (id? (cadr form)) (lookup (cadr form)))])
    (unless (and d (layout-def? d))
      (schwa-error "~a is not a layout" (short-form (cadr form))))
    (make-node (layout-def-size d) 'lit)))

;; (check test), in a test: leaves the test with the number of this
;; check, counted from 1, unless the test holds.
(define-special (check form vars hint)
  (set! *checks* (+ *checks* 1))
  (ex `(if (not ,(cadr form)) (then (return ,*checks*))) vars hint))

;;; ---------------------------------------------------------------- defining
;;; The forms a library is made of. Each defines a name in the library
;;; being loaded, which only that library sees unless it exports it. What
;;; a definition takes as a number (a constant's value, a buffer's size,
;;; a global's first value) is any form that is known as the module is
;;; built.

(define *definers* (make-eq-hashtable))

(define-syntax define-definer
  (syntax-rules ()
    [(_ (name form) body ...)
     (hashtable-set! *definers* 'name (lambda (form) body ...))]))

;; Makes the definition that a library's top-level form is.
(define (define-form! form)
  (let ([definer (and (pair? form) (list? form) (symbol? (car form))
                      (hashtable-ref *definers* (car form) #f))])
    (unless definer
      (schwa-error "~a is not a definition" (short-form form)))
    (definer form)))

;; Checks a definition's shape: that it has at least n parts after its
;; word.
(define (want-parts form n what)
  (unless (>= (length (cdr form)) n)
    (schwa-error "~a is not ~a" (short-form form) what)))

(define (parse-params params)
  (map (lambda (p)
         (unless (and (list? p) (= (length p) 2) (symbol? (car p)))
           (schwa-error "a parameter is [name type], not ~s" p))
         (cons (car p) (resolve-type (cadr p))))
       params))

;; Splits what follows a function's head: -> type, then the body.
(define (parse-result rest)
  (if (and (pair? rest) (eq? (car rest) '->))
      (values (resolve-type (cadr rest)) (cddr rest))
      (values #f rest)))

(define (make-fn* name params result body import hook?)
  (make-fn name params result body *lib* *lib* import hook? (next-seq!)
           *cur-where* #f #f #f '() '()))

;; Defines a function, or fills a hook that an imported library declared:
;; the hook becomes this library's code, and stays the other's name.
(define (def-func! name params rest)
  (let ([params (parse-params params)])
    (let-values ([(result body) (parse-result rest)])
      (let ([old (and (symbol? name) (lookup name))])
        (if (and old (fn? old) (fn-hook? old)
                 (not (eq? (fn-lib old) *lib*)))
            (begin
              (unless (and (equal? (map cdr params)
                                   (map cdr (fn-params old)))
                           (eq? result (fn-result old)))
                (schwa-error "~s doesn't have its hook's signature" name))
              (fn-params-set! old params)
              (fn-body-set! old body)
              (fn-body-lib-set! old *lib*)
              (fn-where-set! old *cur-where*)
              (fn-seq-set! old (next-seq!))
              (fn-hook?-set! old #f))
            (def! name (make-fn* name params result body #f #f)))))))

(define (want-head form)
  (want-parts form 1 "(word (name [parameter type] ...) ...)")
  (unless (and (pair? (cadr form)) (list? (cadr form)))
    (schwa-error "~a has no (name [parameter type] ...)" (short-form form))))

;; (func (name [parameter type] ...) -> type form ...)
(define-definer (func form)
  (want-head form)
  (def-func! (caadr form) (cdadr form) (cddr form)))

;; (hook (name [parameter type] ...) -> type default ...) declares a
;; function that a library above defines, with func: the library below
;; calls up without naming who answers. With a default body, filling it
;; is optional.
(define-definer (hook form)
  (want-head form)
  (let ([params (parse-params (cdadr form))])
    (let-values ([(result body) (parse-result (cddr form))])
      (def! (caadr form)
            (make-fn* (caadr form) params result (and (pair? body) body) #f
                      #t)))))

;; (host-func (name [parameter type] ...) -> type "module" "field") names
;; a function that the host provides.
(define-definer (host-func form)
  (want-head form)
  (let ([params (parse-params (cdadr form))])
    (let-values ([(result names) (parse-result (cddr form))])
      (unless (and (= (length names) 2) (string? (car names))
                   (string? (cadr names)))
        (schwa-error "~a wants \"module\" \"field\"" (short-form form)))
      (def! (caadr form)
            (make-fn* (caadr form) params result #f
                      (cons (car names) (cadr names)) #f)))))

;; (signature (name [parameter type] ...) -> type) names a kind of
;; function, for functions that are passed as values: name is a type
;; (function values are i32), and (name f arg ...) calls one.
(define-definer (signature form)
  (want-head form)
  (let ([params (parse-params (cdadr form))])
    (let-values ([(result rest) (parse-result (cddr form))])
      (unless (null? rest)
        (schwa-error "a signature has no body: ~a" (short-form form)))
      (def! (caadr form)
            (make-sigdef (caadr form) params result *lib*)))))

;; (var name type init) defines a global that can be set.
(define-definer (var form)
  (want-parts form 3 "(var name type init)")
  (let ([type (resolve-type (caddr form))])
    (def! (cadr form)
          (make-gvar (cadr form) type
                     (const-value-or-later (cadddr form)
                                           "a global's first value")
                     #t *lib* (next-seq!) #f))))

(define (def-const! name value)
  (def! name (make-konst name value *lib*)))

;; (const name value) names a number.
(define-definer (const form)
  (want-parts form 2 "(const name value)")
  (def-const! (cadr form)
              (const-value-or-later (caddr form) "a constant")))

;; (alias name type) gives a type another name.
(define-definer (alias form)
  (want-parts form 2 "(alias name type)")
  (def! (cadr form)
        (make-talias (cadr form) (resolve-type (caddr form)) *lib*)))

;; (buffer name bytes) reserves zeroed memory at a fixed address, which
;; name then is.
(define-definer (buffer form)
  (want-parts form 2 "(buffer name bytes)")
  (let ([size (const-value-now (caddr form) "a buffer's size")])
    (def-const! (cadr form) (lambda () (static-alloc! size 16)))))

;; A value's type in data -> its size, and how it is written.
(define data-kinds
  (list
   (cons* 'u8 1 (lambda (bv i v) (bytevector-u8-set! bv i (mod v 256))))
   (cons* 'i32 4
          (lambda (bv i v)
            (bytevector-u32-set! bv i (mod v (expt 2 32)) 'little)))
   (cons* 'i64 8
          (lambda (bv i v)
            (bytevector-u64-set! bv i (mod v (expt 2 64)) 'little)))
   (cons* 'f32 4
          (lambda (bv i v)
            (bytevector-ieee-single-set! bv i (inexact v) 'little)))
   (cons* 'f64 8
          (lambda (bv i v)
            (bytevector-ieee-double-set! bv i (inexact v) 'little)))))

;; (data name type value ...) places the values in memory, one after
;; another, each as its type (u8, i32, i64, f32 or f64) has it; name is
;; their address.
(define-definer (data form)
  (want-parts form 2 "(data name type value ...)")
  (let* ([kind (or (assq (caddr form) data-kinds)
                   (schwa-error "~s is not a type that data has"
                                (caddr form)))]
         [size (cadr kind)]
         [values (map (lambda (v) (const-value-now v "data"))
                      (cdddr form))]
         [bv (make-bytevector (* size (length values)))])
    (let loop ([values values] [i 0])
      (unless (null? values)
        ((cddr kind) bv i (car values))
        (loop (cdr values) (+ i size))))
    (def-const! (cadr form) (lambda () (static-data! bv 16)))))

;; (string-file name "file") places a file's text in memory as a string,
;; whose address name then is. The file is beside the library's own.
(define-definer (string-file form)
  (want-parts form 2 "(string-file name \"file\")")
  (let ([path (string-append (path-parent (lib-path *lib*)) "/"
                             (caddr form))])
    (unless (file-exists? path)
      (schwa-error "there is no file ~a" path))
    (let ([text (read-file path)])
      (def-const! (cadr form) (lambda () (intern-string! text))))))

;; (macro (name pattern ...) template ...) defines a macro of one rule;
;; (macro name [(name pattern ...) template ...] ...) one of several.
(define-definer (macro form)
  (want-parts form 2 "(macro (name pattern ...) template ...)")
  (let ([head (cadr form)])
    (if (pair? head)
        (def! (car head)
              (make-macro (car head) (list (cons head (cddr form))) *lib*))
        (begin
          (for-each
           (lambda (rule)
             (unless (and (pair? rule) (pair? (car rule)))
               (schwa-error "~a is not a rule, [(name pattern ...) \
                             template ...]"
                            (short-form rule))))
           (cddr form))
          (def! head (make-macro head (cddr form) *lib*))))))

;; (expose "name" function) exports a function to the host.
(define *exports* '())                  ; (("name" . function) ...)

(define (expose! string name)
  (let ([d (lookup name)])
    (unless (and d (fn? d))
      (schwa-error "the export ~s names no function" string))
    (set! *exports* (cons (cons string d) *exports*))))

(define-definer (expose form)
  (want-parts form 2 "(expose \"name\" function)")
  (expose! (cadr form) (caddr form)))

;; (test name form ...) defines a function that the module exports as
;; "test:name". It returns 0 if every check in it holds, or else the
;; number of the first check that doesn't, counting from 1.
(define-definer (test form)
  (want-parts form 1 "(test name form ...)")
  (let ([f (sym "test:" (cadr form))])
    (def-func! f '() (append '(-> i32) (cddr form) '(0)))
    (expose! (symbol->string f) f)))

;; (test-trap name form ...) defines a test that passes by trapping: the
;; module exports it as "trap:name", and it must not return.
(define-definer (test-trap form)
  (want-parts form 1 "(test-trap name form ...)")
  (let ([f (sym "trap:" (cadr form))])
    (def-func! f '() (cddr form))
    (expose! (symbol->string f) f)))

;;; -- layouts

;; A field's type -> #(size value-type load store).
(define field-kinds
  '((i32 4 i32 i32.load i32.store) (i64 8 i64 i64.load i64.store)
    (f32 4 f32 f32.load f32.store) (f64 8 f64 f64.load f64.store)
    (u8 1 i32 i32.load8_u i32.store8) (i8 1 i32 i32.load8_s i32.store8)
    (u16 2 i32 i32.load16_u i32.store16)
    (i16 2 i32 i32.load16_s i32.store16)))

(define (memarg-offset n)
  (if (zero? n) '() (list (sym "offset=" n))))

;; (layout name [field type] ...) describes a record in memory:
;; (name.field address) reads a field and is a place for set!, and
;; (size-of name) is the record's size in bytes. A field of type (bytes n)
;; is room for n bytes, and its operator returns its address.
(define (def-layout! name fields)
  (let loop ([fields fields] [at 0] [most 1] [names '()])
    (if (null? fields)
        (def! name
              (make-layout-def name (reverse names) (align-up at most)
                               *lib*))
        (let* ([field (caar fields)]
               [type (cadar fields)]
               [who (sym name "." field)])
          (if (pair? type)
              (let ([at (align-up at 4)]
                    [bytes (const-value-now (cadr type)
                                            "a field's size")])
                (def! who
                      (make-op who
                               (lambda (p)
                                 (make-node
                                  (if (zero? at)
                                      (co p 'i32 who)
                                      `(i32.add ,(co p 'i32 who)
                                                (i32.const ,at)))
                                  'i32))
                               #f *lib*))
                (loop (cdr fields) (+ at bytes) (max most 4)
                      (cons who names)))
              (let* ([kind (or (assq type field-kinds)
                               (schwa-error "~s is not a field's type"
                                            type))]
                     [size (cadr kind)]
                     [vt (caddr kind)]
                     [load (cadddr kind)]
                     [store (car (cddddr kind))]
                     [at (align-up at size)])
                (def! who
                      (make-op who
                               (lambda (p)
                                 (make-node `(,load ,@(memarg-offset at)
                                                    ,(co p 'i32 who))
                                            vt))
                               (lambda (p v)
                                 (make-node `(,store ,@(memarg-offset at)
                                                     ,(co p 'i32 who)
                                                     ,(co v vt who))
                                            'void))
                               *lib*))
                (loop (cdr fields) (+ at size) (max most size)
                      (cons who names))))))))

(define-definer (layout form)
  (want-parts form 1 "(layout name [field type] ...)")
  (for-each
   (lambda (f)
     (unless (and (list? f) (= (length f) 2) (symbol? (car f)))
       (schwa-error "a field is [name type], not ~s" f)))
   (cddr form))
  (def-layout! (cadr form) (cddr form)))

;;; ---------------------------------------------------------------- linking

(define (expand-fn! f)
  (fluid-let ([*cur-fn* f]
              [*cur-forms* '()]
              [*lazy-ok* #t]
              [*locals* '()]
              [*local-names* (make-eq-hashtable)]
              [*refs* '()]
              [*checks* 0])
    (let* ([vars (map (lambda (p)
                        (let ([wat-name ($ (car p))])
                          (hashtable-set! *local-names* wat-name #t)
                          (cons* (car p) wat-name (cdr p))))
                      (fn-params f))]
           [result (fn-result f)]
           [body (ex-body (fn-body f) vars result)])
      (fn-wat-set! f (if result
                         (tail-forms body result "the function")
                         (stmt-forms body "the function")))
      (fn-locals-set! f (reverse *locals*))
      (fn-refs-set! f *refs*))))

(define (def-name d) (if (fn? d) (fn-name d) (gvar-name d)))

;; Gives each function and global its name in the WAT: its own, or with
;; its library's ahead of it where two libraries have a name each for
;; their own use.
(define (assign-ids! defs)
  (let ([count (make-eq-hashtable)])
    (for-each (lambda (d)
                (hashtable-update! count (def-name d)
                                   (lambda (n) (+ n 1)) 0))
              defs)
    (for-each
     (lambda (d)
       (let ([id (if (and (def-lib d)
                          (> (hashtable-ref count (def-name d) 0) 1))
                     (sym "$" (path-root (lib-path (def-lib d))) ":"
                          (def-name d))
                     ($ (def-name d)))])
         (if (fn? d) (fn-id-set! d id) (gvar-id-set! d id))))
     defs)))

;; Expands every function that the exports reach, and returns what the
;; module is made of: its functions and its globals, each in the order
;; they were defined.
(define (link!)
  (let ([reached (make-eq-hashtable)] [defs '()])
    (define (reach! d)
      (unless (hashtable-ref reached d #f)
        (hashtable-set! reached d #t)
        (set! defs (cons d defs))
        (when (fn? d)
          (cond
            [(fn-import d) (void)]
            [(not (fn-body d))
             (schwa-error "the hook ~s is not filled" (fn-name d))]
            [else (expand-fn! d)
                  (for-each reach! (fn-refs d))]))))
    (when (null? *exports*)
      (schwa-error "nothing is exported to the host: the module is empty"))
    (for-each (lambda (e) (reach! (cdr e))) *exports*)
    (assign-ids! defs)
    (let* ([by-seq (lambda (seq) (lambda (a b) (< (seq a) (seq b))))]
           [gvars (sort (by-seq gvar-seq) (filter gvar? defs))])
      ;; a global's first value may wait for memory, which is placed now
      (for-each
       (lambda (g)
         (when (procedure? (gvar-init g))
           (gvar-init-set! g ((gvar-init g)))))
       gvars)
      (values (sort (by-seq fn-seq) (filter fn? defs)) gvars))))

;;; ---------------------------------------------------------------- printing

(define (wat-string bv)
  (let ([out (open-output-string)])
    (write-char #\" out)
    (do ([i 0 (+ i 1)]) ((= i (bytevector-length bv)))
      (let ([b (bytevector-u8-ref bv i)])
        (cond
          [(or (= b 34) (= b 92)) (write-char #\\ out)
                                  (write-char (integer->char b) out)]
          [(and (>= b 32) (< b 127)) (write-char (integer->char b) out)]
          [else (write-char #\\ out)
                (when (< b 16) (write-char #\0 out))
                (display (string-downcase (number->string b 16)) out)])))
    (write-char #\" out)
    (get-output-string out)))

(define (wat-number x)
  (cond
    [(and (exact? x) (integer? x)) (number->string x)]
    [(nan? x) "nan"]
    [(infinite? x) (if (> x 0) "inf" "-inf")]
    [else (number->string x)]))

(define (wat-atom x)
  (cond [(symbol? x) (symbol->string x)]
        [(fn? x) (symbol->string (fn-id x))]
        [(gvar? x) (symbol->string (gvar-id x))]
        [(string? x) (wat-string (string->utf8 x))]
        [(bytevector? x) (wat-string x)]
        [(number? x) (wat-number x)]
        [else (schwa-error "~s can't be written as WAT" x)]))

(define (wat-flat x)
  (if (pair? x)
      (let ([out (open-output-string)])
        (write-char #\( out)
        (let loop ([xs x] [first? #t])
          (unless (null? xs)
            (unless first? (write-char #\space out))
            (display (wat-flat (car xs)) out)
            (loop (cdr xs) #f)))
        (write-char #\) out)
        (get-output-string out))
      (wat-atom x)))

(define wat-width 78)

;; Writes a form at indent: on one line if it fits, or else its head and
;; what belongs to the head, then each of its other parts on a line of
;; its own. `closing` is how many ) of the forms around it follow it on
;; its last line.
(define (wat-write x indent closing port)
  (let ([flat (wat-flat x)])
    (if (or (not (pair? x))
            (<= (+ indent (string-length flat) closing) wat-width))
        (display flat port)
        (begin
          (write-char #\( port)
          (let loop ([xs x] [first? #t])
            (cond
              [(null? xs) (void)]
              ;; the head's own: atoms, a block's result, and the
              ;; types of a call through a value
              [(or (not (pair? (car xs))) (memq (caar xs) '(result param)))
               (unless first? (write-char #\space port))
               (display (wat-flat (car xs)) port)
               (loop (cdr xs) #f)]
              [else
               (let part ([xs xs])
                 (newline port)
                 (display (make-string (+ indent 2) #\space) port)
                 (wat-write (car xs) (+ indent 2)
                            (if (null? (cdr xs)) (+ closing 1) 0)
                            port)
                 (unless (null? (cdr xs)) (part (cdr xs))))]))
          (write-char #\) port)))))

(define (fn-signature f named?)
  (append
   (map (lambda (p)
          (if named?
              `(param ,($ (car p)) ,(cdr p))
              `(param ,(cdr p))))
        (fn-params f))
   (if (fn-result f) `((result ,(fn-result f))) '())))

;; The memory's size in pages as the module starts: what was laid out.
;; A heap grows it as the module runs.
(define (memory-pages)
  (quotient (+ *static-top* 65535) 65536))

;; Writes the module that the exports reach, as WAT.
(define (print-module port)
  (let-values ([(fns gvars) (link!)])
    (define (line . parts)
      (for-each (lambda (p) (display p port)) parts)
      (newline port))
    (define (field x)
      (display "  " port)
      (wat-write x 2 0 port)
      (newline port))
    (line "(module")
    (for-each
     (lambda (f)
       (when (fn-import f)
         (field `(import ,(car (fn-import f)) ,(cdr (fn-import f))
                         (func ,f ,@(fn-signature f #f))))))
     fns)
    (when (or *table-used?* (pair? *table-fns*))
      (field `(table ,(+ 1 (length *table-fns*)) funcref)))
    (field `(memory (export "memory") ,(memory-pages)))
    (for-each
     (lambda (g)
       (let ([init (lit->wat (gvar-init g) (gvar-type g))])
         (field `(global ,g
                         ,(if (gvar-mutable? g)
                              `(mut ,(gvar-type g))
                              (gvar-type g))
                         ,init))))
     gvars)
    (let ([lib #f])
      (for-each
       (lambda (f)
         (unless (fn-import f)
           (unless (eq? lib (fn-body-lib f))
             (set! lib (fn-body-lib f))
             (line)
             (line "  ;; " (lib-label lib)))
           (let ([head (format "  (func ~a" (wat-flat f))])
             (display head port)
             (let loop ([parts (map wat-flat (fn-signature f #t))]
                        [at (string-length head)])
               (unless (null? parts)
                 (let ([n (string-length (car parts))])
                   (if (> (+ at 1 n) wat-width)
                       (begin (newline port)
                              (display "    " port)
                              (display (car parts) port)
                              (loop (cdr parts) (+ 4 n)))
                       (begin (write-char #\space port)
                              (display (car parts) port)
                              (loop (cdr parts) (+ at 1 n))))))))
           (for-each (lambda (l)
                       (newline port)
                       (display "    " port)
                       (display (wat-flat `(local ,(car l) ,(cdr l))) port))
                     (fn-locals f))
           ;; the function's own ) follows its last form
           (let body ([forms (fn-wat f)])
             (unless (null? forms)
               (newline port)
               (display "    " port)
               (wat-write (car forms) 4 (if (null? (cdr forms)) 1 0) port)
               (body (cdr forms))))
           (line ")")))
       fns))
    (line)
    (for-each
     (lambda (e) (field `(export ,(car e) (func ,(cdr e)))))
     (reverse *exports*))
    ;; the table's functions, from place 1 on, a few to a line
    (when (pair? *table-fns*)
      (display "  (elem (i32.const 1) func" port)
      (let loop ([fns (reverse *table-fns*)] [at wat-width])
        (unless (null? fns)
          (let ([id (wat-atom (car fns))])
            (if (> (+ at 1 (string-length id)) wat-width)
                (begin (newline port)
                       (display "    " port)
                       (display id port)
                       (loop (cdr fns) (+ 4 (string-length id))))
                (begin (write-char #\space port)
                       (display id port)
                       (loop (cdr fns) (+ at 1 (string-length id))))))))
      (line ")"))
    (for-each
     (lambda (s)
       (line "  (data (i32.const " (car s) ")")
       (for-each (lambda (piece) (line "    " (wat-string piece)))
                 (data-pieces (cdr s)))
       (line "  )"))
     (reverse *segments*))
    (line ")")))

;; How many characters wat-string writes for byte b.
(define (wat-byte-width b)
  (cond [(or (= b 34) (= b 92)) 2]
        [(and (>= b 32) (< b 127)) 1]
        [else 3]))

;; Returns bv cut into pieces that each fit a line as written: after a
;; newline, so that text reads as text in the WAT, or where the line is
;; full.
(define (data-pieces bv)
  (let ([n (bytevector-length bv)] [most (- wat-width 6)])
    (let loop ([from 0] [i 0] [width 0] [pieces '()])
      (define (piece)
        (let ([p (make-bytevector (- i from))])
          (bytevector-copy! bv from p 0 (- i from))
          p))
      (cond
        [(= i n) (reverse (if (> i from) (cons (piece) pieces) pieces))]
        [(and (> i from)
              (or (= (bytevector-u8-ref bv (- i 1)) 10)
                  (> (+ width (wat-byte-width (bytevector-u8-ref bv i)))
                     most)))
         (loop i i 0 (cons (piece) pieces))]
        [else
         (loop from (+ i 1)
               (+ width (wat-byte-width (bytevector-u8-ref bv i)))
               pieces)]))))
