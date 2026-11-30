;;; meta/schwa.ss — schwa, the language the stack is written in:
;;; WebAssembly text, written as Scheme data and expanded by Chez.
;;;
;;; A schwa file is a library (library.ss): a header that names it, what
;;; it imports and what it exports, then Chez forms (func, var, const,
;;; layout, buffer, data, macro, ...) that register its definitions. A
;;; function's body is WAT in folded form, with these conveniences, all
;;; resolved here, at build time:
;;;
;;;   names      a bare symbol is a local, a global or a constant, and a
;;;              form whose head is a function is a call;
;;;   types      every form has a type, found bottom-up, so a literal
;;;              takes the type its place wants and a mistake is an error
;;;              here, with the form that made it;
;;;   macros     a macro is a Chez procedure from forms to a form, and an
;;;              operator one from typed operands to an instruction;
;;;   libraries  a name means what it does in the library where it is
;;;              written, in what a macro writes too.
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
  (let ([s (format "~s" x)])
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

;; Returns a name that no source can write, for a macro's own locals and
;; labels.
(define fresh
  (let ([n 0])
    (lambda (base)
      (set! n (+ n 1))
      (sym base "~" n))))

;;; ---------------------------------------------------------------- types

(define value-types '(i32 i64 f32 f64))
(define (value-type? t) (and (memq t value-types) #t))
(define (int-type? t) (and (memq t '(i32 i64)) #t))
(define (float-type? t) (and (memq t '(f32 f64)) #t))

;; Returns the value type that t names: itself, or what an alias stands
;; for ((alias paint i64) lets a signature say what a number is for).
(define (resolve-type t)
  (cond
    [(value-type? t) t]
    [(and (symbol? t) (lookup t))
     => (lambda (d)
          (if (talias? d)
              (talias-type d)
              (schwa-error "~s is not a type" t)))]
    [else (schwa-error "~s is not a type" t)]))

(define (type-name? x)
  (and (symbol? x)
       (or (value-type? x)
           (let ([d (lookup x)]) (and d (talias? d))))))

;;; ---------------------------------------------------------------- layers
;;; A library belongs to a layer, and imports only libraries of its own
;;; layer and of the layers below it.

(define *layers* '())                       ; the names, bottom first
(define *layer-for* (make-eq-hashtable))    ; a sealed layer -> who imports it

;; Declares the stack, bottom first. A layer given as (name for a b ...)
;; is sealed: only the layers a, b, ... may import its libraries.
(define (layers! . specs)
  (set! *layers*
        (map (lambda (s)
               (if (pair? s)
                   (begin (hashtable-set! *layer-for* (car s) (cddr s))
                          (car s))
                   s))
             specs)))

(define (layer-index l)
  (let loop ([ls *layers*] [i 0])
    (cond [(null? ls) (schwa-error "~s is not a layer" l)]
          [(eq? (car ls) l) i]
          [else (loop (cdr ls) (+ i 1))])))

;; The layer of a library that names none: the top one, an app's.
(define (top-layer) (car (last-pair *layers*)))

;; Whether a library of layer `from` may import one of layer `to`.
(define (layer-may-import? from to)
  (or (eq? from to)
      (and (> (layer-index from) (layer-index to))
           (let ([for (hashtable-ref *layer-for* to #f)])
             (or (not for) (and (memq from for) #t))))))

;;; ---------------------------------------------------------------- libraries
;;; A library is a file's definitions and what it lets others see of them
;;; (library.ss reads the files). Its code can name what it defines and
;;; what its imports export, and nothing else; its Chez code has a Chez
;;; environment of its own.

(define-record-type lib
  (fields name                  ; as (ggg gfx)
          path                  ; its file
          (mutable layer)
          (mutable env)         ; its Chez code's environment
          defs                  ; what it defines: name -> definition
          scope                 ; what its code can name: its own and its
                                ; imports'
          exports               ; what it gives: name -> definition
          (mutable internals)   ; the libraries it sees the inside of
          (mutable ready?)))    ; loaded, exports and all

(define *lib* #f)                       ; the library being loaded

;; What schwa itself defines (prelude.ss), which every library can name.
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
          (mutable wat)         ; its body expanded, as WAT forms
          (mutable locals)      ; ((wat-name . type) ...)
          (mutable refs)))      ; the functions and globals its body names

(define-record-type gvar
  (fields name type init mutable? lib seq (mutable id)))
(define-record-type konst (fields name value lib))
(define-record-type macro (fields name proc lib))
;; An operator's proc takes its operands as nodes and returns a node. One
;; that names a place in memory has a setter too, for set!.
(define-record-type op (fields name proc setter lib))
(define-record-type talias (fields name type lib))
;; A layout's own name stands for the names it defines, where names are
;; listed: in an export, an only, an except.
(define-record-type layout-def (fields name names lib))

(define (def-lib d)
  (cond [(fn? d) (fn-lib d)]
        [(gvar? d) (gvar-lib d)]
        [(konst? d) (konst-lib d)]
        [(macro? d) (macro-lib d)]
        [(op? d) (op-lib d)]
        [(talias? d) (talias-lib d)]
        [(layout-def? d) (layout-def-lib d)]))

(define *seq* 0)

(define (next-seq!)
  (set! *seq* (+ *seq* 1))
  *seq*)

;; Defines name in the library being loaded, or in schwa itself while
;; none is.
(define (def! name d)
  (cond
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

;;; ---------------------------------------------------------------- contexts
;;; A context says whose code a form is, and so what its names mean. A
;;; function's body is its library's code. What a macro writes is the
;;; macro's library's code, except its operands, which stay the code of
;;; where the macro was used: a macro can write names that only its own
;;; library can see, and its user's names keep their meaning.
;;;
;;; The operands are known by their pairs, which the macro's result
;;; holds as they are. A symbol has no such identity, so a symbol that
;;; the operands mention and the result holds may be either's: it must
;;; mean the same thing to both, or to one only. (A local of the function
;;; is always the user's: fresh gives a macro names for its own.)

(define-record-type ctx
  (fields lib                   ; the library whose code this is
          outer                 ; where the macro was used; #f for a body
          macro                 ; the macro's name
          pairs                 ; the pairs in the macro's operands
          symbols))             ; the symbols in them

(define *ctx* #f)                       ; the context being expanded in

(define (resolve c name)
  (let ([own (lib-ref (ctx-lib c) name)])
    (cond
      [(not (ctx-outer c)) own]
      [(not (hashtable-contains? (ctx-symbols c) name))
       (or own (resolve (ctx-outer c) name))]
      [else
       (let ([theirs (resolve (ctx-outer c) name)])
         (when (and own theirs (not (eq? own theirs)))
           (schwa-error
            "~s means one thing to the macro ~s, of ~a, and another where \
             it is used"
            name (ctx-macro c) (lib-label (ctx-lib c))))
         (or theirs own))])))

;; Returns what name means: in the code being expanded, or while a
;; library loads, in that library.
(define (lookup name)
  (if *ctx*
      (resolve *ctx* name)
      (lib-ref *lib* name)))

;; Returns the context that a form was written in: a macro's operand
;; belongs where the macro was used.
(define (home-ctx form)
  (let loop ([c *ctx*])
    (if (and (ctx-outer c) (hashtable-contains? (ctx-pairs c) form))
        (loop (ctx-outer c))
        c)))

;; Returns the pairs and the symbols in a macro's operands, as two
;; tables.
(define (operand-marks operands)
  (let ([pairs (make-eq-hashtable)] [symbols (make-eq-hashtable)])
    (let walk ([x operands])
      (cond [(pair? x)
             (hashtable-set! pairs x #t)
             (walk (car x))
             (walk (cdr x))]
            [(symbol? x) (hashtable-set! symbols x #t)]))
    (values pairs symbols)))

;;; ---------------------------------------------------------------- memory
;;; The meta layer lays out the low end of memory as the libraries load:
;;; buffers (zeros, no bytes in the module), data and strings. Address 0
;;; stays unused, so that it can mean "none".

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

;; Where the memory that the libraries laid out ends: a global, since it is
;; known only once everything has loaded.
(hashtable-set! *prelude* 'heap-base
                (make-gvar 'heap-base 'i32
                           (lambda () (align-up *static-top* 65536))
                           #f #f 0 #f))

(define (f32-bytes . xs)
  (let ([bv (make-bytevector (* 4 (length xs)))])
    (let loop ([xs xs] [i 0])
      (unless (null? xs)
        (bytevector-ieee-single-set! bv i (inexact (car xs)) 'little)
        (loop (cdr xs) (+ i 4))))
    bv))

(define (i32-bytes . xs)
  (let ([bv (make-bytevector (* 4 (length xs)))])
    (let loop ([xs xs] [i 0])
      (unless (null? xs)
        (bytevector-s32-set! bv i (car xs) 'little)
        (loop (cdr xs) (+ i 4))))
    bv))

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
(define (new-local! name type)
  (let loop ([n 0])
    (let ([wat-name (if (zero? n) ($ name) (sym "$" name "." n))])
      (if (hashtable-ref *local-names* wat-name #f)
          (loop (+ n 1))
          (begin
            (hashtable-set! *local-names* wat-name #t)
            (set! *locals* (cons (cons wat-name type) *locals*))
            wat-name)))))

;; Calls a macro's or an operator's procedure, which is Chez code of a
;; library's: what goes wrong in it is reported with the form it was
;; expanding.
(define (apply-meta proc args)
  (guard (c [(not (schwa-error? c)) (schwa-error "~a" (condition-text c))])
    (apply proc args)))

(define *special* (make-eq-hashtable))

(define-syntax define-special
  (syntax-rules ()
    [(_ (name form vars hint) body ...)
     (hashtable-set! *special* 'name (lambda (form vars hint) body ...))]))

;; Expands a form to a node. vars is the variables in scope, as
;; ((name wat-name . type) ...); hint is the type its place wants, or #f,
;; which only literals with no other clue use.
(define (ex form vars hint)
  (cond
    [(number? form) (make-node form 'lit)]
    [(boolean? form) (make-node (if form 1 0) 'lit)]
    [(char? form) (make-node (char->integer form) 'lit)]
    [(string? form)
     (make-node `(i32.const ,(intern-string! form)) 'i32)]
    [(symbol? form) (ex-symbol form vars)]
    [(and (pair? form) (list? form))
     (fluid-let ([*cur-forms* (cons form *cur-forms*)]
                 [*ctx* (home-ctx form)])
       (ex-pair form vars hint))]
    [else (schwa-error "~s is not a form" form)]))

(define (ex-symbol s vars)
  (cond
    [(assq s vars)
     => (lambda (b) (make-node `(local.get ,(cadr b)) (cddr b)))]
    [(lookup s)
     => (lambda (d)
          (cond
            [(konst? d) (make-node (konst-value d) 'lit)]
            [(gvar? d)
             (ref! d)
             (make-node `(global.get ,d) (gvar-type d))]
            [else (schwa-error "~s is not a value" s)]))]
    [(hashtable-ref *instrs* s #f) (ex-pair (list s) vars #f)]
    [else (schwa-error "~s is not defined" s)]))

(define (ex-pair form vars hint)
  (let ([head (car form)])
    (cond
      [(not (symbol? head)) (schwa-error "~s is not a form" form)]
      [(assq head vars) (schwa-error "~s is a variable, not a function" head)]
      [(hashtable-ref *special* head #f)
       => (lambda (p) (p form vars hint))]
      [(lookup head)
       => (lambda (d)
            (cond
              [(macro? d) (ex-macro d (cdr form) vars hint)]
              [(op? d)
               (apply-meta (op-proc d)
                           (map (lambda (f) (ex f vars #f)) (cdr form)))]
              [(fn? d) (ex-call d (cdr form) vars)]
              [else (schwa-error "~s is not a function" head)]))]
      [(hashtable-ref *instrs* head #f)
       => (lambda (row) (ex-instr head row (cdr form) vars))]
      [(hashtable-ref *memory-instrs* head #f)
       => (lambda (row) (ex-memory head row (cdr form) vars))]
      [else (schwa-error "~s is not defined" head)])))

;; Expands a macro's use: what the macro makes of its operands is the
;; macro's library's code, and the operands in it stay the user's.
(define (ex-macro d operands vars hint)
  (let ([result (apply-meta (macro-proc d) operands)])
    (let-values ([(pairs symbols) (operand-marks operands)])
      (fluid-let ([*ctx* (make-ctx (macro-lib d) *ctx* (macro-name d) pairs
                                   symbols)])
        (ex result vars hint)))))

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

(define (ex-instr name row args vars)
  (make-node `(,name ,@(ex-args name args (vector-ref row 1) vars))
             (vector-ref row 2)))

(define (memarg? x)
  (and (symbol? x)
       (let ([s (symbol->string x)])
         (define (starts? p)
           (and (>= (string-length s) (string-length p))
                (string=? (substring s 0 (string-length p)) p)))
         (or (starts? "offset=") (starts? "align=")))))

(define (ex-memory name row args vars)
  (let loop ([args args] [memargs '()])
    (if (and (pair? args) (memarg? (car args)))
        (loop (cdr args) (cons (car args) memargs))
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
                           (type-name? (cadr b))
                           (not (assq (cadr b) vars)))]
               [type (and (or typed? bare?) (resolve-type (cadr b)))]
               [init (cond [bare? #f]
                           [typed? (ex (caddr b) vars type)]
                           [else (materialize (ex (cadr b) vars #f) #f)])]
               [type (or type (node-type init))])
          (unless (value-type? type)
            (schwa-error "~s is given no value" name))
          (let ([wat-name (new-local! name type)])
            (loop (cdr bindings)
                  (cons (cons* name wat-name type) vars)
                  (if init
                      (cons `(local.set ,wat-name ,(co init type name))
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
;; and the result's type is the branches'.
(define-special (if form vars hint)
  (let* ([test (co (ex (cadr form) vars 'i32) 'i32 "if's test")]
         [rest (cddr form)]
         [wat? (and (pair? rest) (pair? (car rest))
                    (eq? (caar rest) 'then))]
         [a (if wat?
                (ex-body (cdar rest) vars hint)
                (ex (car rest) vars hint))]
         [b (cond [(null? (cdr rest)) #f]
                  [wat? (ex-body (cdadr rest) vars hint)]
                  [else (ex (cadr rest) vars hint)])])
    (if (not b)
        (make-node `(if ,test (then ,@(stmt-forms a "if"))) 'void)
        (let ([t (branch-type a b hint)])
          (if (value-type? t)
              (make-node `(if (result ,t) ,test
                              (then ,@(tail-forms a t "if"))
                              (else ,@(tail-forms b t "if")))
                         t)
              (make-node `(if ,test
                              (then ,@(stmt-forms a "if"))
                              (else ,@(stmt-forms b "if")))
                         t))))))

(define (ex-block form vars hint)
  (let* ([label (and (pair? (cdr form)) (symbol? (cadr form)) (cadr form))]
         [head (if label (list (car form) ($ label)) (list (car form)))]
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
  (make-node `(br ,($ (cadr form))) 'never))

(define-special (br_if form vars hint)
  (make-node `(br_if ,($ (cadr form))
                     ,(co (ex (caddr form) vars 'i32) 'i32 'br_if))
             'void))

(define-special (return form vars hint)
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
    (unless (value-type? t) (schwa-error "select: its operands have no value"))
    (make-node `(select ,(co a t 'select) ,(co b t 'select)
                        ,(co (ex (cadddr form) vars 'i32) 'i32 'select))
               t)))

;; Whether the code being expanded may set global d: its own library's
;; code may, at any level of the macros in use, and code that was given
;; the library's internals.
(define (may-set? d)
  (let loop ([c *ctx*])
    (and c
         (or (let ([l (ctx-lib c)])
               (and l
                    (or (eq? l (gvar-lib d))
                        (and (memq (gvar-lib d) (lib-internals l)) #t))))
             (loop (ctx-outer c))))))

;; Stores value through a place, (operator arg ...): an operator with a
;; setter, such as a layout's field, or a macro that stands for one.
(define (ex-set-place place value vars hint)
  (let* ([home (home-ctx place)]
         [head (car place)]
         [d (and (symbol? head) (not (assq head vars)) (resolve home head))])
    (cond
      [(and d (macro? d))
       (let ([result (apply-meta (macro-proc d) (cdr place))])
         (let-values ([(pairs symbols)
                       (operand-marks (cons value (cdr place)))])
           (fluid-let ([*ctx* (make-ctx (macro-lib d) *ctx* (macro-name d)
                                        pairs symbols)])
             (ex `(set! ,result ,value) vars hint))))]
      [(and d (op? d) (op-setter d))
       (let* ([operands (fluid-let ([*ctx* home])
                          (map (lambda (f) (ex f vars #f)) (cdr place)))]
              [v (ex value vars #f)])
         (apply-meta (op-setter d) (append operands (list v))))]
      [else (schwa-error "~s is not a place" head)])))

;; (set! name value) sets a local or a global; (set! (place arg ...)
;; value) stores through an operator that names a place in memory, such
;; as a layout's field. A global is set only by its own library's code:
;; to the libraries that import it, it is read-only.
(define-special (set! form vars hint)
  (let ([place (cadr form)] [value (caddr form)])
    (cond
      [(pair? place) (ex-set-place place value vars hint)]
      [(assq place vars)
       => (lambda (b)
            (make-node `(local.set ,(cadr b)
                                   ,(co (ex value vars (cddr b)) (cddr b)
                                        place))
                       'void))]
      [(lookup place)
       => (lambda (d)
            (unless (and (gvar? d) (gvar-mutable? d))
              (schwa-error "~s can't be set" place))
            (unless (may-set? d)
              (schwa-error "~s is ~a's, and only its own code sets it"
                           place (lib-label (gvar-lib d))))
            (ref! d)
            (make-node `(global.set ,d
                                    ,(co (ex value vars (gvar-type d))
                                         (gvar-type d) place))
                       'void))]
      [else (schwa-error "~s is not defined" place)])))

;; (call name arg ...), as WAT has it.
(define-special (call form vars hint)
  (let ([d (lookup (cadr form))])
    (unless (and d (fn? d))
      (schwa-error "~s is not a function" (cadr form)))
    (ex-call d (cddr form) vars)))

(for-each
 (lambda (t)
   (hashtable-set! *special* (sym t ".const")
                   (lambda (form vars hint)
                     (make-node (lit->wat (cadr form) t) t))))
 value-types)

;;; ---------------------------------------------------------------- defining
;;; The forms a library is written in. Each defines a name in the library
;;; being loaded, which only that library sees unless it exports it.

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
           *cur-where* #f #f '() '()))

;; Defines a function, or fills a hook that an imported library declared:
;; the hook becomes this library's code, and stays the other's name.
(define (def-func! name params rest)
  (let ([params (parse-params params)])
    (let-values ([(result body) (parse-result rest)])
      (let ([old (lookup name)])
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

(define-syntax func
  (syntax-rules ()
    [(_ (name param ...) . rest)
     (def-func! 'name '(param ...) `rest)]))

;; (hook (name [arg type] ...) -> type default ...) declares a function
;; that a library above defines, with func: the library below calls up
;; without naming who answers. With a default body, filling it is
;; optional.
(define-syntax hook
  (syntax-rules ()
    [(_ (name param ...) . rest)
     (let ([params (parse-params '(param ...))])
       (let-values ([(result body) (parse-result `rest)])
         (def! 'name
               (make-fn* 'name params result (and (pair? body) body) #f
                         #t))))]))

;; (host-func (name [arg type] ...) -> type "module" "field") names a
;; function that the host provides.
(define-syntax host-func
  (syntax-rules ()
    [(_ (name param ...) . rest)
     (let ([params (parse-params '(param ...))])
       (let-values ([(result names) (parse-result 'rest)])
         (def! 'name
               (make-fn* 'name params result #f
                         (cons (car names) (cadr names)) #f))))]))

;; (var name type init) defines a global that can be set.
(define-syntax var
  (syntax-rules ()
    [(_ name type init)
     (def! 'name (make-gvar 'name (resolve-type 'type) init #t *lib*
                            (next-seq!) #f))]))

;; (const name value) names a number, in the library's schwa and in its
;; Chez code alike.
(define (def-const! name value)
  (def! name (make-konst name value *lib*)))

;; A constant is a Chez variable too, so that the library's own Chez code
;; can compute with it; it may not take a name that Chez has given.
(define (const-name-free! name)
  (when (and (if *lib*
                 (top-level-bound? name (lib-env *lib*))
                 (top-level-bound? name))
             (not (lookup name)))
    (schwa-error "the constant ~s would replace Chez's ~s" name name)))

(define-syntax const
  (syntax-rules ()
    [(_ name value)
     (begin (const-name-free! 'name)
            (define name value)
            (def-const! 'name name))]))

(define-syntax alias
  (syntax-rules ()
    [(_ name type)
     (def! 'name (make-talias 'name (resolve-type 'type) *lib*))]))

;; (buffer name bytes) reserves zeroed memory at a fixed address, which
;; name then is; (data name bytevector) places bytes there.
(define-syntax buffer
  (syntax-rules ()
    [(_ name size) (const name (static-alloc! size 16))]))

(define-syntax data
  (syntax-rules ()
    [(_ name bytes) (const name (static-data! bytes 16))]))

;; (macro (name arg ...) body ...) defines a form: body is Chez code
;; that returns the form it stands for, from its operands' forms.
(define-syntax macro
  (syntax-rules ()
    [(_ (name . args) body ...)
     (def! 'name (make-macro 'name (lambda args body ...) *lib*))]))

;; (define-op (name arg ...) body ...) defines an operator: body is Chez
;; code that returns a node, from its operands' nodes, so that it can
;; choose an instruction by their types.
(define-syntax define-op
  (syntax-rules ()
    [(_ (name . args) body ...)
     (def! 'name (make-op 'name (lambda args body ...) #f *lib*))]))

;; (expose "name" function) exports a function to the host.
(define *exports* '())                  ; (("name" . function) ...)

(define (expose! string name)
  (let ([d (lookup name)])
    (unless (and d (fn? d))
      (schwa-error "the export ~s names no function" string))
    (set! *exports* (cons (cons string d) *exports*))))

(define-syntax expose
  (syntax-rules ()
    [(_ string name) (expose! string 'name)]))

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

;; (layout name [field type] ...) describes a record in memory: name.size
;; is its size, and (name.field address) reads a field and is a place for
;; set!. A field of type (bytes n) is room for n bytes, and its operator
;; returns its address. Returns the size.
(define (def-layout! name fields)
  (let loop ([fields fields] [at 0] [most 1] [names '()])
    (if (null? fields)
        (let ([size (align-up at most)] [size-name (sym name ".size")])
          (def-const! size-name size)
          (def! name
                (make-layout-def name (reverse (cons size-name names))
                                 *lib*))
          size)
        (let* ([field (caar fields)]
               [type (cadar fields)]
               [who (sym name "." field)])
          (if (pair? type)
              (let ([at (align-up at 4)])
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
                (loop (cdr fields) (+ at (cadr type)) (max most 4)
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

(define-syntax layout
  (lambda (x)
    (syntax-case x ()
      [(_ name field ...)
       (with-syntax ([size (datum->syntax
                            #'name
                            (sym (syntax->datum #'name) ".size"))])
         #'(define size (def-layout! 'name `(field ...))))])))

;;; ---------------------------------------------------------------- linking

(define (expand-fn! f)
  (fluid-let ([*cur-fn* f]
              [*cur-forms* '()]
              [*ctx* (make-ctx (fn-body-lib f) #f #f #f #f)]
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
    (let ([by-seq (lambda (seq) (lambda (a b) (< (seq a) (seq b))))])
      (values (sort (by-seq fn-seq) (filter fn? defs))
              (sort (by-seq gvar-seq) (filter gvar? defs))))))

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
              ;; the head's own: atoms, and a block's result
              [(or (not (pair? (car xs))) (eq? (caar xs) 'result))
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

;; The memory's size in pages: what the libraries laid out, and the heap
;; they asked for above it.
(define *heap-pages* 0)
(define (memory-pages)
  (+ (quotient (+ *static-top* 65535) 65536) *heap-pages*))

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
    (field `(memory (export "memory") ,(memory-pages)))
    (for-each
     (lambda (g)
       (let ([init (lit->wat (if (procedure? (gvar-init g))
                                 ((gvar-init g))
                                 (gvar-init g))
                             (gvar-type g))])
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
