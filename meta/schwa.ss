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

;; A name is written as it was read. schwa's names are more than
;; standard Scheme's: one may begin with @, a digit, a sign or a dot,
;; which Chez reads as a symbol and would write the first letter of by
;; its number, \x40;x for @x, so that a reader of the standard could
;; take it. What is written here is read by people, and is to be the
;; same words as the compiler in schwa says (tests/mistakes.schwa).
(print-extended-identifiers #t)

;; Even so, Chez writes a few names other than as they were read: a dot
;; alone, one with | ` , { } or \ in it, or one that is a number of
;; Scheme's, 1/2 or +i; the dot as \x2E;. In a mistake, such a name is
;; written as its text, as a name-text.
(define-record-type name-text (fields text))

(record-writer (record-type-descriptor name-text)
  (lambda (x port write) (display (name-text-text x) port)))

;; x, with each name in it that Chez would write other than as it was
;; read put as its text.
(define (as-read x)
  (cond
    [(pair? x) (cons (as-read (car x)) (as-read (cdr x)))]
    [(and (symbol? x)
          (not (gensym? x))
          (not (string=? (format "~s" x) (symbol->string x))))
     (make-name-text (symbol->string x))]
    [else x]))

(define (short-form x)
  (let ([s (format "~s" (as-read (as-held (form->datum x))))])
    (if (> (string-length s) 160)
        (string-append (substring s 0 157) "...")
        s)))

;; A form with its whole numbers as the compiler holds them: one written
;; from 2^63 up is the i64 that its bits are, as schwac says it.
(define (as-held x)
  (cond
    [(pair? x) (cons (as-held (car x)) (as-held (cdr x)))]
    [(and (integer? x) (exact? x) (> x 9223372036854775807)
          (< x 18446744073709551616))
     (- x 18446744073709551616)]
    [else x]))

;; Where each form that was read is in its file: a list, as the
;; reader made it, to what the reader knows of its place. A mistake's
;; line is found here, of the innermost form that is the definition's
;; own; a form that a macro wrote has none.
(define *form-sources* (make-weak-eq-hashtable))

;; The forms being expanded that are the definition's own, where the
;; innermost are the body of an inline function, which is written out
;; where it is called and may be another file's; or #f, where all are.
(define *own-forms* #f)

;; Returns the line of the innermost of the forms, the first of them,
;; that was read from a file; or #f, if none was.
(define (inner-line forms)
  (and (pair? forms)
       (let ([src (hashtable-ref *form-sources* (car forms) #f)])
         (if src
             (call-with-values
                 (lambda () (locate-source-object-source src #t #t))
               (case-lambda
                 [() #f]
                 [(path line char) line]))
             (inner-line (cdr forms))))))

;; Returns where a mistake is, "path:line", given where its definition
;; begins: the line is the innermost form's that is the definition's
;; own, if that is known and further on.
(define (where-within where)
  (let* ([n (string-length where)]
         [colon (let loop ([i (- n 1)])
                  (cond [(< i 0) #f]
                        [(char=? (string-ref where i) #\:) i]
                        [else (loop (- i 1))]))]
         [first (and colon (string->number (substring where (+ colon 1) n)))]
         [line (and first (inner-line (or *own-forms* *cur-forms*)))])
    (if (and line (> line first))
        (format "~a:~a" (substring where 0 colon) line)
        where)))

;; Expansion work belongs to one build or one session statement. A
;; retry or a new function uses what is left of the same allowance.
;; An embedding can supply a cancellation predicate for the build.
(define expansion-cancelled? (make-parameter (lambda () #f)))
(define *limits* #f)
(define *remaining* #f)
(define *until-poll* 0)
(define *expanding-macro* #f)

(define expansion-reset!
  (case-lambda
    [() (expansion-reset! 1048576 262144 32768 2097152)]
    [(macro unroll inline work)
     (set! *limits* (vector macro unroll inline work))
     (set! *remaining* (vector-copy *limits*))
     (set! *until-poll* 0)]))

(expansion-reset!)

;; Ordinary errors can lead to another attempt (a global initializer)
;; or leave one function out (a session import). An interrupted build
;; has to stop instead. Keep its diagnostic small even when a template
;; has duplicated a shared subtree many times.
(define-condition-type &expansion-stop &error
  make-expansion-stop expansion-stop?)

(define (expansion-stop what)
  (define (head x)
    (let ([s (symbol->string (id-name x))])
      (if (> (bytevector-length (string->utf8 s)) 80) "..." s)))
  (let loop ([forms *cur-forms*] [heads '()] [room 6])
    (cond
      [(or (null? forms) (zero? room))
       (let ([chain (cond
                      [(pair? heads)
                       (format "~%  expanding ~{~a~^ <- ~}" (reverse heads))]
                      [*expanding-macro* (format "~%  expanding ~a"
                                                 *expanding-macro*)]
                      [else ""])])
         (raise (condition (make-expansion-stop)
                           (make-who-condition 'schwa)
                           (make-message-condition
                            (string-append (error-prefix) what chain)))))]
      [(and (pair? (car forms)) (id? (caar forms)))
       (loop (cdr forms) (cons (head (caar forms)) heads) (- room 1))]
      [else (loop (cdr forms) heads room)])))

(define (limit-hit what limit)
  (expansion-stop (format "expansion limit: ~a (~a)" what limit)))

(define (expansion-charge! kind amount)
  (when (zero? *until-poll*)
    (when ((expansion-cancelled?)) (expansion-stop "expansion cancelled"))
    (set! *until-poll* 256))
  (set! *until-poll* (- *until-poll* 1))
  (let ([left (- (vector-ref *remaining* kind) amount)])
    (when (< left 0)
      (limit-hit (vector-ref '#(macro unroll inline work) kind)
                 (vector-ref *limits* kind)))
    (vector-set! *remaining* kind left)))

(define (macro-work!) (expansion-charge! 0 1))
(define (unroll-work!) (expansion-charge! 1 1))

;; Bound the host stack independently of the total work.
(define *macro-deep* 0)

(define-syntax in-macro
  (syntax-rules ()
    [(_ m body ...)
     (fluid-let ([*expanding-macro* (macro-name m)]
                 [*macro-deep* (+ *macro-deep* 1)])
       (when (> *macro-deep* 200) (limit-hit "macro depth" 200))
       body ...)]))

(define (error-prefix)
  (cond
    [*cur-fn*
     (format "~a~a: "
             (if (fn-where *cur-fn*)
                 (format "~a: " (where-within (fn-where *cur-fn*)))
                 "")
             (fn-name *cur-fn*))]
    [*cur-where* (format "~a: " (where-within *cur-where*))]
    [else ""]))

(define (schwa-error fmt . args)
  (let ([where (error-prefix)]
        [in (if (pair? *cur-forms*)
                (format "~%  in ~a" (short-form (car *cur-forms*)))
                "")]
        [around (if (and (pair? *cur-forms*) (pair? (cdr *cur-forms*)))
                    (format "~%  in ~a" (short-form (cadr *cur-forms*)))
                    "")])
    (errorf 'schwa "~a~a~a~a" where (apply format fmt (map as-read args)) in
            around)))

(define (schwa-error? c)
  (and (who-condition? c) (eq? (condition-who c) 'schwa)))

(define (recoverable? c)
  (and (schwa-error? c) (not (expansion-stop? c))))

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

;; The types of a number, and with them the types of a value. A vector
;; is 128 bits, which an instruction reads as lanes: a v128 is one whose
;; lanes aren't said, and a lanes type is one whose are, f32x4 being
;; four floats. To WebAssembly every one of them is a v128; the lanes
;; are schwa's, for the operators to choose an instruction by, and so
;; that floats aren't taken for whole numbers by mistake.
(define number-types '(i32 i64 f32 f64))
(define lanes-types (map car simd-shapes))

;; A reference is to something that isn't in memory: a function, a thing
;; of the host's that the module can't look inside, or an exception that
;; was caught. It is kept in a variable, a global or a table, and never
;; in memory; it is no number, and may be none (ref.null).
(define ref-types
  '(funcref externref exnref anyref eqref i31ref structref arrayref
            nullref nullfuncref nullexternref))
;; Two floats and three, and two whole numbers and three, are vectors
;; too, to the compiler in schwa, which builds a shader of the functions
;; that use them (schwa/shade.schwa). Here they are types that a
;; function can be said to take, and no more: this compiler builds
;; nothing of them.
(define short-lanes '(f32x2 f32x3 i32x2 i32x3))
(define value-types
  `(,@number-types v128 ,@lanes-types ,@short-lanes ,@ref-types))

;; A struct or an array that the collector keeps is a type by its
;; definition, which is what a variable of the type is said to be: a
;; reference to one, or none.
(define (gc-type? t) (or (structdef? t) (arraydef? t)))

;; A reference to a function of a signature, (ref null kind): one for
;; all the signatures that take and return the same, since WebAssembly
;; tells them apart by nothing else.
(define-record-type sigref (fields name params result lib seq (mutable id)))

(define *sigrefs* '())

(define (sigref-of sig)
  (let ([types (map cdr (sigdef-params sig))])
    (or (find (lambda (r)
                (and (equal? (sigref-params r) types)
                     (equal? (sigref-result r) (sigdef-result sig))))
              *sigrefs*)
        (let ([r (make-sigref (sigdef-name sig) types (sigdef-result sig)
                              (sigdef-lib sig) (next-seq!) #f)])
          (set! *sigrefs* (cons r *sigrefs*))
          r))))

;; A reference that can't be none, (ref x): one for each type that may
;; be none, so that two of them are told apart by eq?.
(define-record-type nonnull (fields base))

(define *nonnulls* (make-eq-hashtable))

(define (nonnull-of t)
  (cond
    [(nonnull? t) t]
    [(hashtable-ref *nonnulls* t #f)]
    [else (let ([n (make-nonnull t)])
            (hashtable-set! *nonnulls* t n)
            n)]))

;; Returns the type that a reference type is with none allowed.
(define (nullable-of t) (if (nonnull? t) (nonnull-base t) t))

;; A type that the module's types say: a struct, an array, or a
;; signature that a reference is to.
(define (type-def? t) (or (gc-type? t) (sigref? t)))

(define (value-type? t)
  (or (and (memq t value-types) #t) (type-def? t) (nonnull? t)
      (place? t) (nominal? t)))
(define (ref-type? t)
  (or (and (memq t ref-types) #t) (type-def? t) (nonnull? t)))

;; The kinds of reference that ref.null and (ref kind) name, and the
;; type that each is with none allowed. The last three are the types of
;; no reference at all: a none that is of every type below its kind.
(define ref-kinds
  '((func . funcref) (extern . externref) (exn . exnref)
    (any . anyref) (eq . eqref) (i31 . i31ref)
    (struct . structref) (array . arrayref)
    (none . nullref) (nofunc . nullfuncref) (noextern . nullexternref)))

;; Returns what a reference type is a reference to, as WAT names it in
;; (ref null x): a kind's word, or the definition of a type.
(define (ref-kind t)
  (let ([t (nullable-of t)])
    (if (type-def? t)
        t
        (car (find (lambda (k) (eq? (cdr k) t)) ref-kinds)))))

;; Returns the structs that a struct is a kind of, the nearest first.
(define (struct-ancestors d)
  (let ([parent (structdef-parent d)])
    (if parent (cons parent (struct-ancestors parent)) '())))

;; Whether a reference of type a is one of type b too, both with none
;; allowed. Every struct is a structref, and the structs it is a kind
;; of; every array an arrayref; those and an i31ref are eqrefs, which
;; can be told apart from one another; and every one of them is an
;; anyref. A reference to a function of a kind is a funcref. The type of
;; no reference is every type of its family.
(define (heap-subtype? a b)
  (or (eq? a b)
      (case b
        [(anyref)
         (or (gc-type? a)
             (and (memq a '(eqref i31ref structref arrayref nullref)) #t))]
        [(eqref)
         (or (gc-type? a)
             (and (memq a '(i31ref structref arrayref nullref)) #t))]
        [(structref) (or (structdef? a) (eq? a 'nullref))]
        [(arrayref) (or (arraydef? a) (eq? a 'nullref))]
        [(i31ref) (eq? a 'nullref)]
        [(funcref) (or (sigref? a) (eq? a 'nullfuncref))]
        [(externref) (eq? a 'nullexternref)]
        [else
         (cond
           [(structdef? b)
            (or (eq? a 'nullref)
                (and (structdef? a) (memq b (struct-ancestors a)) #t))]
           [(arraydef? b) (eq? a 'nullref)]
           [(sigref? b) (eq? a 'nullfuncref)]
           [else #f])])))

;; Whether a reference of type a is one of type b too. One that may be
;; none is never one that can't be.
(define (ref-subtype? a b)
  (and (or (nonnull? a) (not (nonnull? b)))
       (heap-subtype? (nullable-of a) (nullable-of b))))

;; Returns the narrowest type that references of types a and b both are,
;; or #f if they are of two families.
(define (ref-join a b)
  (cond
    [(ref-subtype? a b) b]
    [(ref-subtype? b a) a]
    [else
     (let* ([na (nullable-of a)]
            [nb (nullable-of b)]
            [wide (find (lambda (w) (and (heap-subtype? na w)
                                         (heap-subtype? nb w)))
                        `(,@(if (structdef? na) (struct-ancestors na) '())
                          structref arrayref eqref anyref funcref))])
       (and wide
            (if (and (nonnull? a) (nonnull? b)) (nonnull-of wide) wide)))]))
(define (lanes-type? t) (and (memq t lanes-types) #t))
(define (float-lanes? t) (and (memq t '(f32x4 f64x2)) #t))

;; Returns how many lanes a lanes type has.
(define (lanes-count t) (cadr (assq t simd-shapes)))

;; Returns the type of one lane's number, as a function takes or returns
;; it: a lane narrower than an i32 is an i32 there.
(define (lane-type t)
  (case t
    [(i8x16 i16x8 i32x4) 'i32]
    [(i64x2) 'i64]
    [(f32x4) 'f32]
    [else 'f64]))

;; Returns the lanes that a compare of t's lanes leaves: whole numbers
;; of the lanes' width, all ones where it held and zero where it didn't.
(define (mask-lanes t)
  (case t
    [(f32x4) 'i32x4]
    [(f64x2) 'i64x2]
    [else t]))

;; Returns the type that WebAssembly has for a type of schwa's.
(define (wasm-type t)
  (cond [(lanes-type? t) 'v128]
        [(memq t short-lanes) 'v128]
        [(place? t) (place-word t)]
        [(nominal? t) 'i32]
        [(type-def? t) `(ref null ,t)]
        [(nonnull? t) `(ref ,(ref-kind t))]
        [else t]))

;; Returns the one type that a and b both are, or #f if they are two.
;; A v128 is any lanes, so beside a lanes type it is those lanes; two
;; lanes types are two types. Several values are one type if each is.
(define (unify-types a b)
  (cond
    [(equal? a b) a]
    [(and (pair? a) (pair? b))
     (and (= (length a) (length b))
          (let ([ts (map unify-types a b)])
            (and (for-all values ts) ts)))]
    [(and (eq? a 'v128) (lanes-type? b)) b]
    [(and (eq? b 'v128) (lanes-type? a)) a]
    [(or (pair? a) (pair? b)) #f]
    ;; of two places of one thing, the one that may be none if either
    ;; may; of two where one goes up to the other, the other's; of two
    ;; kinds of one family, the family's; of a place and a number, the
    ;; place
    [(and (place? a) (place? b))
     (let ([wide (cond [(place-up? a b) b]
                       [(place-up? b a) a]
                       [else (place-join a b)])])
       (and wide
            (if (or (place-maybe? a) (place-maybe? b))
                (place-or-none wide)
                wide)))]
    ;; of two references, the one that the other is too, or failing
    ;; that the narrowest type that both are
    [(and (ref-type? a) (ref-type? b)) (ref-join a b)]
    [else #f]))

;; Whether a value of a type is never none: a reference or a place that
;; is always one. A variable, a field or an element that begins as 0
;; would be none, so there is none of such a type.
(define (never-none? t)
  (or (nonnull? t) (and (place? t) (not (place-maybe? t)))))

;; Whether a value of type a can stand where one of type b is wanted. A
;; reference stands where one of a wider type is wanted, and not the
;; other way: that takes a cast.
(define (type-fits? a b)
  (cond
    [(and (pair? a) (pair? b))
     (and (= (length a) (length b)) (for-all type-fits? a b))]
    [(or (pair? a) (pair? b)) #f]
    [(eq? a b) #t]
    [(or (and (eq? a 'v128) (lanes-type? b))
         (and (eq? b 'v128) (lanes-type? a)))
     #t]
    ;; a place stands where a place of the same thing is wanted, or of
    ;; what it begins as; one that may be none, where such a place is
    [(place? a)
     (and (place? b) (place-up? a b)
          (or (place-maybe? b) (not (place-maybe? a))))]
    [else (and (ref-type? a) (ref-type? b) (ref-subtype? a b))]))
(define (int-type? t) (and (memq t '(i32 i64)) #t))
(define (float-type? t) (and (memq t '(f32 f64)) #t))

;; A place is where a thing is in the module's memory, (@ f32) or (@
;; shot): an address that says what is there, and to WebAssembly an
;; i32. (@? shot) is a place of a shot, or none. What it is of is a
;; layout's definition, the word that a field's type is written by, or
;; a place's type, of a place of a place. There is one type for each,
;; so two are the same if they are one record.
(define-record-type place (fields of maybe? memory))

;; what -> ((memory . (the place . or none)) ...), the memory #f for the
;; module's own
(define *places* (make-eq-hashtable))

(define (at-type-in of maybe? memory)
  (let* ([all (hashtable-ref *places* of '())]
         [both (cond
                 [(assq memory all) => cdr]
                 [else
                  (let ([both (cons (make-place of #f memory)
                                    (make-place of #t memory))])
                    (hashtable-set! *places* of
                                    (cons (cons memory both) all))
                    both)])])
    (if maybe? (cdr both) (car both))))

;; Returns the type of a place in the module's own memory.
(define (at-type of maybe?) (at-type-in of maybe? #f))

;; The type of the number that a place is kept as: an address's, which
;; is an i64 in a memory of 64-bit addresses.
(define (place-word t)
  (if (and (place? t) (place-memory t) (memdef-wide? (place-memory t)))
      'i64
      'i32))

;; Returns a place's type where a place is kept in memory, a word of
;; four bytes: a place of a place, and a field. One of eight is not.
(define (place-kept t)
  (when (eq? (place-word t) 'i64)
    (schwa-error "~a is a place in a memory of 64-bit addresses, which \
                  no memory keeps"
                 (type-label t)))
  t)

;; Returns the type of a place of what t is a place of, in a memory:
;; (@ bird flock). A place there is never none.
(define (at-in t memory) (at-type-in (place-of t) #f memory))

;; Returns the type of a place of what t is a place of, where t is,
;; that can't be none; and that may be.
(define (place-sure t) (at-type-in (place-of t) #f (place-memory t)))
(define (place-or-none t) (at-type-in (place-of t) #t (place-memory t)))

;; Whether two places' types are of the same thing in the same memory,
;; whether or not either may be none.
(define (same-place? a b)
  (and (eq? (place-of a) (place-of b))
       (eq? (place-memory a) (place-memory b))))

;;; A layout may begin as another does, (layout fn (sub def) ...): the
;;; other is its base. And a layout may be one of several, a sum:
;;; (sum-layout (def d) (def.kind d) [def-fn fn] ...) says which
;;; layouts a def is, and by what number each is told. The layout that
;;; is one of several is the family, and each of those a kind.
(define *layout-base* (make-eq-hashtable))  ; a layout -> its base
(define *layout-subs* (make-eq-hashtable))  ; a layout -> those it is the
                                            ; base of, the last first
;; A family maps to (teller . ((kind number ...) ...)) in source
;; order. A sealed teller is the private field itself.
(define *sums* (make-eq-hashtable))
(define *kind-family* (make-eq-hashtable))  ; a kind -> its family

(define (layout-base l) (hashtable-ref *layout-base* l #f))
(define (sum-of l) (hashtable-ref *sums* l #f))
(define (family-of l) (hashtable-ref *kind-family* l #f))

(define (sealed-tag l)
  (let ([s (sum-of (or (family-of l) l))])
    (and s (op? (car s)) (car s))))

;; An inherited operator keeps its field maker under a new name.
;; Zero-size fields can share a byte offset.
(define (tag-field? f)
  (let ([tag (sealed-tag (car (hashtable-ref *field-places* f #f)))])
    (and tag
         (eq? (car (hashtable-ref *field-makers* f #f))
              (car (hashtable-ref *field-makers* tag #f))))))

;; Earlier definitions must not have constructed an untagged record,
;; embedded one, or already named its tag.
(define *before-seal* (make-eq-hashtable))

(define (before-seal! l)
  (when (and (layout-def? l) (layout-def-lib l)
             (lib-checked? (layout-def-lib l)) (not (sealed-tag l)))
    (hashtable-set! *before-seal* l #t)))

;; Whether a record of layout k begins as one of layout f does: f is k,
;; or a base of it. A field of f is read of such a record.
(define (layout-begins? k f)
  (and k (or (eq? k f) (layout-begins? (layout-base k) f))))

;; Whether a place of a k is taken where a place of an f is wanted: k
;; begins as f does, or is one of f's kinds, or goes up to either so.
(define (layout-up? k f)
  (and k (or (eq? k f)
             (layout-up? (layout-base k) f)
             (layout-up? (family-of k) f))))

;; The nearest layout that a place of a k and a place of an f both go
;; up to, or #f: of two kinds of a family, the family.
(define (layout-join k f)
  (and k (or (and (layout-up? f k) k)
             (layout-join (layout-base k) f)
             (layout-join (family-of k) f))))

;; The type of a place that places of types a and b both go up to,
;; which can't be none; or #f.
(define (place-join a b)
  (and (eq? (place-memory a) (place-memory b))
       (layout-def? (place-of a)) (layout-def? (place-of b))
       (let ([l (layout-join (place-of a) (place-of b))])
         (and l (at-type-in l #f (place-memory a))))))

;; Whether a place of type a is taken where one of type b is wanted,
;; but for which of them may be none: they are of the same thing, or of
;; a layout that goes up to b's, in the same memory. Only the place
;; itself goes up: a place of a place is of that place.
(define (place-up? a b)
  (and (eq? (place-memory a) (place-memory b))
       (or (eq? (place-of a) (place-of b))
           (and (layout-def? (place-of a)) (layout-def? (place-of b))
                (layout-up? (place-of a) (place-of b))))))

;;; A layout may take types: (layout (vec T) [data (@? T)] ...) names
;;; them in its head, and (vec shot) is that layout of shots. A function
;;; may be written for any type, (any T) first in its body, and what a
;;; call gives it says what T is there. So what a place is of may be two
;;; things more: a layout with the types it is of, and a name that
;;; stands for a type not yet said. There is one record of each, as of
;;; a place's type, so that two types are the same if they are one.
(define-record-type tvar (fields name))
(define-record-type applied (fields layout args))

(define *tvars* (make-eq-hashtable))    ; name -> the one tvar
(define (tvar-of name)
  (or (hashtable-ref *tvars* name #f)
      (let ([t (make-tvar name)])
        (hashtable-set! *tvars* name t)
        t)))

(define *applieds* (make-eq-hashtable)) ; layout -> ((args . applied) ...)
(define (applied-of layout args)
  (let ([all (hashtable-ref *applieds* layout '())])
    (cond
      [(find (lambda (a) (for-all eq? (car a) args)) all) => cdr]
      [else
       (let ([a (make-applied layout args)])
         (hashtable-set! *applieds* layout (cons (cons args a) all))
         a)])))

;; The names in a layout's head, in order: none, of most layouts.
(define *layout-params* (make-eq-hashtable))
(define (layout-params d) (hashtable-ref *layout-params* d '()))

;; The layout that a thing is a record of, or #f.
(define (thing-layout of)
  (cond [(layout-def? of) of]
        [(applied? of) (applied-layout of)]
        [else #f]))

;; The names of types that are in scope and not known: those of the
;; layout being defined, or of the function whose code is being made.
;; And those that are known, each with the thing it is, where a call is
;; being written out: ((name . thing) ...).
(define *any-names* '())
(define *any-env* '())

(define (any-not-known name)
  (schwa-error "~a is any type here, and nothing is known of it: a \
                function knows what it is where it is written out (func \
                inline)"
               name))

;; Whether a type has a name in it that stands for a type; and whether
;; it has this one.
(define (any-in? t)
  (cond [(pair? t) (exists any-in? t)]
        [(place? t) (thing-any? (place-of t))]
        [else #f]))
(define (thing-any? of)
  (cond [(tvar? of) #t]
        [(applied? of) (exists thing-any? (applied-args of))]
        [(place? of) (any-in? of)]
        [else #f]))
(define (names-any? t name)
  (let in ([of t])
    (cond [(pair? of) (exists in of)]
          [(place? of) (in (place-of of))]
          [(tvar? of) (eq? (tvar-name of) name)]
          [(applied? of) (exists in (applied-args of))]
          [else #f])))

;; A type with the things that its names stand for, as `env` has them,
;; ((name . thing) ...). The name of one that env has none for is left
;; in *any-missed*.
(define *any-missed* #f)
(define (subst-type t env)
  (cond [(pair? t) (map (lambda (x) (subst-type x env)) t)]
        [(place? t)
         (at-type-in (subst-thing (place-of t) env) (place-maybe? t)
                     (place-memory t))]
        [else t]))
(define (subst-thing of env)
  (cond [(tvar? of)
         (cond [(assq (tvar-name of) env) => cdr]
               [else (set! *any-missed* (tvar-name of)) of])]
        [(applied? of)
         (applied-of (applied-layout of)
                     (map (lambda (x) (subst-thing x env))
                          (applied-args of)))]
        [(place? of) (subst-type of env)]
        [else of]))

;; What a thing is called in a mistake.
(define (thing-label of)
  (cond [(layout-def? of) (format "~a" (layout-def-name of))]
        [(applied? of)
         (format "(~a~a)" (layout-def-name (applied-layout of))
                 (apply string-append
                        (map (lambda (x) (string-append " " (thing-label x)))
                             (applied-args of))))]
        [(tvar? of) (format "~a" (tvar-name of))]
        [(place? of) (type-label of)]
        [else (format "~a" of)]))

;; The memories that are a shader's, buffers of the GPU's, and its
;; textures; and of each memory that says what it holds, the type of a
;; place of that in it and how many, or #f if it says no number.
(define *shader-memories* (make-eq-hashtable))
(define *shader-textures* (make-eq-hashtable))
(define *memory-holds* (make-eq-hashtable))  ; memory -> (type . count)

;; Whether a place is kept as the number of a word: in a shader's
;; memory, which is words, of a thing that is whole words. Any other
;; place is kept as the number of a byte, which in a memory of
;; WebAssembly's is its address.
(define (place-words? t)
  (let ([m (place-memory t)])
    (and m (hashtable-ref *shader-memories* m #f)
         (zero? (mod (place-size t) 4)))))

;; How far one thing moves a place: so many of what the place is kept
;; as the number of, bytes or words.
(define (place-step t)
  (if (place-words? t) (quotient (place-size t) 4) (place-size t)))

;; How many bytes a field of each word is.
(define word-sizes
  '((u8 . 1) (i8 . 1) (u16 . 2) (i16 . 2) (i32 . 4) (f32 . 4) (i64 . 8)
    (f64 . 8) (v128 . 16) (i8x16 . 16) (i16x8 . 16) (i32x4 . 16)
    (i64x2 . 16) (f32x4 . 16) (f64x2 . 16)))

;; How many bytes what a place is of takes.
(define (place-size t)
  (let ([of (place-of t)])
    (cond
      [(thing-layout of) => layout-def-size]
      [(place? of) 4]
      [(tvar? of) (any-not-known (tvar-name of))]
      [else (cdr (assq of word-sizes))])))

(define (place-form? t)
  (and (pair? t) (list? t) (or (named? (car t) '@) (named? (car t) '@?))
       (not (lookup (car t)))))

;; Returns the type that (@ type) names, and (@? type); and (@ type
;; memory), of a place in a memory that is named. What would be none
;; there is the first thing in it, so no place in another memory may be
;; none.
(define (place-type-of t)
  (unless (<= 2 (length t) 3)
    (schwa-error "a place's type is (@ type): (@ f32), (@ shot) of a \
                  layout, or a place of a place"))
  (let* ([maybe? (named? (car t) '@?)]
         [type (place-thing (cadr t) maybe?)])
    (if (= (length t) 3)
        (let ([m (and (id? (caddr t)) (lookup (caddr t)))])
          (unless (and m (memdef? m))
            (schwa-error "a place's type in a memory is (@ type memory), \
                          and ~a is no memory"
                         (short-form (caddr t))))
          (when maybe?
            (schwa-error "a place in another memory than the module's own \
                          is never none: 0 there is the first thing in it"))
          (at-in type m))
        type)))

;; The layout that a name is of, or #f: the one being defined by its
;; own name, before it has it.
(define (layout-named id)
  (and (id? id)
       (if (and *layout-in-hand*
                (eq? (id-name id) (layout-def-name *layout-in-hand*)))
           *layout-in-hand*
           (let ([d (lookup id)])
             (and d (layout-def? d) d)))))

;; Whether a form is a layout that takes types with types after it,
;; (vec shot); and the thing that it then names.
(define (applied-form? what)
  (and (pair? what) (list? what)
       (let ([d (layout-named (car what))])
         (and d (pair? (layout-params d))))))

(define (takes-types d)
  (schwa-error "~a is a layout that takes types: it is ~a"
               (layout-def-name d)
               (cons (layout-def-name d) (layout-params d))))

(define (applied-thing what)
  (let ([d (layout-named (car what))])
    (unless (= (length (cdr what)) (length (layout-params d)))
      (takes-types d))
    (applied-of d (map (lambda (x) (place-of (place-thing x #f)))
                       (cdr what)))))

;; Returns the type of a place of what a form names, which may be none
;; if `maybe?`: a layout, what a field of a layout can be, or a place's
;; type.
(define (place-thing what maybe?)
  (let* ([d (and (id? what)
                 ;; the layout that is being defined, by its name
                 (if (and *layout-in-hand*
                          (eq? (id-name what)
                               (layout-def-name *layout-in-hand*)))
                     *layout-in-hand*
                     (lookup what)))])
    (cond
      ;; a place of a place: that one's type is written out, or is a
      ;; name that a library gave it
      [(place-form? what)
       (at-type (place-kept (place-type-of what)) maybe?)]
      ;; a layout that takes types, with the types it is of
      [(applied-form? what) (at-type (applied-thing what) maybe?)]
      ;; a name that stands for a type: known, or not yet
      [(and (id? what) (assq (id-name what) *any-env*))
       => (lambda (b) (at-type (cdr b) maybe?))]
      [(and (id? what) (memq (id-name what) *any-names*))
       (at-type (tvar-of (id-name what)) maybe?)]
      [(and d (talias? d) (place? (talias-type d)))
       (at-type (place-kept (talias-type d)) maybe?)]
      [(not (id? what))
       (no-type what "a place's type is (@ type): (@ f32), (@ shot) of a \
                      layout, or a place of a place")]
      [(and d (layout-def? d))
       (when (pair? (layout-params d)) (takes-types d))
       (at-type d maybe?)]
      [else
       (let ([word (if (and d (talias? d)) (talias-type d) (id-name what))])
         (cond
           [(and (symbol? word) (assq word word-sizes))
            (at-type word maybe?)]
           ;; in a layout's field, a name that nothing defines yet is
           ;; taken for a layout that the library defines further on
           [(and (not d) *layout-in-hand*)
            (at-type (promise-layout! (id-name what)) maybe?)]
           [(unknown? what)
            (not-a "" what " is not defined" wants-thing '())]
           [else
            (schwa-error "(@ ~a): a place is of a layout's record, of \
                          what a field of one can be, or of a place"
                         (id-name what))]))])))

;; Returns the value type that t names: itself, or what an alias stands
;; for ((alias paint i64) lets a signature say what a number is for).
(define (resolve-type t)
  (cond
    [(place-form? t) (place-type-of t)]
    ;; (ref null x) is a reference to an x, or none; (ref x) is one that
    ;; can't be none. x is a struct's or an array's name, a signature's,
    ;; for a reference to a function of the kind, or a kind's word.
    [(and (pair? t) (named? (car t) 'ref) (list? t)
          (or (= (length t) 2)
              (and (= (length t) 3) (named? (cadr t) 'null))))
     (let* ([x (car (last-pair t))]
            [d (and (id? x) (lookup x))]
            [base (cond
                    [(and d (gc-type? d)) d]
                    [(and d (sigdef? d)) (sigref-of d)]
                    [(and (id? x) (assq (id-name x) ref-kinds)) => cdr]
                    [else (schwa-error "~a is not a kind of reference"
                                       (short-form x))])])
       (if (= (length t) 2) (nonnull-of base) base))]
    [(and (id? t) (value-type? (id-name t))) (id-name t)]
    [(and (id? t) (lookup t))
     => (lambda (d)
          (cond
            [(talias? d) (talias-type d)]
            [(sigdef? d) (signature-type d)]
            [(handledef? d) d]
            [(gc-type? d) d]
            [else (schwa-error "~s is not a type" (id-name t))]))]
    [(type-hint t)
     => (lambda (hint)
          (schwa-error "~a is not a type~a" (short-form t) hint))]
    [else (not-a "" t " is not a type" wants-type '())]))

;; What is said after a form that is no type, of one that is written as
;; something else: several results, and a signature's name; or #f.
(define (type-hint form)
  (cond
    [(not (and (pair? form) (list? form))) #f]
    [(named? (car form) 'values)
     (format ": several results are a list, ~a" (short-form (cdr form)))]
    [(named? (car form) 'func)
     (let ([x (find (lambda (x) (and (pair? x) (named? (car x) 'values)))
                    (cdr form))])
       (and x (type-hint x)))]
    [(and (named? (car form) 'function) (= (length form) 2)
          (id? (cadr form)) (sigdef? (lookup (cadr form))))
     (format ": ~a by itself is the type" (id-name (cadr form)))]
    [else #f]))

;;; ---------------------------------------------------------------- layers
;;; A library is of a layer, a whole number from 0 up, and names nothing
;;; of a layer above its own: it imports only libraries of its own layer
;;; and of the layers below it. A module's top file, which is an app's
;;; or a game's or a test's, has no layer: it is above them all, and
;;; nothing imports it. That is the whole rule, and it is schwa's, not
;;; a stack's: a layer's number means the same in every library.
;;;
;;; The rule is about names. A lower layer still calls up, through a hook
;;; that a library above it fills, without naming who answers.

;; Whether x is a layer's number.
(define (layer? x)
  (and (integer? x) (exact? x) (<= 0 x #x7fffffff)))

;; Returns a layer as a message says it; #f is a module's top file's,
;; which has none.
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
          (mutable ready?)      ; loaded, exports and all
          module?               ; a module's top file, and no library
          checked?              ; profile clauses, or #f outside checked code
          uninterruptible?))    ; it finishes before a stop

(define *lib* #f)                       ; the library being loaded

;; What schwa itself defines (ops.ss, prelude.schwa), which every library
;; can name.
(define *prelude* (make-eq-hashtable))

;; Returns what name means in a library's code, or #f.
(define (lib-ref lib name)
  (or (and lib (hashtable-ref (lib-scope lib) name #f))
      (hashtable-ref *prelude* name #f)))

(define (lib-label lib)
  (if lib (format "~s" (as-read (lib-name lib))) "schwa"))

;;; ---------------------------------------------------------------- definitions

(define-record-type fn
  (fields name
          (mutable params)      ; ((name . type) ...), ABI order
          views                 ; parameters before slice and owner lowering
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
;; One that the host gives has the names it is imported by, and no first
;; value of the module's.
(define-record-type gvar
  (fields name type (mutable init) mutable? lib seq (mutable id) import))
(define-record-type konst (fields name (mutable value) lib))
;; A macro's rules are ((pattern template ...) ...), tried in order.
(define-record-type macro (fields name rules lib))
;; An operator's proc takes its operands as nodes and returns a node, so
;; that it can choose an instruction by their types. One that names a
;; place in memory has a setter too, for set!. The operators are schwa's
;; own (ops.ss) and a layout's fields.
(define-record-type op (fields name proc setter lib))
(define-record-type talias (fields name type lib))
;; A signature names a type and the form that calls one of its values.
;; In a checked module the declaration itself is the type, just as for
;; handles. A low-level signature still calls through a raw table index.
(define-record-type sigdef (fields name params result lib))
(define-record-type handledef (fields name lib linear?))

(define (linear-handle? t)
  (and (handledef? t) (handledef-linear? t)))

(define (signature-type d)
  (if (and (sigdef-lib d) (lib-checked? (sigdef-lib d))) d 'i32))

(define (nominal? t) (or (handledef? t) (sigdef? t)))

(define (nominal-def d)
  (cond
    [(and (talias? d) (nominal? (talias-type d))) (talias-type d)]
    [(handledef? d) d]
    [(and (sigdef? d) (eq? (signature-type d) d)) d]
    [else #f]))

(define (raw-interface! params result)
  (when (or (exists (lambda (p) (nominal? (cdr p))) params)
            (if (pair? result) (exists nominal? result) (nominal? result)))
    (schwa-error "S5004: a nominal value cannot cross a raw interface")))

;; An untyped funcref or a raw table entry would make a function
;; callable with its representation alone.
(define (raw-function! f)
  (raw-interface! (fn-params f) (fn-result f)))

;; A layout's own name stands for the names it defines, where names are
;; listed: in an export, an only, an except; and (size-of name) is its
;; size.
;; Where it is a field of another layout, it is at a multiple of
;; `align` bytes: what its biggest field is at.
(define-record-type layout-def
  (fields name (mutable names) (mutable size) lib (mutable align)))

;; A checked record's nominal identity also keys its release plan.
;; It is a different kind of definition on export, so ordinary layout
;; operations (inheritance, field listing and size queries) cannot use it.
(define-record-type opaque-layout (fields declaration))

;; The layout that is being defined, or #f: a field of it may be a place
;; of its own record, (@ node) in node, before the layout has its name.
(define *layout-in-hand* #f)

;; The layouts that a field has named a place of ahead of their own
;; definitions, (@ later) before (layout later ...): each a definition
;; with no fields yet, which its layout then fills, and where it was
;; first named. So two layouts may name each other. One that its
;; library never defines is a mistake, said when the library has been
;; read.
(define *promised* '())                 ; ((layout . where) ...)

;; Returns the layout that the library being loaded has promised by a
;; name, or #f; and has it promised no longer, if `take?`.
(define (promised-layout name take?)
  (let ([found (find (lambda (p)
                       (and (eq? (layout-def-lib (car p)) *lib*)
                            (eq? (layout-def-name (car p)) name)))
                     *promised*)])
    (when (and found take?) (set! *promised* (remq found *promised*)))
    (and found (car found))))

(define (layout-promised? l) (and (assq l *promised*) #t))

(define (promise-layout! name)
  (or (promised-layout name #f)
      (let ([l (make-layout-def name '() 0 *lib* 1)])
        (set! *promised* (append *promised* (list (cons l *cur-where*))))
        l)))
;; A tag is a kind of exception: the name that a throw and a catch
;; share, and the values that one carries, as ((name . type) ...).
;; A tag that the host gives has the names it is imported by.
(define-record-type tagdef
  (fields name params lib seq import (mutable id)))
;; A table holds references of one type, by number: its size as the
;; module starts, and the most it may grow to, or #f. One that the host
;; gives has the names it is imported by. `placed` is what is in it as
;; the module starts, as ((place function ...) ...), last first.
(define-record-type tabledef
  (fields name type size most lib seq (mutable id) wide? import
          (mutable placed)))
;; Elements kept aside: functions that are in no table until code puts
;; them in one.
(define-record-type elemdef (fields name fns lib seq (mutable id)))
;; Data that is kept aside: bytes that are in no memory until code puts
;; them there.
(define-record-type aside (fields name bytes lib seq (mutable id)))
;; A struct that the collector keeps: its fields as written, until they
;; are first wanted, and then as (name storage type get) each: what the
;; type's definition says of the field, the type of its value, and the
;; instruction that reads it. `names` is the operators that read and set
;; the fields, which the struct's own name stands for where names are
;; listed, as a layout's does.
(define-record-type structdef
  (fields name (mutable fields) (mutable ready?) names lib seq
          (mutable id) parent where))
;; An array that the collector keeps: its elements' type, the same way.
(define-record-type arraydef
  (fields name (mutable elem) (mutable ready?) lib seq (mutable id)
          where))
;; A memory besides the module's own: its pages as the module starts,
;; the most it may grow to, or #f, and whether its addresses are i64.
;; One that the host gives has the names it is imported by.
(define-record-type memdef
  (fields name wide? pages most lib seq (mutable id) import))

(define (def-lib d)
  (cond [(fn? d) (fn-lib d)]
        [(gvar? d) (gvar-lib d)]
        [(konst? d) (konst-lib d)]
        [(macro? d) (macro-lib d)]
        [(op? d) (op-lib d)]
        [(talias? d) (talias-lib d)]
        [(sigdef? d) (sigdef-lib d)]
        [(handledef? d) (handledef-lib d)]
        [(layout-def? d) (layout-def-lib d)]
        [(opaque-layout? d) (layout-def-lib (opaque-layout-declaration d))]
        [(tagdef? d) (tagdef-lib d)]
        [(tabledef? d) (tabledef-lib d)]
        [(aside? d) (aside-lib d)]
        [(memdef? d) (memdef-lib d)]
        [(structdef? d) (structdef-lib d)]
        [(arraydef? d) (arraydef-lib d)]
        [(elemdef? d) (elemdef-lib d)]
        [(sigref? d) (sigref-lib d)]))

(define *seq* 0)

(define (next-seq!)
  (set! *seq* (+ *seq* 1))
  *seq*)

;; What a session has defined in the statement it is at, as (name old
;; new) each, newest first, old being #f for a name that is new; or #f
;; where no session is being built (piece.ss). A session's own library
;; may define a name again, which no file may.
(define *session-defs* #f)

;; Defines name in the library being loaded, or in schwa itself while
;; none is.
;; The functions that were declared as hooks, each for good: one that
;; has its body no longer says that it was one. And whether the
;; definition being made is a hook's body, said with impl: any other
;; function of a hook's name is a mistake.
(define *declared-hooks* (make-eq-hashtable))
(define *implementing* #f)

(define (hook-declared? d)
  (and (fn? d) (hashtable-ref *declared-hooks* d #f)))

(define (def! name d)
  (cond
    [(not (symbol? name)) (schwa-error "~s is not a name" name)]
    [(or (own-word? name) (and *lib* (hashtable-ref *prelude* name #f)))
     (schwa-error "~s is schwa's own, and can't be defined: \
                   schwa/words.schwa and meta/prelude.schwa say its words"
                  name)]
    [(not *lib*)
     (when (hashtable-ref *prelude* name #f)
       (schwa-error "~s is defined twice" name))
     (hashtable-set! *prelude* name d)]
    [(hashtable-ref (lib-scope *lib*) name #f)
     => (lambda (old)
          (cond
            ;; a function of a hook's name, which is not the hook said
            ;; again: it would take the hook's place unasked, or be
            ;; thought to
            [(and (hook-declared? old) (fn? d) (not *implementing*)
                  (not (fn-hook? d)))
             (schwa-error "~s is a hook of ~a: (impl (~s ...) ...) gives \
                           it its body"
                          name (lib-label (def-lib old)) name)]
            [(not (eq? (def-lib old) *lib*))
             (schwa-error "~a" (imported-said name old))]
            [*session-defs*
             (set! *session-defs* (cons (list name old d) *session-defs*))
             (hashtable-set! (lib-defs *lib*) name d)
             (hashtable-set! (lib-scope *lib*) name d)]
            [else (schwa-error "~s is defined twice" name)]))]
    [else
     (when *session-defs*
       (set! *session-defs* (cons (list name #f d) *session-defs*)))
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
;;;   - and a word that the template says is its user's, with (user word
;;;     ...) as its first form, is what the word means where the macro
;;;     was used: a variable there, or a block's name, that the macro
;;;     reads, sets or makes for its user. A word that is neither the
;;;     macro's own nor said to be its user's is a mistake, even where
;;;     the user happens to have something of that name: a macro never
;;;     takes a name by accident.
;;;
;;; A name that a template joins from parts, body-<field>, is the
;;; macro's library's if it has one of that name, and else its user's.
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
          idents                ; the names its template wrote: symbol ->
                                ; identifier
          (mutable user)        ; the words its template says are its
                                ; user's
          (mutable joined)))    ; the names its template joined from parts

(define-record-type ident (fields name expn))

(define *serial* 0)

(define (make-expn* m head)
  (set! *serial* (+ *serial* 1))
  (make-expn (macro-name m) (macro-lib m)
             (and (ident? head) (ident-expn head))
             *serial* (make-eq-hashtable) '() '()))

;; A source macro always has a name. Only the compiler can generate
;; these identifiers, even in an ordinary library with a macro named
;; checked. Each binder receives an independent expansion identity.
(define (private-in name lib)
  (set! *serial* (+ *serial* 1))
  (make-ident name (make-expn #f lib #f *serial* (make-eq-hashtable) '() '())))

(define (compiler-private? id)
  (and (ident? id) (ident-expn id) (not (expn-macro (ident-expn id)))))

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
        [(gensym? x) (string->symbol (symbol->string x))]
        [(pair? x) (cons (form->datum (car x)) (form->datum (cdr x)))]
        [else x]))

;; The library whose code is being read where that is not the function
;; being expanded: an inline function's, written out where it is called,
;; or data's, placed when it is first used.
(define *code-lib* #f)

;; The library whose own code is being read: the function's being
;; expanded, or the one being loaded.
(define (base-lib)
  (cond [*code-lib*]
        [*cur-fn* (fn-body-lib *cur-fn*)]
        [else *lib*]))

;; Returns the identifier with id's name where id's macro was used.
(define (use-site-id id)
  (let ([outer (expn-outer (ident-expn id))])
    (if outer
        (expn-ident outer (ident-name id))
        (ident-name id))))

;; Refuses a word that a template wrote and that is nothing of its
;; macro's, where its user has something of the name: the macro would
;; take it without having said so.
(define (not-taken! id)
  (unless (memq (ident-name id) (expn-joined (ident-expn id)))
    (schwa-error "the macro ~s wrote ~s, which is no word of its own: if \
                  it means its user's, its template begins (user ~s)"
                 (expn-macro (ident-expn id)) (ident-name id)
                 (ident-name id))))

;; Whether a name is a word of schwa's own: a form that the expander
;; knows itself, or an instruction.
(define (own-word? name)
  (and (or (hashtable-ref *special* name #f)
           (hashtable-ref *instrs* name #f)
           (hashtable-ref *memory-instrs* name #f)
           (hashtable-ref *lane-instrs* name #f)
           (hashtable-ref *atomic-instrs* name #f))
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
         [else
          (let-values ([(what at) (resolve (use-site-id id) vars)])
            (when what (not-taken! id))
            (values what at))]))]))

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
;;;
;;; A template may begin (user word ...): those words are then its
;;; user's, as if the user had written them where the macro is used.
;;;
;;; A symbol of a template may hold variables in angle brackets,
;;; body-<field>: it is then the name made by writing what each took,
;;; a name, a number or a string, in its place. A string may hold them
;;; the same way, "the <field>s".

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
  (when (pair? p) (macro-work!))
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
            (let ([n (- (length form) after)] [vars (pattern-vars (car p))])
              ;; Reserve the whole table up front. Stop at the first
              ;; mismatch, just as the compiler in Schwa does.
              (expansion-charge! 0 (* n (+ 1 (length vars))))
              (let loop ([k n] [rest form] [rows '()])
                (cond
                  [(zero? k)
                   (let ([each (reverse rows)])
                     (define (column v)
                       (define (item b) (cdr (assq v b)))
                       (cons v (make-multi (map item each))))
                     (match (cddr p) rest (append (map column vars) binds)))]
                  [(match (car p) (car rest) '())
                   => (lambda (row)
                        (loop (- k 1) (cdr rest) (cons row rows)))]
                  [else #f])))))]
    [(pair? form)
     (let ([binds (match (car p) (car form) binds)])
       (and binds (match (cdr p) (cdr form) binds)))]
    [else #f]))

;; Returns the symbols of a template, and its strings, which may hold
;; variables in angle brackets.
(define (template-symbols t)
  (cond [(or (symbol? t) (string? t)) (list t)]
        [(pair? t) (append (template-symbols (car t))
                           (template-symbols (cdr t)))]
        [else '()]))

;; Returns the text of a template's symbol or string once what its
;; variables took is written into it, <variable> by <variable>, or #f
;; if it holds none.
(define (joined-text text binds e)
  (let ([n (string-length text)])
    (define (part from)
      ;; the variable between a < at `from` and the next >, if it is one
      (let find ([i (+ from 1)])
        (cond
          [(= i n) #f]
          [(char=? (string-ref text i) #\>)
           (let ([b (assq (string->symbol (substring text (+ from 1) i))
                          binds)])
             (and b (cons b (+ i 1))))]
          [else (find (+ i 1))])))
    (define (text-of b)
      (let ([x (cdr b)])
        (cond
          [(multi? x)
           (schwa-error "the macro ~s: ~s took many, and wants ... after \
                         it"
                        (expn-macro e) (car b))]
          [(id? x) (symbol->string (id-name x))]
          [(string? x) x]
          [(and (number? x) (exact? x)) (number->string x)]
          [else
           (schwa-error "the macro ~s: ~a is no part of a name" (expn-macro e)
                        (short-form x))])))
    (define (bytes text) (bytevector-length (string->utf8 text)))
    (let loop ([i 0] [from 0] [parts '()])
      (cond
        [(= i n)
         (and (pair? parts)
              (let ([end (substring text from n)])
                (expansion-charge! 0 (bytes end))
                (apply string-append (reverse (cons end parts)))))]
        [(and (char=? (string-ref text i) #\<) (part i))
         => (lambda (found)
              (let ([a (substring text from i)] [b (text-of (car found))])
                (expansion-charge! 0 (+ (bytes a) (bytes b)))
                (loop (cdr found) (cdr found) (cons* b a parts))))]
        [else (loop (+ i 1) from parts)]))))

;; Returns a template written out for one use of its macro: its
;; variables as what they took, its user's words as the user would have
;; written them, and its own words as identifiers of the use.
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
       [(memq t (expn-user e))
        (if (expn-outer e) (expn-ident (expn-outer e) t) t)]
       [(joined-text (symbol->string t) binds e)
        => (lambda (text)
             (let ([name (string->symbol text)])
               (unless (memq name (expn-joined e))
                 (expn-joined-set! e (cons name (expn-joined e))))
               (expn-ident e name)))]
       [else (expn-ident e t)])]
    ;; a string may hold variables the same way
    [(string? t) (or (joined-text t binds e) t)]
    [(pair? t)
     (cond
       [(and (pair? (cdr t)) (ellipsis? (cadr t)))
        (let ([items (instantiate-each (car t) binds e)])
          (append items (instantiate (cddr t) binds e)))]
       [else
        (let ([item (instantiate (car t) binds e)])
          (macro-work!)
          (cons item (instantiate (cdr t) binds e)))])]
    [else t]))

;; Returns the variables that a template's symbol or string holds in
;; angle brackets, body-<field>, as symbols.
(define (text-parts text)
  (let ([n (string-length text)])
    (let loop ([i 0] [open #f] [parts '()])
      (cond
        [(= i n) parts]
        [(char=? (string-ref text i) #\<) (loop (+ i 1) (+ i 1) parts)]
        [(and open (char=? (string-ref text i) #\>))
         (loop (+ i 1) #f
               (cons (string->symbol (substring text open i)) parts))]
        [else (loop (+ i 1) open parts)]))))

;; Returns the template written once for each thing its variables took.
(define (instantiate-each t binds e)
  (let* ([many? (lambda (v)
                  (let ([b (assq v binds)])
                    (and b (multi? (cdr b)))))]
         [vars (let unique ([vs (filter
                                 many?
                                 (apply append
                                        (map (lambda (x)
                                               (if (string? x)
                                                   (text-parts x)
                                                   (cons x
                                                         (text-parts
                                                          (symbol->string
                                                           x)))))
                                             (template-symbols t))))])
                 (cond [(null? vs) '()]
                       [(memq (car vs) (cdr vs)) (unique (cdr vs))]
                       [else (cons (car vs) (unique (cdr vs)))]))]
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
          (let* ([own (append (map cons vars (map car lists)) binds)]
                 [item (instantiate t own e)])
            (macro-work!)
            (cons item (loop (map cdr lists))))))))

;; Returns the form that a use of macro m stands for.
(define (macro-expand m form)
  (macro-work!)
  (let ([e (make-expn* m (car form))])
    (let loop ([rules (macro-rules m)])
      (cond
        [(null? rules)
         (schwa-error "the macro ~s has no pattern that this fits"
                      (macro-name m))]
        [(match (cdaar rules) (cdr form) '())
         => (lambda (binds)
              (let* ([template (cdar rules)]
                     [says? (and (pair? template) (pair? (car template))
                                 (eq? (caar template) 'user))])
                (when says?
                  (for-each
                   (lambda (word)
                     (unless (symbol? word)
                       (schwa-error "the macro ~s: (user word ...) names \
                                     words, not ~a"
                                    (macro-name m) (short-form word))))
                   (cdar template))
                  (expn-user-set! e (cdar template)))
                (let ([forms (instantiate (if says? (cdr template) template)
                                          binds e)])
                  (if (and (pair? forms) (null? (cdr forms)))
                      (car forms)
                      (cons 'begin forms)))))]
        [else (loop (cdr rules))]))))

;;; ---------------------------------------------------------------- memory
;;; The meta layer lays out the low end of memory for what a module uses:
;;; buffers (zeros, no bytes in the module), data and strings, each
;;; placed when something the module holds first names it. A library that
;;; a module loads and doesn't use takes no memory. Address 0 stays
;;; unused, so that it can mean "none".

(define *static-top* 16)
(define session-pages #f)              ; set by piece.ss for a session
(define *segments* '())                 ; ((address . bytevector) ...)

(define (align-up n a) (* a (quotient (+ n a -1) a)))

;; Reserves size bytes of zeros, and returns their address.
(define (static-alloc! size align)
  (let* ([at (align-up *static-top* align)]
         [end (+ at size)])
    ;; Sessions keep exact sizes up to their own, tighter page check.
    (when (and (not session-pages) (> end #xffffffff))
      (schwa-error "the static layout exceeds the Wasm32 address range"))
    (set! *static-top* end)
    at))

;; Lazy placements belong to the declaration, even if a use in another
;; function first asks for the address.
(define-syntax at-declaration
  (syntax-rules ()
    [(_ where expr)
     (fluid-let ([*cur-fn* #f] [*cur-where* where]
                 [*cur-forms* '()] [*own-forms* #f])
       expr)]))

;; Places bv's bytes in memory, and returns their address.
(define (static-data! bv align)
  (let ([at (static-alloc! (bytevector-length bv) align)])
    (set! *segments* (cons (cons at bv) *segments*))
    at))

;; The data that was placed, as a module has it: pieces of it that are
;; less than eight bytes apart are one, with the zeros between them
;; that memory has there. A piece by itself costs the module seven
;; bytes to say where it goes, and where the memory is shared an
;; instruction to put it there and one to let it go; and a string is a
;; piece. `segments` is in the order that it was placed.
(define (joined-segments segments)
  (define (end s) (+ (car s) (bytevector-length (cdr s))))
  ;; a run, its last piece first, as one piece
  (define (joined run)
    (let* ([at (car (car (last-pair run)))]
           [bv (make-bytevector (- (end (car run)) at) 0)])
      (for-each (lambda (s)
                  (bytevector-copy! (cdr s) 0 bv (- (car s) at)
                                    (bytevector-length (cdr s))))
                run)
      (cons at bv)))
  (let loop ([rest segments] [run '()] [out '()])
    (cond
      [(and (pair? rest) (pair? run) (< (- (caar rest) (end (car run))) 8))
       (loop (cdr rest) (cons (car rest) run) out)]
      [else
       (let ([out (if (pair? run) (cons (joined run) out) out)])
         (if (pair? rest)
             (loop (cdr rest) (list (car rest)) out)
             (reverse out)))])))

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

;; Returns a constant's value, a number or a string, placing what it
;; waits for.
(define (konst-number d)
  (let ([v (konst-value d)])
    (cond
      [(not (procedure? v)) v]
      [*lazy-ok*
       ;; one that is asked for while it is worked out is made of
       ;; itself, and would never be done; a mistake in it leaves it
       ;; as it was, to say again
       (konst-value-set! d (lambda ()
                             (schwa-error "~a is made of itself"
                                          (konst-name d))))
       (let ([value (guard (c [#t (konst-value-set! d v) (raise c)])
                      (v))])
         (konst-value-set! d value)
         (set! *placed-konsts* (cons (cons d v) *placed-konsts*))
         value)]
      [else (raise later)])))

;;; -- what is placed is kept, or taken back
;;; What asked for memory may be refused: a statement of a session, or a
;;; function that doesn't build there. What it had placed is then taken
;;; back, and is placed again when something else asks for it.

;; What was laid out, placed and noted when it was last all kept; and
;; the constants that were given a value since, each with what it was.
(define *kept* (list 16 '() '()))
(define *placed-konsts* '())            ; ((constant . value) ...)
;; A session import may have to take back several complete pieces.
(define *import-konsts* #f)

;; Keeps what is placed: something that stays was built of it.
(define (memory-keep!)
  (set! *kept* (list *static-top* *segments* *held*))
  (when *import-konsts*
    (set! *import-konsts* (append *placed-konsts* *import-konsts*)))
  (set! *placed-konsts* '()))

;; Takes back what was placed since: the constants wait as they did.
(define (memory-back!)
  (for-each (lambda (k) (konst-value-set! (car k) (cdr k))) *placed-konsts*)
  (set! *placed-konsts* '())
  (set! *static-top* (car *kept*))
  (set! *segments* (cadr *kept*))
  (set! *held* (caddr *kept*))
  (vector-for-each
   (lambda (s)
     (when (>= (hashtable-ref *strings* s 0) *static-top*)
       (hashtable-delete! *strings* s)))
   (hashtable-keys *strings*)))

;;; ---------------------------------------------------------------- nodes
;;; A node is a form expanded: its WAT and its type. The type is a value
;;; type; several of them, as a list; void (a statement); never (it jumps
;;; away); lit, a number that hasn't been given a type yet, whose WAT is
;;; the number itself; or str, a string that hasn't been placed in memory
;;; yet, whose WAT is the string.
;;; A node's WAT may be (%seq form ...), several forms in a row, which
;;; becomes a block only where one form is needed.

(define-record-type node (fields wat type))

(define (lit? n) (eq? (node-type n) 'lit))
(define (lit-value n) (node-wat n))

;; none is no place: the number 0 where a place that may be none is
;; wanted, and no number. The nodes that are none are kept here.
(define *nones* (make-weak-eq-hashtable))

(define (node-none)
  (let ([n (make-node 0 'lit)])
    (hashtable-set! *nones* n #t)
    n))

(define (none? n) (and (hashtable-ref *nones* n #f) #t))

;; none as the number that it is kept as, and any other node as it is.
(define (unnone n) (if (none? n) (make-node 0 'lit) n))

;; Returns a number's node as WAT that leaves a t.
(define (lit-node->wat n t)
  (cond
    [(none? n)
     (unless (and (place? t) (place-maybe? t))
       (if (place? t)
           (schwa-error "none is no place, and ~a is always one"
                        (type-label t))
           (schwa-error "none is no place, and no number: ~a is wanted"
                        (type-label t))))
     (if (and (place? t) (not (place-memory t)))
         '(i32.const 0)
         (lit->wat 0 t))]
    [else (lit->wat (lit-value n) t)]))

;; The buffers and the data that say what they hold, once each is
;; placed: where it begins, how many bytes it is, the type of a place
;; of what it holds, and its name, in the order they were placed. A
;; place that is written out, of one of them, is held to being within
;; it.
(define *held* '())                     ; (#(start bytes type name) ...)

(define (held-note! start bytes type name)
  (let ([range (vector start bytes type name)])
    (set! *held* (append *held* (list range)))
    range))

;; A constant place can be just past one buffer and at another's first
;; address. Keep the buffer it came from along with the number.
(define *held-origins* (make-weak-eq-hashtable))

(define (held-origin n) (hashtable-ref *held-origins* n #f))

(define (with-held-origin n range)
  (when range (hashtable-set! *held-origins* n range))
  n)

;; Returns the buffer or data of things of a place's type that an
;; address is in, or failing that the one that it is just past the
;; last of; or #f.
(define (held-of address type)
  (let ([same (filter (lambda (r)
                        (eq? (place-of (vector-ref r 2)) (place-of type)))
                      *held*)])
    (or (find (lambda (r)
                (and (>= address (vector-ref r 0))
                     (< address (+ (vector-ref r 0) (vector-ref r 1)))))
              same)
        (find (lambda (r)
                (= address (+ (vector-ref r 0) (vector-ref r 1))))
              same))))

;; Returns the number that is just past the last thing of a memory
;; which says how many it holds, as a place of type t there is kept: a
;; word's number, or a byte's; or #f of a memory that says no number.
(define (memory-end m t)
  (let ([holds (hashtable-ref *memory-holds* m #f)])
    (and holds (cdr holds)
         (let ([bytes (* (cdr holds) (place-size (car holds)))])
           (if (place-words? t) (quotient bytes 4) bytes)))))

;; What a buffer or data that says what it holds is called in a
;; mistake, and how many it holds: "shots, which holds 128".
(define (held-says r)
  (format "~a, which holds ~a" (vector-ref r 3)
          (quotient (vector-ref r 1)
                    (max 1 (place-size (vector-ref r 2))))))

;; Holds a place that is written out to the buffer that the place it
;; was made of is in, where that says what it holds: within it, or the
;; place after its last.
(define (within-held! who at from to t)
  (let ([m (place-memory t)]
        [r (or (held-origin at)
               (and (not (place-memory t)) (held-of from t)))])
    ;; in a memory that says how many it holds: from its first on
    (when (and m (memory-end m t))
      (when (or (< to 0) (> to (memory-end m t)))
        (schwa-error "~a: this is ~a of ~a, which holds ~a" who
                     (if (< to 0) "before the first" "past the end")
                     (memdef-name m)
                     (cdr (hashtable-ref *memory-holds* m #f)))))
    (when r
      (when (< to (vector-ref r 0))
        (schwa-error "~a: this is before the first of ~a" who
                     (held-says r)))
      (when (> to (+ (vector-ref r 0) (vector-ref r 1)))
        (schwa-error "~a: this is past the end of ~a" who (held-says r))))))

;; Refuses what reads or writes at a place that is written out, where
;; that is the place after the last of a buffer: nothing is there.
(define (holds-there! who at)
  (let ([n (as-address at)]
        [m (place-memory (node-type at))])
    (when (and m (lit? n) (memory-end m (node-type at))
               (= (lit-value n) (memory-end m (node-type at))))
      (schwa-error "~a: this is the place after the last of ~a, which \
                    holds ~a, and nothing is there"
                   who (memdef-name m)
                   (cdr (hashtable-ref *memory-holds* m #f))))
    (when (and (not m) (lit? n))
      (let ([r (or (held-origin at)
                   (held-of (lit-value n) (node-type at)))])
        (when (and r (= (lit-value n)
                        (+ (vector-ref r 0) (vector-ref r 1))))
          (schwa-error "~a: this is the place after the last of ~a, and \
                        nothing is there"
                       who (held-says r)))))))

;; The constants that are places, each with the place's type: a buffer
;; or data that says what it holds, or what is made of one.
(define *konst-types* (make-eq-hashtable))
(define *konst-held* (make-weak-eq-hashtable))

;; The type and buffer of the place that the constant last worked out
;; is. The type is the symbol none of none, or #f of a number.
(define *const-type* #f)
(define *const-held* #f)

;; Holds a variable to its type in its first value, v, which
;; was just worked out: a place of its thing where it is a place, and
;; no place where it is a number.
(define (first-value-fits! name type v)
  (cond
    [(eq? *const-type* 'none)
     (lit-node->wat (node-none) type)]
    [(and (place? type) (not *const-type*))
     (lit->wat (if (eqv? v 0) 0 1) type)]
    [(and (or (place? type) *const-type*)
          (not (type-fits? (or *const-type* 'i32) type)))
     (schwa-error "~a wants ~a, has ~a" name (type-label type)
                  (type-label *const-type*))]))

;; Returns a place's node as its address: of a place that is known as
;; the module is built, the number, which has no sign.
(define (as-address n)
  (let ([w (node-wat n)])
    (if (and (pair? w) (memq (car w) '(i32.const i64.const))
             ;; a parameter's, which is not known: the body may set it;
             ;; nor is what a call left
             (not (number-name w))
             (not (stays? w)))
        (make-node (if (eq? (car w) 'i32.const)
                       (mod (cadr w) (expt 2 32))
                       (cadr w))
                   'lit)
        (make-node w (place-word (node-type n))))))

;; Returns a node that is an address as a place of type t: a number
;; that is known is the one instruction that leaves it.
(define (as-place n t)
  (if (lit? n)
      (make-node (if (eq? (place-word t) 'i64)
                     `(i64.const ,(lit-value n))
                     `(i32.const ,(mod (lit-value n) (expt 2 32))))
                 t)
      (make-node (node-wat n) t)))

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
  (when (nominal? t)
    (schwa-error "S5004: a literal is not ~a" (type-label t)))
  (when (and (place? t) (place-memory t)
             (hashtable-ref *shader-memories* (place-memory t) #f))
    (schwa-error "a number written out is no place in ~a: a place there \
                  is made of the memory's name"
                 (memdef-name (place-memory t))))
  (when (and (place? t) (eq? t (str-type)))
    (schwa-error "a number written out is no string~a"
                 (digits-text t (default-type v))))
  ;; a place is made of no number written out
  (when (place? t)
    (schwa-error "a number written out is no place: (~a n) is the place \
                  that n is~a"
                 (type-label t)
                 (if (and (eqv? v 0) (not (place-memory t)))
                     (format "; of 0, none is meant, which a ~a may be"
                             (type-label (place-or-none t)))
                     "")))
  (case (if (place? t) 'i32 t)
    [(i32 i64)
     (let ([bits (if (eq? t 'i64) 64 32)])
       (unless (and (exact? v) (integer? v))
         (schwa-error "~s is not a whole number, for an ~a" v
                      (if (place? t) 'i32 t)))
       (unless (and (>= v (- (expt 2 (- bits 1)))) (< v (expt 2 bits)))
         (schwa-error "~s doesn't fit an ~a" v (if (place? t) 'i32 t)))
       `(,(sym (if (place? t) 'i32 t) ".const") ,v))]
    [(f32 f64) `(,(sym t ".const") ,(inexact v))]
    ;; a number where lanes are wanted is in every lane
    [else
     (when (ref-type? t)
       (schwa-error "a number is not a reference, and ~a is wanted"
                    (type-label t)))
     (unless (lanes-type? t)
       (schwa-error "a number can't be a ~a~a" t
                    (if (eq? t 'v128)
                        ", whose lanes aren't said: (f32x4 1.5) says them"
                        "")))
     (lanes-const t (map (lambda (lane) v) (iota (lanes-count t))))]))

;; Returns a vector of lanes t written out, with a number for each lane.
(define (lanes-const t numbers)
  (let ([bits (* 8 (caddr (assq t simd-shapes)))])
    (unless (= (length numbers) (lanes-count t))
      (schwa-error "~a is ~a lanes, and is given ~a" t (lanes-count t)
                   (length numbers)))
    `(v128.const
      ,t
      ,@(map (lambda (v)
               (cond
                 [(float-lanes? t) (inexact v)]
                 [(and (exact? v) (integer? v)
                       (>= v (- (expt 2 (- bits 1)))) (< v (expt 2 bits)))
                  v]
                 [else
                  (schwa-error "~s doesn't fit a lane of ~a" v t)]))
             numbers))))

;; Returns a node that is a whole number known as the module is built,
;; one instruction of a type (known?), as the number that it is, which
;; has a sign; and any other as it is. A read of a number given to the
;; function being written out is such a number only if `given?`.
(define (untyped n given?)
  (let ([forms (if (or (lit? n) (str? n)) '() (seq-forms n))])
    (if (and (not (nominal? (node-type n)))
             (= (length forms) 1) (pair? (car forms))
             (memq (car (car forms)) '(i32.const i64.const))
             (known? (car forms))
             (or given? (not (number-name (car forms)))))
        (make-node (signed (cadr (car forms))
                           (if (eq? (car (car forms)) 'i32.const) 32 64))
                   'lit)
        n)))

;; Returns n with a type, if it is a literal: hint's, or its default.
(define (materialize n hint)
  (cond
    [(lit? n)
     (let ([t (if (value-type? hint) hint (default-type (lit-value n)))])
       (make-node (lit-node->wat n t) t))]
    ;; a string is placed in memory once something wants its address
    [(str? n)
     (make-node `(i32.const ,(intern-string! (node-wat n))) (str-type))]
    [else n]))

;; What a string that is written out is where a value stands: a place
;; of the prelude's `str`, its length and then its bytes.
(define (str-type)
  (let ([d (hashtable-ref *prelude* 'str #f)])
    (if d (at-type d #f) 'i32)))

;; Whether a node is a string that is known as the module is built: its
;; WAT is the string itself, until its address is wanted.
(define (str? n) (eq? (node-type n) 'str))

;; A node that is a string written out, as the place that it is; and
;; any other as it is.
(define (placed n) (if (str? n) (materialize n #f) n))

;; An operator's operands. A string that is written out is its address,
;; and two that hold the same are not the same string, unless both are
;; known as the module is built, which are placed once: so = and != are
;; not for one beside anything else. Such a string is placed for every
;; operator but str+, which joins what is written as the module is
;; built.
(define (strings-placed who operands)
  (when (and (memq who '(= !=)) (= (length operands) 2)
             (not (eq? (str? (car operands)) (str? (cadr operands)))))
    (schwa-error "~a: a string is its address, and ~a would compare two \
                  addresses: (str=? a b) is whether they hold the same, \
                  (= (i32 a) (i32 b)) whether they are one string"
                 who who))
  (if (eq? who 'str+) operands (map placed operands)))

;; Whether a type is several values, as a function may return: a list of
;; value types. A node of such a type leaves them all, in order.
(define (values-type? t) (pair? t))

;; Whether a form of type t leaves a value, or several.
(define (valued? t) (or (value-type? t) (values-type? t)))

;; Returns a type's value types, as a block's result lists them.
(define (result-types t) (if (values-type? t) t (list t)))

;; Returns a type as a message says it.
(define (type-label t)
  (cond
    [(handledef? t) (symbol->string (handledef-name t))]
    [(sigdef? t) (symbol->string (sigdef-name t))]
    [(structdef? t) (format "~a" (structdef-name t))]
    [(arraydef? t) (format "~a" (arraydef-name t))]
    [(sigref? t) (format "(ref null ~a)" (sigref-name t))]
    [(nonnull? t)
     (let ([kind (ref-kind t)])
       (format "(ref ~a)" (cond [(sigref? kind) (sigref-name kind)]
                                [(type-def? kind) (type-label kind)]
                                [else kind])))]
    [(resource-param? t)
     (if (linear-handle? (cadr t))
         (let ([name (handledef-name (cadr t))])
           (case (car t)
             [(own) (symbol->string name)]
             [(read-loan) (format "(borrow ~a)" name)]
             [else (format "(mut ~a)" name)]))
         (let ([name (layout-def-name (cadr t))])
           (case (car t)
             [(own) (format "(@own ~a)" name)]
             [(read-loan) (format "(@ ~a)" name)]
             [else (format "(@mut ~a)" name)])))]
    [(pair? t) (format "~a" (map type-label t))]
    [(place? t)
     (let ([of (place-of t)])
       (format "(~a ~a~a)" (if (place-maybe? t) "@?" "@")
               (thing-label of)
               (if (place-memory t)
                   (format " ~a" (memdef-name (place-memory t)))
                   "")))]
    [else
     (case t
       [(shared) "(slice i32)"]
       [(exclusive) "(mut (slice i32))"]
       [(owner) "(mut (vec i32))"]
       [(str) "a string"]
       [(lit) "a number"]
       [(void) "no value"]
       [else (format "~a" t)])]))

;; Whether WAT form w leaves any type on the stack by jumping away, so
;; that it can stand where a value is wanted.
(define (jump? w)
  (and (pair? w)
       (memq (car w)
             '(return br br_table unreachable return_call
                      return_call_indirect throw throw_ref))
       #t))

;;; What a call that was written out leaves, where its operands were
;;; borrowed, may be one form that reads a variable or leaves a number;
;;; and so may what a let leaves, whose variable borrowed. It was more
;;; while each operand had a variable, and whoever was given it worked
;;; it out where it stood, before whatever came after it, and knew
;;; nothing of it as the module was built. That is so still: such a
;;; form is noted here, and is neither simple nor known.

(define *stays* (make-eq-hashtable))

(define (stays? w) (hashtable-ref *stays* w #f))

(define (stays! n)
  (hashtable-delete! *read-from* n)
  (hashtable-delete! *tests* n)
  (let* ([w (node-wat n)]
         [w (if (and (seq? w) (pair? (cdr w)) (null? (cddr w)))
                (cadr w)
                w)])
    (when (and (pair? w)
               (memq (car w) '(local.get global.get i32.const i64.const
                                         f32.const f64.const v128.const)))
      (hashtable-set! *stays* w #t)))
  n)

;;; Operands are worked out in the order written. One that is simple, a
;;; variable or a number, is read where it is wanted, which may be
;;; after the operands that follow it: of a whole number's min and max,
;;; whose operands are each read twice, and of a call through a
;;; function's value, which the call takes last. That is the value it
;;; had where it stood only if nothing that follows has changed it.

;; When the operands of the operator in hand began to be worked out, by
;; the clock of sets.
(define *op-since* 0)

;; Whether a WAT form only reads: a variable, or a number.
(define (quiet? w)
  (and (pair? w)
       (memq (car w) '(local.get global.get i32.const i64.const f32.const
                                 f64.const))
       #t))

;; Whether a simple form is what it was where it stood, read after the
;; forms that follow it. It is if those only read (`quiet?`). A number
;; is. A read of a variable of the function's is, unless something has
;; set the variable since the clock said `since`, which was before what
;; follows began. A read of a variable of the module's can't be told, a
;; call being able to set it, and is not.
(define (waits? w since quiet?)
  (cond
    [quiet? #t]
    [(eq? (car w) 'global.get) #f]
    ;; a borrower's read: of what it is known by, and of the variable
    ;; under it
    [(number-name w)
     => (lambda (name)
          (not (or (set-since? name since)
                   (and (eq? (car w) 'local.get)
                        (set-since? (cadr w) since)))))]
    [(eq? (car w) 'local.get) (not (set-since? (cadr w) since))]
    [else #t]))

;; Whether WAT form w can be worked out twice, or later, for the cost and
;; effect of once and now: a name or a number, but for what a call
;; left, or a let.
(define (simple? w)
  (and (pair? w) (memq (car w) '(local.get global.get i32.const i64.const))
       (not (stays? w))))

;; Returns the node's WAT as forms that leave a t.
(define (tail-forms n t who)
  (let ([nt (node-type n)])
    (cond
      [(and (eq? nt 'lit) (not (values-type? t)))
       (list (lit-node->wat n t))]
      [(eq? nt 'str) (tail-forms (materialize n #f) t who)]
      [(or (type-fits? nt t)
           (and (place? t) (type-fits? (node-type (proved n who)) t)))
       (seq-forms n)]
      [(eq? nt 'never)
       (let ([forms (seq-forms n)])
         (if (and (pair? forms) (jump? (car (last-pair forms))))
             forms
             (append forms '((unreachable)))))]
      [(eq? nt 'void)
       (schwa-error "~a wants ~a, and has no value" who (type-label t))]
      [else (schwa-error "~a wants ~a, has ~a~a" who (type-label t)
                         (type-label nt) (digits-text t nt))])))

;; What is said of a number that is given for a string.
(define (digits-text t nt)
  (cond
    [(not (eq? t (str-type))) ""]
    [(memq nt '(i32 i64))
     ": (int n) in a string-of is a whole number's digits"]
    [(memq nt '(f32 f64))
     ": (fixed-string x digits), of (ggg decimal), is a float as a string"]
    [else ""]))

;; Returns the node's WAT as one form that leaves a t: coerces it.
(define (co n t who)
  (let ([forms (tail-forms n t who)])
    (if (null? (cdr forms))
        (car forms)
        `(block (result ,@(result-types t)) ,@forms))))

;; Returns the node's WAT as statements.
(define (stmt-forms n who)
  (when (leaves? n)
    (schwa-error "~a: a value of type ~a is left unused (drop it)" who
                 (leaves-text n)))
  (seq-forms n))

;; Whether a node leaves a value; and the type of it, as a message says
;; it.
(define (leaves? n)
  (not (memq (node-type n) '(void never))))

(define (leaves-text n)
  (type-label (cond [(str? n) (str-type)]
                    [(lit? n) (default-type (lit-value n))]
                    [else (node-type n)])))

;; Returns statements, then a node, as one node.
(define (make-seq stmts tail hint)
  (if (null? stmts)
      tail
      (let ([tail (materialize tail hint)])
        (seq-node (append stmts (seq-forms tail)) tail))))

;; A row that leaves the value of tail, with the same proof.
(define (seq-node row tail)
  (let ([n (make-node (cons '%seq row) (node-type tail))]
        [fact (and (place? (node-type tail))
                   (hashtable-ref *proof* tail #f))])
    (when fact (hashtable-set! *proof* n fact))
    n))

;;; ---------------------------------------------------------------- expanding

;; What the function being expanded has gathered.
(define *locals* '())                    ; ((wat-name . type) ...), newest first
(define *local-names* #f)                ; the WAT names taken
(define *refs* '())                      ; the definitions it names

(define (ref! d)
  (unless (memq d *refs*) (set! *refs* (cons d *refs*))))

;; Notes that the function names a type: a struct's, an array's or a
;; signature's that a reference is to, which the module then holds.
(define (ref-type! t)
  (let ([t (if (nonnull? t) (nonnull-base t) t)])
    (when (type-def? t) (ref! t))))

;;; When each variable was last set: the number that the instruction
;;; has among all that set a variable. A call that is written out asks
;;; it, of a variable that an operand reads (ex-inline). Whoever makes a
;;; local.set or a local.tee names its variable by set-of!, which
;;; nothing else does the work of.

(define *set-clock* 0)                   ; the instructions so far
(define *last-set* (make-eq-hashtable))  ; the function's: WAT name -> when

(define (set-of! w)
  (cond
    ;; A constant parameter carries its index.
    [(let ([n (number-named w)]) (and n (vector-ref n 1)))
     => (lambda (slot) ((vector-ref *inline-again* 4) slot))]
    [else
     (set! *set-clock* (+ *set-clock* 1))
     (hashtable-set! *last-set* w *set-clock*)
     (borrowed-set! w)])
  w)

;; Whether a variable has been set since the clock said `since`.
(define (set-since? w since)
  (> (hashtable-ref *last-set* w 0) since))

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
            (ref-type! type)
            wat-name)))))

;; Takes the function's variables back to what they were.
(define (locals-back! were)
  (unless (eq? *locals* were)
    (hashtable-delete! *local-names* (caar *locals*))
    (set! *locals* (cdr *locals*))
    (locals-back! were)))

;; Returns a label's name in the WAT. A label that a macro's template
;; wrote is its use's own, so that a loop in a loop doesn't leave the
;; wrong one.
(define (label-id id)
  (if (ident? id)
      (sym "$" (ident-name id) "~" (expn-serial (ident-expn id)))
      ($ id)))

;; Refuses an operator that is given another number of operands than
;; it takes, in the words that the compiler in schwa has for it.
(define (op-takes! name proc given)
  (let ([mask (procedure-arity-mask proc)])
    (unless (logbit? given mask)
      (cond
        [(= mask 2) (schwa-error "~a takes one" name)]
        [(= mask 4) (schwa-error "~a takes two" name)]
        [(zero? given) (schwa-error "~a has no operands" name)]
        [else (schwa-error "~a is not given what it takes" name)]))))

;; The operators whose operands are all of one type.
(define alike-ops
  '(+ - * / /u rem rem-u min max min-u max-u = != < <= > >= <u <=u >u
    >=u bit-and bit-or bit-xor shl shr shr-u copysign))

;;; A number that is written out is of the type that it is wanted as, or
;;; of the one that it stands beside. Where nothing says its type, as in a
;;; let's [x 0.5], it is an i32 or an f32, and then an f64 beside it, some
;;; lines further down, is a mistake. What is asked here is where that
;;; came from: a choice between such numbers may be taken again, as the
;;; type that is wanted after all, and of a variable the line is said.

;; A let's variable that is given no type -> its [name value], and the
;; variables that were in scope there.
(define *unsaid* (make-weak-eq-hashtable))

;; The word of schwa's own that a form begins with, or #f.
(define (own-head form)
  (and (pair? form) (id? (car form))
       (let ([d (lookup (car form))])
         ;; an operator that is no field's is schwa's own
         (and (or (not d)
                  (and (op? d) (not (hashtable-ref *field-offsets* d #f))
                       (not (hashtable-ref *struct-fields* d #f))))
              (id-name (car form))))))

;; Whether an operator leaves what its operands are, a number.
(define (arithmetic? word)
  (memq word '(+ - * / /u rem rem-u min max min-u max-u copysign bit-and
               bit-or bit-xor shl shr shr-u abs sqrt floor ceil trunc
               nearest)))

;; The type that an operator's operands are wanted as, where the operator
;; is wanted as `want`: that one, if it is an f64, which no number
;; written out is by itself; and a lane's, of what makes a vector.
(define (operand-hint word want)
  (cond
    [(and (eq? want 'f64) (arithmetic? word)) 'f64]
    [(eq? word 'f64x2) 'f64]
    [(eq? word 'i64x2) 'i64]
    [(memq word '(f32x4 f32x2 f32x3)) 'f32]
    [else #f]))

;; Whether a form is made of numbers written out and nothing else, so
;; that it may be of any type that they may: a number, a constant that is
;; one, arithmetic on them, or a choice between them, whatever chooses.
;; `through?` says that a variable made so counts too.
(define (bare? form vars through?)
  (define (all? forms)
    (for-all (lambda (f) (bare? f vars through?)) forms))
  (define (branch? form)
    (bare? (branch-last form) vars through?))
  ;; whether the last of some forms is made so
  (define (last? forms)
    (and (pair? forms) (list? forms)
         (branch? (car (last-pair forms)))))
  (expansion-charge! 3 1)
  (cond
    [(or (number? form) (boolean? form) (char? form)) #t]
    [(id? form)
     (let-values ([(what lib) (resolve form vars)])
       (cond
         [(pair? what) (and through? (unsaid? what))]
         [(konst? what)
          (and (number? (konst-value what))
               (not (hashtable-ref *konst-types* what #f))
               (not (hashtable-ref *data-sizes* what #f)))]
         [else #f]))]
    [(not (pair? form)) #f]
    [(and (id? (car form)) (macro? (lookup (car form))))
     (let ([m (lookup (car form))])
       (in-macro m (bare? (macro-expand m form) vars through?)))]
    [else
     (let ([word (own-head form)] [rest (cdr form)])
       (cond
         [(or (not word) (null? rest)) #f]
         [(arithmetic? word) (all? rest)]
         [(eq? word 'if)
          (and (= (length rest) 3) (branch? (cadr rest))
               (branch? (caddr rest)))]
         [(eq? word 'begin) (last? rest)]
         [(eq? word 'case)
          (and (pair? (cdr rest))
               (for-all (lambda (c) (and (pair? c) (last? (cdr c))))
                        (cdr rest)))]
         [else #f]))]))

;; What an if's branch leaves: the last form of (then form ...).
(define (branch-last form)
  (if (and (memq (own-head form) '(then else)) (list? form)
           (pair? (cdr form)))
      (car (last-pair form))
      form))

;; Whether a variable has the type that it has since nothing said one.
(define (unsaid? b)
  (let ([said (hashtable-ref *unsaid* b #f)])
    (and said (bare? (cadr (car said)) (cdr said) #t))))

;; Returns such a variable that a form is, or that its arithmetic is of;
;; or #f.
(define (unsaid-var form vars)
  (cond
    [(id? form)
     (let-values ([(what lib) (resolve form vars)])
       (and (pair? what) (unsaid? what) what))]
    [(arithmetic? (own-head form))
     (exists (lambda (f) (unsaid-var f vars)) (cdr form))]
    [else #f]))

;; Whether one type is an f32 where the other is an f64, or an i32 where
;; it is an i64: the narrower is what a number written out is by itself.
(define (narrower? a b)
  (or (and (eq? a 'f32) (eq? b 'f64)) (and (eq? a 'i32) (eq? b 'i64))))

;; What is said of such a variable that is a `narrow`, where a `wide` is.
(define (unsaid-text b narrow wide)
  (let ([line (inner-line (list (car (hashtable-ref *unsaid* b #f))))]
        [name (id-name (car b))])
    (format ": ~a~a is an ~a, as a number written out is where nothing \
             says its type: [~a ~a ...] says ~a"
            name (if line (format " (line ~a)" line) "") narrow name wide
            wide)))

;; Says so of what is given for a `t` and is an `nt`, where the form that
;; is given is such a variable, or is worked out of one.
(define (unsaid-given! who t nt form vars)
  (when (narrower? nt t)
    (let ([b (unsaid-var form vars)])
      (when b
        (schwa-error "~a wants ~a, has ~a~a" who t nt
                     (unsaid-text b nt t))))))

;; Makes an operator's operands, all of one type, agree where some are an
;; f32 and some an f64, or i32 and i64: a choice between numbers written
;; out that stands before the one that says the type is taken again as
;; that type. Not where an operand sets a variable, which it might read.
(define (agreed who nodes forms vars since)
  (let* ([types (map (lambda (n) (if (or (str? n) (lit? n)) #f (node-type n)))
                     nodes)]
         [first (find (lambda (t) (memq t '(i32 i64 f32 f64))) types)]
         [wide (find (lambda (t) (memq t '(i64 f64))) types)])
    (if (or (not wide) (exists place? types))
        nodes
        (let each ([nodes nodes] [types types] [forms forms])
          (if (null? nodes)
              '()
              (let ([n (if (narrower? (car types) wide)
                           (if (and (= since *set-clock*)
                                    ;; A checked operand can carry a loan or
                                    ;; an effect that must be recorded once.
                                    (not (and (base-lib)
                                              (lib-checked? (base-lib))))
                                    (bare? (car forms) vars #f))
                               (ex (car forms) vars wide)
                               (let ([b (unsaid-var (car forms) vars)])
                                 (when b
                                   (schwa-error
                                    "~a: ~a and ~a don't mix~a" who first
                                    (if (eq? first (car types))
                                        wide
                                        (car types))
                                    (unsaid-text b (car types) wide)))
                                 (car nodes)))
                           (car nodes))])
                (cons n (each (cdr nodes) (cdr types) (cdr forms)))))))))

;; Expands an operator's operands, in the order written. Where they are
;; all of one type, the type of one is what those after it are wanted
;; as: a choice between numbers written out, (if far 1 2), is an i64
;; beside an i64. `want` is the type that the operator is wanted as, or
;; #f.
(define (ex-operands name forms vars want)
  (let ([alike? (memq name alike-ops)] [since *set-clock*] [all forms])
    (let loop ([forms forms] [hint (operand-hint name want)] [done '()])
      (if (null? forms)
          (let ([nodes (reverse done)])
            (if alike? (agreed name nodes all vars since) nodes))
          (let ([n (ex (car forms) vars hint)])
            (loop (cdr forms)
                  (or hint
                      (and alike? (memq (node-type n) '(i32 i64 f32 f64))
                           (node-type n)))
                  (cons n done)))))))

;; Whether an operand is a number that settles an and or an or: a 0 the
;; first, and any other the second. Check the suffix without emitting it.
(define (settles? name n)
  (and (memq name '(and or))
       (lit? n)
       (eq? (eqv? (lit-value n) 0) (eq? name 'and))))

;; Calls an operator's procedure, which is the compiler's own: what goes
;; wrong in it is reported with the form it was expanding.
(define (apply-meta proc args)
  (guard (c [(not (schwa-error? c)) (schwa-error "~a" (condition-text c))])
    (apply proc args)))

;; The words that are a struct's fields.
(define *struct-fields* (make-eq-hashtable))

;; A field's word takes what it is a field of, and no more: a record's
;; place, or a struct.
(define (field-of-one op operands)
  (unless (= (length operands) 1)
    (cond
      [(hashtable-ref *field-offsets* op #f)
       (schwa-error "~s takes a record's place" (op-name op))]
      [(hashtable-ref *struct-fields* op #f)
       (schwa-error "~s takes a struct" (op-name op))])))

(define *special* (make-eq-hashtable))

(define-syntax define-special
  (syntax-rules ()
    [(_ (name form vars hint) body ...)
     (hashtable-set! *special* 'name (lambda (form vars hint) body ...))]))

;; A fact uses the resolved binder, not the WAT name two independent
;; variables may borrow. Facts are (id version origin) for presence
;; or (id version origin view) for an index. A write kills every fact
;; of that binding. Restoring an alternative takes one set!.
(define *facts* '())
(define *loop-entries* '())               ; provisional facts, innermost first
(define *exits* '())                      ; label -> reaching facts or #f
(define *proof* (make-weak-eq-hashtable)) ; read node -> fact at the read
(define *tests* (make-weak-eq-hashtable)) ; test node -> true / false exits

(define (nullable-local? b)
  (and b (place? (cddr b)) (place-maybe? (cddr b))))

(define (fact-with b version origin)
  (let ([prior (assq b *facts*)])
    (cons (list b version origin)
          (if prior (remq prior *facts*) *facts*))))

(define (index-fact b view facts)
  (find (lambda (f)
          (and (eq? (car f) b) (pair? (cdddr f)) (eq? (cadddr f) view)))
        facts))

(define (forget-index! b)
  (when (and (pair? *facts*) (assq b *facts*))
    (set! *facts* (remp (lambda (f) (eq? (car f) b)) *facts*))))

;; An entry proof is provisional until the entire loop has expanded.
;; A branch can already have carried it out when a later write to that
;; binding invalidates it. Keep the same watch on every such edge.
;; Joins depend on both origins. A use visits each watch at most once.
(define-record-type watch (fields left right (mutable user) (mutable written?)))

(define (loop-entry f)
  (if (caddr f)
      (cons* (car f) (cadr f) (make-watch (caddr f) #f #f #f) (cdddr f))
      f))

(define (loop-write-error who b)
  (schwa-error "~a: ~a may be none: the loop assigns ~a. Test it inside the \
                loop"
               who (type-label (cddr b)) (id-name (car b))))

(define *observed* #f)                  ; marks to undo after a discarded arm

(define (rely-on! proof who b)
  (when (and (watch? proof) (not (watch-user proof)))
    (when (watch-written? proof) (loop-write-error who b))
    (when *observed* (set! *observed* (cons proof *observed*)))
    (watch-user-set! proof who)
    (rely-on! (watch-left proof) who b)
    (rely-on! (watch-right proof) who b)))

(define (wrote! b)
  (when (eq? (cddr b) 'i32) (forget-index! b))
  (when (nullable-local? b)
    (for-each
     (lambda (entry)
       (let* ([f (assq b entry)] [w (and f (caddr f))])
         (when w
           (when (watch-user w) (loop-write-error (watch-user w) b))
           (watch-written?-set! w #t))))
     *loop-entries*)
    (set! *facts* (fact-with b (gensym) #f))))

;; #f denotes no ordinary successor. Keep a proof only if every
;; incoming version has one, keeping both origins when they differ.
(define (join-facts a b)
  (cond
    [(or (not a) (eq? a b)) b]
    [(not b) a]
    [else
     (fold-left
      (lambda (out x)
        (let ([y (if (pair? (cdddr x))
                     (index-fact (car x) (cadddr x) b)
                     (assq (car x) b))])
          (cond
            [(eq? x y) (cons x out)]
            [(and y (caddr x) (caddr y))
             (cons (cons* (car x)
                          (if (eq? (cadr x) (cadr y)) (cadr x) (gensym))
                          (make-watch (caddr x) (caddr y) #f #f)
                          (cdddr x))
                   out)]
            [else out])))
      '() a)]))

(define (normal-facts n)
  (and (not (eq? (node-type n) 'never)) *facts*))

(define (jump-facts! l state)
  (let ([to (assq l *exits*)])
    (when to (set-cdr! to (join-facts (cdr to) state)))))

;; Proofs belong to reads. A later operand may have written the
;; variable before the first operand is checked for its use.
(define (proved n who)
  (let ([f (and (place? (node-type n)) (hashtable-ref *proof* n #f))])
    (if f
        (begin
          (rely-on! (caddr f) who (car f))
          (retyped n (place-sure (node-type n))))
        n)))

(define (test-paths n)
  (or (hashtable-ref *tests* n #f)
      (let ([b (hashtable-ref *read-from* n #f)])
        (cons (if (nullable-local? b)
                  (let ([prior (assq b *facts*)])
                    (fact-with b (if prior (cadr prior) b)
                               (if (pair? *cur-forms*) (car *cur-forms*) n)))
                  *facts*)
              *facts*))))

(define (test-result n yes no)
  (unless (eq? yes no) (hashtable-set! *tests* n (cons yes no)))
  n)

;; Each operand sees the facts of the edge reaching it. The other
;; exits join on the short-circuit side. A value used without a branch
;; takes the intersection of both outcomes.
(define (logical-op name proc forms vars)
  (let ([and? (eq? name 'and)])
    (let loop ([forms forms] [done '()] [other #f])
      (let* ([n (ex (car forms) vars #f)]
             [paths (test-paths n)]
             [next (if and? (car paths) (cdr paths))]
             [more? (pair? (cdr forms))]
             [stop? (and more? (settles? name n))]
             [other (if (and more? (lit? n) (not stop?))
                        other
                        (join-facts other (if and? (cdr paths) (car paths))))]
             [done (cons (as-truth n name) done)])
        (cond
          [(eq? name 'not) (test-result (apply-meta proc done) next other)]
          [(or (not more?) stop?)
           (when stop?
             (let ([decision *static-test*])
               (probe
                (lambda ()
                  (fluid-let ([*static-test* decision])
                    (for-each
                     (lambda (form)
                       (let ([n (ex form vars #f)])
                         (co (as-truth n name) 'i32 name)
                         (set! *facts* ((if and? car cdr) (test-paths n)))))
                     (cdr forms)))))))
           (set! *facts* (join-facts next other))
           ;; A nonfinal truth still has a suffix, so (or 7 ...) is 1.
           (let* ([args (if stop? (cons (car done) done) done)]
                  [result (apply-meta proc (reverse args))])
             (if and? (test-result result next other)
                 (test-result result other next)))]
          [else
           (set! *facts* next)
           (loop (cdr forms) done other)])))))

(define (compare-place name operands)
  (let* ([args (if (and (pair? (cdr operands))
                        (memq name '(+ - < <= > >= <u <=u >u >=u)))
                   (map (lambda (n) (proved n name)) operands)
                   operands)]
         [n (apply-meta place-op (list name args))]
         [read (and (memq name '(= !=))
                    (cond [(none? (car operands)) (cadr operands)]
                          [(none? (cadr operands)) (car operands)]
                          [else #f]))])
    (if read
        (let ([paths (test-paths read)])
          (if (eq? name '=) (test-result n (cdr paths) (car paths))
              (test-result n (car paths) (cdr paths))))
        n)))

;; Each binder gets a fresh entry in vars. Its identity survives
;; sharing or changing the WAT local used for its value.
;; Expands a form to a node. vars is the variables in scope, as
;; ((identifier wat-name . type) ...); hint is the type its place wants,
;; or #f, which only literals with no other clue use.
(define (ex form vars hint)
  (expansion-charge! 3 1)
  (when (and *static-test* (or (string? form)
                               (and (pair? form) (pair? (car form)))))
    (not-static))
  (cond
    [(number? form) (make-node form 'lit)]
    [(boolean? form) (make-node (if form 1 0) 'lit)]
    [(char? form) (make-node (char->integer form) 'lit)]
    [(string? form) (make-node form 'str)]
    [(id? form) (ex-id form vars)]
    [(and (pair? form) (list? form))
     ;; Keep the user's call in view through the prelude's templates.
     (fluid-let ([*cur-forms* (if (prelude-id? (car form))
                                 *cur-forms*
                                 (cons form *cur-forms*))])
       (ex-pair form vars hint))]
    [(checked-note? form) (ex-checked-note form vars hint)]
    [else (schwa-error "~s is not a form" form)]))

;; Remember a direct read by the binding it resolved to. A macro or a
;; single-form begin can leave that same node.
(define *read-from* (make-weak-eq-hashtable))

(define (read-local wat type)
  (if (number-named wat)
      (borrowed-node wat type)
      (make-node `(local.get ,wat) type)))

(define (read-variable b)
  (let ([n (read-local (cadr b) (cddr b))])
    (when (place? (cddr b))
      (hashtable-set! *read-from* n b)
      (let ([fact (assq b *facts*)])
        (when (and fact (caddr fact)) (hashtable-set! *proof* n fact))))
    n))

(define (ex-id id vars)
  (let-values ([(what lib) (resolve id vars)])
    (when (and *static-test* what
               (or (not (konst? what)) (string? (konst-value what))
                   (hashtable-ref *data-sizes* what #f)
                   (hashtable-ref *lazy-konsts* what #f)))
      (not-static))
    (cond
      [(pair? what) (read-variable what)]
      [(konst? what)
       ;; a place, of one that is a buffer or data which says what it
       ;; holds, or is made of one
       (let* ([v (konst-number what)]
              [t (hashtable-ref *konst-types* what #f)])
         (cond
           [(eq? t 'none) (node-none)]
           [(and t (number? v))
            (with-held-origin (make-node `(i32.const ,v) t)
                              (hashtable-ref *konst-held* what #f))]
           [else (make-node v (if (string? v) 'str 'lit))]))]
      [(gvar? what)
       (ref! what)
       (make-node `(global.get ,what) (gvar-type what))]
      ;; a memory that says what it holds: the place of the first
      [(and (memdef? what) (hashtable-ref *memory-holds* what #f))
       => (lambda (holds) (make-node '(i32.const 0) (car holds)))]
      [what (not-a "" id " is not a value" wants-value vars)]
      ;; no place, unless none is a name of something
      [(eq? (id-name id) 'none) (node-none)]
      [(hashtable-ref *instrs* (id-name id) #f)
       (ex-pair (list id) vars #f)]
      [else (not-a "" id (if (schwas-own? (id-name id))
                             " is not a value"
                             " is not defined")
                   wants-value vars)])))

(define (ex-pair form vars hint)
  (cond
    ;; ((@ type) a) is the place that an address is
    [(place-form? (car form))
     (to-place (place-type-of (car form)) (cdr form) vars)]
    [else (ex-named form vars hint)]))

;; A node as a node of another type: a place as its address, or an
;; address as a place.
(define (retyped n t)
  (with-held-origin (make-node (node-wat n) t)
                    (and (place? t) (held-origin n))))

;; Returns a node as the truth that a test takes it for: a place that
;; may be none is true if it is one. One that can't be is no test.
(define (as-truth n who)
  (let* ([n (placed n)]
         [t (node-type n)])
    (cond
      [(nominal? t) (schwa-error "S5004: a nominal value is no test")]
      [(not (place? t)) n]
      [(not (place-maybe? t))
       (schwa-error "~a: ~a is always a place, and is no test" who
                    (type-label t))]
      [else (retyped n 'i32)])))

;; What an instruction that goes to memory reads there, as the type of
;; a place of it is written: by how many bytes it reads, 2 to the
;; power `align`, and whether they are a float.
(define (reads-says name align)
  (let ([float? (char=? (string-ref (symbol->string name) 0) #\f)])
    (case align
      [(0) "(@ u8)"]
      [(1) "(@ u16)"]
      [(2) (if float? "(@ f32)" "(@ i32)")]
      [(3) (if float? "(@ f64)" "(@ i64)")]
      [else "(@ v128)"])))

;; Whether a place of type t is of what an instruction reads: as many
;; bytes, and a float if it reads one. A place of a place is read as
;; the four bytes that it is, or waited on, and no number is written
;; there: ^ sets it, to a place. A record is read by its fields alone.
(define (reads? name align t)
  (let* ([size (expt 2 align)]
         [first (string-ref (symbol->string name) 0)]
         [of (place-of t)]
         [float? (and (memq of '(f32 f64)) #t)])
    (cond
      [(or (thing-layout of) (tvar? of)) #f]
      [(place? of)
       (memq name '(i32.load i64.load32_s i64.load32_u
                    v128.load32_splat v128.load32_zero v128.load32_lane
                    i32.atomic.load i64.atomic.load32_u
                    memory.atomic.wait32 memory.atomic.notify))]
      [(not (= (place-size t) size)) #f]
      [(char=? first #\f) float?]
      [(char=? first #\v) #t]
      [else (not float?)])))

;; Whether the first of an instruction's operands names the memory that
;; it goes to, as the instruction was written before a place said its
;; memory, (i32.load cells at), which is refused. A memory that says
;; what it holds is a place by its name, the place of its first thing,
;; so its name is the memory only where the instruction has its operands
;; besides: (i32.store tally 1) writes that first thing. `count` is how
;; many operands the instruction takes.
(define (memory-first args count vars)
  (let ([m (and (pair? args) (memory-named (car args) vars))])
    (and m
         (or (not (hashtable-ref *memory-holds* m #f))
             (>= (length (remp memarg? (cdr args))) count))
         m)))

;; Refuses a memory that is named first, as an instruction that goes to
;; memory, or a field, was written before a place said its memory:
;; (i32.load cells at). A texture has no places, and nothing but the
;; GPU's own functions goes to it.
(define (named-first who m)
  (when (hashtable-ref *shader-textures* m #f)
    (schwa-error "~a is a texture, which the GPU's own functions read and \
                  write: no instruction goes to it"
                 (memdef-name m)))
  (schwa-error "~a: a place says its memory, which is not named first"
               who))

;; Returns the memory that a field's word or an instruction goes to:
;; the one that the place it is given is in, which is #f for the
;; module's own.
(define (memory-of at who)
  (let* ([t (node-type at)]
         [m (and (place? t) (place-memory t))])
    (when m (ref! m))
    m))

;; Returns what names the memory that a place is in, in the WAT of what
;; goes there: nothing of the module's own.
(define (memory-operand p)
  (let ([m (memory-of p #f)])
    (if m (list m) '())))

;; Returns a place's node as the address that goes to it, as WAT: of a
;; place that is kept as a word's number, in a shader's memory, four
;; times the number.
(define (place-address at who)
  (let* ([word (place-word (node-type at))]
         [w (co (retyped at word) word who)])
    (if (place-words? (node-type at))
        `(i32.shl ,w (i32.const 2))
        w)))

;; How a place of a place is one of a number, as a mistake says it.
(define as-number "((@ i32) p) says that it holds a number")

;; Returns the address that an instruction which goes to memory m is
;; given, of a node: a place that it is given is of what it reads; and
;; nothing else is given in the module's own memory.
(define (memory-at at name align m)
  (let* ([at (proved at name)] [t (node-type at)])
    (cond
      [(place? t)
       (when (place-maybe? t) (not-for-place name t))
       (unless (reads? name align t)
         (schwa-error "~a takes ~a, and is given ~a~a" name
                      (reads-says name align) (type-label t)
                      (if (and (place? (place-of t))
                               (string=? (reads-says name align) "(@ i32)"))
                          (format ": ^ sets it, and ~a" as-number)
                          (vector-place name t))))
       (holds-there! name at)
       (make-node (place-address at name) (place-word t))]
      [(and (not m) (memq t '(lit i32)))
       (schwa-error "~a takes ~a, and is given ~a" name
                    (reads-says name align) (type-label t))]
      [else at])))

;; What is said of a place of numbers that is given for a vector's.
(define (vector-place name t)
  (let ([lanes (assq (place-of t)
                     '((f32 . f32x4) (f64 . f64x2) (i32 . i32x4)
                       (i64 . i64x2) (i16 . i16x8) (u16 . i16x8)
                       (i8 . i8x16) (u8 . i8x16)))])
    (if (and lanes (memq name '(v128.load v128.store)))
        (format ": ((@ ~a) p) is the place of a vector there, which ^ reads \
                 and sets"
                (cdr lanes))
        "")))

;; ((@ shot) a), or a name that the type was given: the place that an
;; address is, or that a place of something else is.
(define (to-place t args vars)
  (unless (= (length args) 1)
    (schwa-error "~a takes one: the address, or the place, that it is the \
                  place of"
                 (type-label t)))
  (let* ([word (place-word t)]
         [n (ex (car args) vars word)]
         [nt (node-type n)]
         [m (place-memory t)])
    (cond
      [(eq? nt t) n]
      ;; a place in a shader's memory is come by from the memory's
      ;; name, and is made the place of another thing there: one that
      ;; is kept as the same number
      [(and m (hashtable-ref *shader-memories* m #f))
       (unless (and (place? nt) (eq? (place-memory nt) m)
                    (eq? (and (place-words? nt) #t)
                         (and (place-words? t) #t)))
         (schwa-error "~a: a place in a shader's memory is made of the \
                       memory's name, (+ ~a n), or of a place there, and \
                       is given ~a"
                      (type-label t) (memdef-name m) (type-label nt)))
       (retyped n t)]
      ;; a place elsewhere is of an address there, or of a place there
      [(and (place? nt) (not (eq? (place-memory nt) m)))
       (schwa-error "~a: ~a is a place in another memory" (type-label t)
                    (type-label nt))]
      ;; one of several layouts is said to be this one by sure-is, where
      ;; the word is found
      [(and (place? nt) (layout-def? (place-of nt))
            (layout-def? (place-of t))
            (not (eq? (place-of nt) (place-of t)))
            (layout-up? (place-of t) (place-of nt)))
       (schwa-error "~a: ~a is this or another layout, and is said to be \
                     this by (sure-is ~a ...)"
                    (type-label t) (type-label nt)
                    (layout-def-name (place-of t)))]
      ;; what leaves the number is left as it is: the forms of a call
      ;; that is written out, with no block around them
      [else
       (let ([forms (tail-forms (if (place? nt) (retyped n word) n) word
                                (type-label t))])
         (with-held-origin
          (make-node (if (null? (cdr forms)) (car forms) `(%seq ,@forms))
                     t)
          (held-origin n)))])))

;; The caller owns the conversion. Expanding a macro from the handle's
;; library does not give the caller that library's privilege.
(define (ex-handle form vars wrap?)
  (unless (and (= (length form) 3) (id? (cadr form)))
    (schwa-error "S5004: expected a handle type and a value"))
  (let ([t (nominal-def (lookup (cadr form)))])
    (unless (and (handledef? t) (eq? (handledef-lib t) (base-lib)))
      (schwa-error "S5004: only the handle owner can wrap or unwrap"))
    (let ([want (if wrap? 'i32 t)])
      (make-node (co (ex (caddr form) vars want) want (id-name (car form)))
                 (if wrap? t 'i32)))))

(define (ex-named form vars hint)
  (let ([head (car form)])
    (unless (id? head) (schwa-error "a form begins with a name"))
    ;; a head is never a variable, so the variables are left out
    (let-values ([(what lib) (resolve head '())])
      (let ([name (id-name head)])
        (when (and *static-test*
                   (not (or (macro? what) (memq name alike-ops)
                            (and (eq? *static-test* 'row)
                                 (or (eq? name 'function)
                                     (and (eq? name 'wrap) (not what))))
                            (memq name '(abs sqrt floor ceil trunc nearest
                                         not and or i32 i64 f32 f64 f32-u i64-u
                                         type-is? size-of offset-of for-step
                                         built-for?
                                         shared-memory? shading? interruptible?
                                         static-if static-case)))))
          (not-static))
        (cond
          [(hashtable-ref *special* name #f)
           => (lambda (p) (p form vars hint))]
          [(macro? what)
           (in-macro what (ex (macro-expand what form) vars hint))]
          [(and (op? what) (memq name '(not and or))
                (eq? (op-name what) name))
           (op-takes! name (op-proc what) (length (cdr form)))
           (logical-op name (op-proc what) (cdr form) vars)]
          [(op? what)
           ;; a field's record says its memory, which is not named
           ;; first, as it was before a place said it
           (let ([named (and (hashtable-ref *field-offsets* what #f)
                             (pair? (cdr form)) (pair? (cddr form))
                             (memory-named (cadr form) vars))])
             (when named (named-first name named)))
           (field-of-one what (cdr form))
           (op-takes! name (op-proc what) (length (cdr form)))
           (let* ([since *set-clock*]
                  [operands (strings-placed
                             name (ex-operands name (cdr form) vars hint))])
             (set! *op-since* since)
             (cond
               ;; a field's word takes a place as it takes an address
               [(or (hashtable-ref *field-offsets* what #f)
                    (hashtable-ref *struct-fields* what #f))
                (apply-meta (op-proc what) operands)]
               [(find (lambda (n) (nominal? (node-type n))) operands)
                => (lambda (n)
                     (unless (and (memq name '(= !=)) (= (length operands) 2)
                                  (eq? (node-type (car operands))
                                       (node-type (cadr operands))))
                       (schwa-error "S5004: nominal values only support \
                                     equality of one type"))
                     (let ([t (node-type n)])
                       (make-node `(,(if (eq? name '=) 'i32.eq 'i32.ne)
                                    ,(co (car operands) t name)
                                    ,(co (cadr operands) t name))
                                  'i32)))]
               ;; a place has few operators, and they are its own
               [(exists (lambda (n) (place? (node-type n))) operands)
                (compare-place name operands)]
               [else
                (fluid-let ([*tee* (and (eq? form *tee-form*)
                                        (or *tee-near* (not (eq? name '-))))])
                  (apply-meta (op-proc what) operands))]))]
          [(fn? what) (ex-call what (cdr form) vars)]
          [(sigdef? what) (ex-call-through what (cdr form) vars #f)]
          ;; a place's type by a name that a library gave it
          [(and (talias? what) (place? (talias-type what)))
           (to-place (talias-type what) (cdr form) vars)]
          [what (not-a "" head " is not a function" wants-call '())]
          [(memq name '(wrap unwrap)) (ex-handle form vars (eq? name 'wrap))]
          ;; what a place holds, (^ p), unless ^ is a name that a
          ;; library has given something of its own
          [(eq? name '^) (ex-held (cdr form) #f vars)]
          [(eq? name 'sure) (ex-sure (cdr form) vars)]
          [(eq? name 'if-some) (ex-if-some form vars hint)]
          [(eq? name 'is?) (ex-is? (cdr form) vars)]
          [(eq? name 'if-is) (ex-if-is form vars hint)]
          [(eq? name 'sure-is) (ex-sure-is (cdr form) vars)]
          [(eq? name 'case-is) (ex-case-is form vars hint)]
          [(hashtable-ref *instrs* name #f)
           => (lambda (row) (ex-instr name row (cdr form) vars))]
          [(hashtable-ref *memory-instrs* name #f)
           => (lambda (row) (ex-memory name row (cdr form) vars))]
          [(hashtable-ref *lane-instrs* name #f)
           => (lambda (row) (ex-lane name row (cdr form) vars))]
          [(hashtable-ref *atomic-instrs* name #f)
           => (lambda (row) (ex-atomic name row (cdr form) vars))]
          [(assq head vars)
           (not-a "" head " is a variable, not a function" wants-same '())]
          [else
           (let ([said (undefined-text name)])
             (unless (string=? said "")
               (schwa-error "~s is not defined~a" name said))
             (not-a "" head " is not defined" wants-call '()))])))))

;; What is said after "x is not defined" of a call's head: of a name
;; that is one of schwa's own with -s after it, the two that schwa has.
(define (undefined-text name)
  (let* ([s (symbol->string name)]
         [n (string-length s)]
         [stem (and (> n 2) (string=? (substring s (- n 2) n) "-s")
                    (substring s 0 (- n 2)))])
    (cond
      [(and stem (schwas? (string->symbol stem))
            (schwas? (string->symbol (string-append stem "-u"))))
       (format ": ~a takes a sign, and ~a-u none" stem stem)]
      [else ""])))

;; Whether a name is one of schwa's own: a word, or the prelude's.
(define (schwas? name)
  (or (own-word? name) (and (hashtable-ref *prelude* name #f) #t)))

;; What is said after "x is given no value", of a call to a function
;; that its head says no result of: the function, and where it is.
(define (no-result-text form)
  (let ([d (and (pair? form) (id? (car form))
                (not (own-word? (id-name (car form)))) (lookup (car form)))])
    (if (and d (fn? d) (not (fn-result d)) (fn-where d))
        (format ": ~a (~a) has no result, which -> and its type after its \
                 parameters would say"
                (fn-name d) (fn-where d))
        "")))

;; Expands forms in a row: all but the last are statements.
(define (ex-body forms vars hint)
  (if (null? forms)
      (make-node '(%seq) 'void)
      (let loop ([forms forms] [stmts '()])
        (if (null? (cdr forms))
            (make-seq (reverse stmts) (ex (car forms) vars hint) hint)
            (let* ([n (ex (car forms) vars #f)]
                   [row
                    ;; which of them it is: the innermost form that a
                    ;; mistake is in
                    (fluid-let ([*cur-forms*
                                 (if (and (leaves? n) (pair? (car forms)))
                                     (cons (car forms) *cur-forms*)
                                     *cur-forms*)])
                      (stmt-forms n "a body"))])
              (loop (cdr forms) (append (reverse row) stmts)))))))

;; Expands a call's operands against the types it takes. An operand
;; gives one value, or if it has several, as a call of a function that
;; returns several, it gives them all, to as many of the types in turn.
;;
;; What a call of a function for any type binds is no matter of what is
;; in its operands. A return there is held to the types of the function
;; that is being made, which may have names of its own, and so is a call
;; of one that is for one type. So an operand is expanded with nothing
;; bound, and only its type then binds.
(define (ex-args who args types vars . first)
  (define (miscount more?)
    (schwa-error "~a takes ~a, and is given ~a" who (length types)
                 (if more? "more" "fewer")))
  (let loop ([args args] [left types] [forms '()])
    (cond
      [(null? args)
       (unless (null? left) (miscount #f))
       (reverse forms)]
      [(null? left) (miscount #t)]
      [else
       ;; `first`, if it is given, is what the first operand's node is
       ;; made by before it is coerced: an address, of a place.
       ;; the last, where more are wanted, is to give them all: it is
       ;; told their types, (return (values n none))
       (let* ([given (fluid-let ([*any-binding* #f])
                       (ex (car args) vars
                           (if (and (null? (cdr args)) (pair? (cdr left)))
                               left
                               (car left))))]
              [first? (and (pair? first) (null? forms)
                           (= (length left) (length types)))]
              [n (if first? ((car first) given) given)]
              ;; an address in the memory that the place is in, which
              ;; may be one of 64-bit addresses
              [left (if (and first? (eq? (place-word (node-type given)) 'i64))
                        (cons 'i64 (cdr left))
                        left)]
              ;; of a function for any type: the operand says what the
              ;; names in its parameter's type stand for
              [left (if (and *any-binding* (any-in? (car left))
                             (not (values-type? (node-type n))))
                        (cons (bound-type (car left) (node-type n) who)
                              (cdr left))
                        left)]
              [nt (node-type n)])
         (cond
           [(not (values-type? nt))
            (unless first? (unsaid-given! who (car left) nt (car args) vars))
            (loop (cdr args) (cdr left)
                  (cons (co n (car left) who) forms))]
           [(> (length nt) (length left)) (miscount #t)]
           ;; several values, each for a parameter: of a function for
           ;; any type, each says what the names of its type stand for
           [(not (type-fits?
                  nt
                  (let ([wanted (list-head left (length nt))])
                    (if *any-binding*
                        (map (lambda (p a)
                               (if (any-in? p) (bound-type p a who) p))
                             wanted nt)
                        wanted))))
            (schwa-error "~a is given ~a where it takes other types" who
                         (type-label nt))]
           [else
            (loop (cdr args) (list-tail left (length nt))
                  (append (reverse (seq-forms n)) forms))]))])))

(define (ex-call f args vars)
  ;; outside a function there is nowhere to write one out: it is a call
  ;; there, which a constant then refuses as it does any call. And a
  ;; function is not written out inside itself: there it is called.
  (if (and (inline? f) *local-names* (not (eq? f *cur-fn*))
           (not (memq f *inlining*)))
      (ex-inline f args vars)
      (ex-call-of f args vars)))

;;; A call of a function for any type. What each operand is says what
;;; the names in its parameter's type stand for: the box below holds
;;; them, ((name . thing) ...), while the call's operands are worked
;;; out, and ex-args fills it. A name is one thing in a call.

(define *any-binding* #f)

;; Notes what the names of a parameter's type stand for, of an operand's
;; type.
(define (match-any! p a who)
  (define (thing! p a)
    (cond
      [(tvar? p)
       (let* ([env (car *any-binding*)]
              [was (assq (tvar-name p) env)])
         (cond
           [(not was)
            (set-car! *any-binding* (cons (cons (tvar-name p) a) env))]
           [(not (eq? (cdr was) a))
            (schwa-error "~a: ~a is ~a of one that it is given, and ~a of \
                          another"
                         who (tvar-name p) (thing-label (cdr was))
                         (thing-label a))]))]
      [(and (applied? p) (applied? a)
            (eq? (applied-layout p) (applied-layout a)))
       (for-each thing! (applied-args p) (applied-args a))]
      [(and (place? p) (place? a)) (thing! (place-of p) (place-of a))]
      [else (void)]))
  (when (and (place? p) (place? a))
    (thing! (place-of p) (place-of a))))

;; A parameter's type with what its names stand for, once an operand of
;; type `a` is given for it.
(define (bound-type p a who)
  (match-any! p a who)
  (subst-type p (car *any-binding*)))

;; A type of the function's with what the call said: a name that
;; nothing said is refused.
(define (given-type t who)
  (define (one t)
    (set! *any-missed* #f)
    (let ([given (subst-type t (car *any-binding*))])
      (cond
        [(not *any-missed*) given]
        [else
         (schwa-error "~a: nothing that it is given says what ~a is" who
                      *any-missed*)])))
  (cond [(not t) t]
        [(pair? t) (map one t)]
        [else (one t)]))

;;; A library that says (uninterruptible) in its header finishes before it
;;; is stopped from outside, in a module that is interruptible. Only schwac
;;; builds such modules (schwa/expand.schwa says how). What the library's
;;; functions may call, and where they may loop, is asked in every
;;; module, by this compiler too.

;; The library that says whether a function's code runs on where other code
;; would be stopped: its body's; and of a hook the one that declared it,
;; since a session may give the hook another body.
(define (answers-for f)
  (if (hook-declared? f) (fn-lib f) (fn-body-lib f)))

;; Whether it does: the host's code does, and an uninterruptible library's.
(define (runs-on? f)
  (or (fn-import f) (lib-uninterruptible? (answers-for f))))

;; The function of an uninterruptible library whose code is being made, the
;; one being expanded or one that is written out in it; or #f.
(define (uninterruptible-here)
  (find (lambda (f) (lib-uninterruptible? (fn-body-lib f)))
        (if *cur-fn* (cons *cur-fn* *inlining*) '())))

;; Says that such a function calls what can be stopped.
(define (stops! f what)
  (schwa-error "~a is uninterruptible, and calls ~a" (lib-label (fn-body-lib f))
               what))

;; Refuses a call of a function that is a value, in such a function.
(define (runs-on-value!)
  (let ([f (uninterruptible-here)])
    (when f
      (stops! f "a function that is a value, which may be one that can be \
                 stopped"))))

;; Refuses a loop in such a function where that is written out: in one
;; that is inline, or that (inline name ...) has written out.
(define (loops-here!)
  (let ([f (uninterruptible-here)])
    (when (and f (or (inline? f) (not (eq? f *cur-fn*))))
      (schwa-error "~a is ~a and has a loop, which can be stopped: ~a is \
                    uninterruptible"
                   (fn-name f) (if (inline? f) "inline" "written out")
                   (lib-label (fn-body-lib f))))))

;; A call that is a call, whatever the function says of itself.
(define (ex-call-of f args vars)
  (unless (runs-on? f)
    (let ([from (uninterruptible-here)])
      (when from
        (stops! from (format "~a of ~a, which isn't" (fn-name f)
                             (lib-label (answers-for f)))))))
  (when (only-written-out? f)
    (schwa-error "~a is written out where it is called, with the types \
                  that each call says, and is not called otherwise"
                 (fn-name f)))
  (ref! f)
  (if (null? (fn-anys f))
      (make-node `(call ,f
                        ,@(ex-args (fn-name f) args (map cdr (fn-params f))
                                   vars))
                 (or (fn-result f) 'void))
      (fluid-let ([*any-binding* (list '())])
        (let ([given (ex-args (fn-name f) args (map cdr (fn-params f))
                              vars)])
          (make-node `(call ,f ,@given)
                     (or (given-type (fn-result f) (fn-name f)) 'void))))))

;;; A call that is written out where it is: the function's operands are
;;; worked out once each, in order, into variables of the function that
;;; calls it, and its body follows, as code of its own library that sees
;;; those variables and nothing of the caller's. Any function's call can
;;; be: (inline name operand ...) writes one out, and a function that is
;;; defined with (func inline (name ...) ...) has every call of it
;;; written out that doesn't say (call name operand ...). It is what a
;;; small helper is, in place of a macro: its parameters have types, and
;;; an operand is never worked out twice. The function is a function
;;; still, where it is called, where its value is taken, and where the
;;; host is given it.
;;;
;;; A function is not written out inside itself: a call of it there is a
;;; call. But one that calls itself last, with return_call, goes round
;;; where it is written out: the operands become its parameters, and its
;;; body is come to again, a loop.
;;;
;;; An operand that only reads a variable is given no variable of its
;;; own: the parameter borrows the caller's, and the call costs what its
;;; body does. That holds while nothing sets the variable from the read
;;; to the body's end. No operand after it does, or it is not borrowed
;;; (set-since?); and the body sees no name of the caller's, so it can
;;; set the variable only by the parameter's name. Whether it does is
;;; not known until it is expanded. So it is expanded with the variable
;;; borrowed, and what sets a variable says if that was one
;;; (borrowed-set!): then the parameter has a variable after all, set
;;; from the caller's before the body, and the body's code is gone
;;; through for every instruction that names the caller's (mend), each
;;; of which was the parameter's. Few bodies set a parameter, so few
;;; are gone through. One parameter of a call borrows a variable: the
;;; next that reads it has its own, so that what names it in the body
;;; is one parameter's.
;;;
;;; A parameter given a number can be folded into arithmetic and
;;; branch tests. Its reads keep the identity of the parameter. A write
;;; to that binding invalidates the decision. Earlier folds
;;; may already have discarded a branch. Give it a local and expand
;;; again. Each such retry removes one constant from consideration.
;;; Once the body is final, a number used often enough to make a
;;; local cheaper is copied too (reads-in, dearer?).

;;; A let's variable that is another variable and no more, [b a],
;;; borrows as a parameter does: it is known by a name that is no
;;; variable's, and every read of it is one form, a read of `a`, the
;;; same wherever it is in the code. Here the body sees both names. So
;;; whatever sets a variable looks through the lets that are borrowing,
;;; for one whose own name is set or whose variable is: that one has a
;;; variable of its own after all, set where it was bound, and the code
;;; from there to the let's end is mended. Only the forms that are its
;;; reads are, and those that set it by its name: a read of `a` by its
;;; own name is `a` still.
;;;
;;; A parameter's mending leaves marked reads alone. An ordinary let
;;; cannot borrow its inline parameter's local directly. But a read
;;; already marked for a let or a match can keep that identity through
;;; another let. Record the immediate lender. Resolve the inner name
;;; first, restoring the lender's marker unless a copy was needed.

(define *inline-fns* (make-eq-hashtable))
(define *written-out* (make-eq-hashtable)) ; used by the session
(define *inlining* '())                 ; the ones being written out
(define *inline-exit* #f)               ; (label . function): where a
                                        ; return in one goes
(define *inline-again* #f)              ; of the one being written out:
                                        ; a vector of its parameters'
                                        ; variables, of the loop that
                                        ; it is, or #f while it is none,
                                        ; and of a number for each
                                        ; parameter: 1 of one that is a
                                        ; variable of the caller's, 3
                                        ; of one that is a number
                                        ; written out, 4 of a record in
                                        ; a record of a variable's, and
                                        ; 2 once the body has set it;
                                        ; and of their types, as called;
                                        ; and what leaves the body where
                                        ; it sets a parameter that has a
                                        ; constant value, called with
                                        ; the parameter index

;; The lets' variables that have borrowed, the innermost first: each a
;; vector of what it is known by, the variable that it borrowed, whether
;; one of the two has been set, and its own name and type.
(define *borrowings* '())

;; Notes that a variable is set which a parameter of the function
;; being written out borrowed. Only the innermost is asked: its body is
;; the code being made, and names no variable of a function around it
;; but by its own parameters. And a let's variable that borrowed is
;; noted so, if it is set by what it is known by or if the variable
;; that it borrowed is.
(define (borrowed-set! w)
  (when *inline-again*
    (let ([borrowed (vector-ref *inline-again* 2)])
      (let loop ([names (vector-ref *inline-again* 0)] [k 0])
        (unless (null? names)
          (when (and (eq? (car names) w) (> (vector-ref borrowed k) 0))
            (vector-set! borrowed k 2))
          (loop (cdr names) (+ k 1))))))
  (for-each
   (lambda (r)
     (when (or (eq? (vector-ref r 0) w) (eq? (vector-ref r 1) w))
       (vector-set! r 2 #t)))
   *borrowings*))

;; Whether a let can borrow an unmarked local directly:
;; the value is a read of one and no more, which is no other's read and
;; which no parameter of the function being written out has borrowed.
(define (let-borrows? x)
  (and (pair? x) (eq? (car x) 'local.get)
       (not (number-name x))
       (not (and *inline-again*
                 (let ([borrowed (vector-ref *inline-again* 2)])
                   (let loop ([names (vector-ref *inline-again* 0)] [k 0])
                     (and (pair? names)
                          (or (and (eq? (car names) (cadr x))
                                   (> (vector-ref borrowed k) 0))
                              (loop (cdr names) (+ k 1))))))))))

;; A borrower has a name of its own. The first element is what a read
;; leaves. The second is the parameter index for a constant, otherwise
;; #f. After expansion a constant's index gives way to its read count.
;; A third element records a field offset when there is one.
(define *numbers* (make-eq-hashtable))
(define *number-names* (make-eq-hashtable))

(define (number-named name) (hashtable-ref *numbers* name #f))
(define (number-name w) (hashtable-ref *number-names* w #f))

;; What reads it: a form of its own each time, known for whose it is.
(define (number-read name)
  (let ([read (list-copy (vector-ref (number-named name) 0))])
    (hashtable-set! *number-names* read name)
    read))

;; Of a name that is no variable's, how far into the variable's record
;; the record in it is that a parameter borrowed (part-borrows?); or #f,
;; of a number or of a let's variable.
(define (borrowed-distance name)
  (let ([number (number-named name)])
    (and number (= (vector-length number) 3) (vector-ref number 2))))

;; A node that reads what a name that is no variable's borrowed. Of a
;; record in a record it is the variable's read with the distance added,
;; and a field of it is read by the variable alone (*parts*).
(define (borrowed-node name t)
  (let ([far (borrowed-distance name)]
        [read (number-read name)])
    (if far
        (let ([n (make-node `(i32.add ,read ,(distance far)) t)])
          (hashtable-set! *parts* n (cons read far))
          n)
        (make-node read t))))

;; Whether an operand is a record in a record of a variable's, which a
;; parameter of type t borrows: a read of the variable that a let's
;; variable could borrow, and that nothing has set since the clock said
;; `since`, with a distance added to it. The parameter is then known by
;; a name that is no variable's, as one is that has a number; and where
;; the body reads it, the two are worked out again: a field of it is
;; read by the variable alone, with the distance in the field's offset.
;; If the body sets it, it has a variable after all, and its reads are
;; that variable (mend). A place that is so many records on is borrowed
;; too, by 16 bytes at most (by-number!): by more, what the variable has
;; may be below 0, and no address.
(define (part-borrows? x t since)
  (and (pair? x) (eq? (car x) 'i32.add) (= (length x) 3)
       (place? t) (thing-layout (place-of t)) (not (place-memory t))
       (let ([v (cadr x)] [far (caddr x)])
         (and (pair? far) (eq? (car far) 'i32.const) (> (cadr far) 0)
              (or (hashtable-ref *distances* far #f) (<= (cadr far) 16))
              (let-borrows? v)
              (not (set-since? (cadr v) since))))))

;; Whether x is the offset=n of a load or a store.
(define (offset? x)
  (and (symbol? x)
       (let ([s (symbol->string x)])
         (and (> (string-length s) 7)
              (string=? (substring s 0 7) "offset=")))))

;; A load's or a store's operands with `far` less in their offset.
(define (offset-less w far)
  (cond
    [(null? w) '()]
    [(offset? (car w))
     (let ([s (symbol->string (car w))])
       (append (memarg-offset (- (string->number
                                  (substring s 7 (string-length s)))
                                 far))
               (cdr w)))]
    [else (cons (car w) (offset-less (cdr w) far))]))

;; How many bytes the instruction that leaves a number is.
(define (number-bytes w)
  (case (car w)
    [(f32.const) 5]
    [(f64.const) 9]
    [(v128.const) 18]
    [else
     (let* ([bits (if (eq? (car w) 'i32.const) 32 64)]
            [v (cadr w)])
       ;; the bits, as the number with a sign that they are
       (let loop ([v (if (>= v (expt 2 (- bits 1))) (- v (expt 2 bits)) v)]
                  [bytes 2])
         (if (<= -64 v 63)
             bytes
             (loop (ash v -7) (+ bytes 1)))))]))

;; Whether a number that was borrowed is more bytes written at every
;; read of it than kept in a variable: there it is written once and
;; set, and a read is two bytes.
(define (dearer? name)
  (let* ([number (number-named name)]
         [each (number-bytes (vector-ref number 0))]
         [reads (vector-ref number 1)])
    (> (* reads each) (+ each 2 (* reads 2)))))

;; Whether a parameter of a call can borrow what its operand is, and
;; what the parameter is known by then. 1 of a variable: the operand is
;; a read of it and no more, and nothing has set it since the clock
;; said `since`, which was before the first operand. 3 of a number
;; written out, including a constant passed on by another inline call.
;; A borrowed local stays borrowed if it has not changed. 4 of a
;; record within a record (part-borrows?).
(define (borrows? x since before t k)
  (let-values
      ([(how name)
        (cond
          [(part-borrows? x t since)
           (let ([name (gensym "part")])
             (hashtable-set! *numbers* name
                             (vector (cadr x) #f (cadr (caddr x))))
             (values 4 name))]
          [(not (and (pair? x)
                     (memq (car x) '(local.get i32.const i64.const
                                               f32.const f64.const
                                               v128.const))))
           (values 0 #f)]
          [(and (eq? (car x) 'local.get) (number-name x))
           (let ([name (number-name x)])
             (values (if (or (set-since? name since)
                             (set-since? (cadr x) since))
                         0
                         1)
                     name))]
          [(eq? (car x) 'local.get)
           (values (if (set-since? (cadr x) since) 0 1) (cadr x))]
          [else
           (let ([name (gensym "number")]
                 [read (list-copy x)])
             (hashtable-delete! *number-names* x)
             (hashtable-set! *numbers* name (vector read k))
             (hashtable-set! *number-names* read name)
             (values 3 name))])])
    (if (memq name before)
        (values 0 #f)
        (values how name))))

;; Gives code one variable for another, or for what is known by no
;; variable's name, a number that was borrowed or a let's variable:
;; every instruction in it that reads the one or sets it, however deep.
(define (mend w from to)
  (let ([far (borrowed-distance from)])
    (let walk ([w w])
      (let ([whose (and (pair? w) (number-name w))])
        (cond
          [(not (pair? w)) w]
          [(eq? whose from)
           ;; A snapshot of a borrowed variable may give back its read.
           (if (number-named to) (number-read to) `(local.get ,to))]
          ;; as it is, for what it is known as (distance)
          [(eq? (car w) 'i32.const) w]
          ;; another's read stays the form that it is known by: what
          ;; goes by a variable leaves a let's variable's reads be
          [whose w]
          ;; of a record in a record: the variable is its address now,
          ;; so the distance is taken from what is added to the read, in
          ;; a sum or in the offset of a field's load or store
          [(and far (eq? (car w) 'i32.add) (pair? (cdr w))
                (eq? (number-name (cadr w)) from))
           (let ([beyond (- (cadr (caddr w)) far)])
             (if (zero? beyond)
                 `(local.get ,to)
                 ;; of a record in it: what is beyond the distance
                 `(i32.add (local.get ,to) ,(distance beyond))))]
          [(and far (exists offset? (cdr w))
                (exists (lambda (x) (eq? (number-name x) from)) (cdr w)))
           (cons (car w) (walk (offset-less (cdr w) far)))]
          [(and (memq (car w) '(local.get local.set local.tee))
                (pair? (cdr w)) (eq? (cadr w) from))
           (cons* (car w) to (walk (cddr w)))]
          [else (cons (walk (car w)) (walk (cdr w)))])))))

(define (inline? f) (hashtable-ref *inline-fns* f #f))
(define (written-out? f) (hashtable-ref *written-out* f #f))
(define (written-out! f)
  (hashtable-set! *written-out* f #t))

;; How many forms of WAT w read what a name that is no variable's
;; borrowed, however deep: what is left of the reads that the body
;; made, after the ones of constants that were worked out.
(define (reads-in w name)
  (cond
    [(not (pair? w)) 0]
    [(eq? (number-name w) name) 1]
    [else
     (let loop ([w w] [n 0])
       (if (pair? w)
           (loop (cdr w) (+ n (reads-in (car w) name)))
           n))]))

;; Give one parameter its own variable. The order of these allocations
;; must be the same on a retry of the enclosing call.
(define (vary! again k params)
  (let* ([p (list-ref params k)]
         [names (vector-ref again 0)]
         [n (number-named (list-ref names k))]
         [number (list-copy (vector-ref n 0))]
         [w (new-local! (car p) (cdr p))])
    (vector-set! again 0 (append (list-head names k)
                                 (cons w (list-tail names (+ k 1)))))
    (vector-set! (vector-ref again 2) k 0)
    `(local.set ,(set-of! w) ,number)))

(define (ex-inline f args vars)
  (written-out! f)
  (if (null? (fn-anys f))
      (let* ([since *set-clock*]
             [given (ex-args (fn-name f) args (map cdr (fn-params f)) vars)])
        (written-out f given since (fn-params f) (fn-result f) '()))
      ;; of a function for any type: what it is given says the types,
      ;; and its body is written out with them known.
      (fluid-let ([*any-binding* (list '())])
        (let* ([since *set-clock*]
               [given (ex-args (fn-name f) args (map cdr (fn-params f))
                               vars)]
               [params (map (lambda (p)
                              (cons (car p)
                                    (subst-type (cdr p) (car *any-binding*))))
                            (fn-params f))])
          (written-out f given since params
                       (given-type (fn-result f) (fn-name f))
                       (car *any-binding*))))))

;; Only real writes add an entry. A retry may expose new calls, so
;; match the inputs, the types as called and the calling context.
;; Recursive calls stay calls, which can change a branch choice.
(define *inline-writes* (make-eq-hashtable))

(define (write-key params names)
  (list (and *cur-fn* (fn-seq *cur-fn*)) (map fn-seq *inlining*)
        (map (lambda (p w)
               (let ([n (number-named w)])
                 (cons (cdr p) (and n (vector-ref n 1) (vector-ref n 0)))))
             params names)))

;; The rest of it, the operands being worked out: `params` and `result`
;; are the function's, with the types that the call said, and `env` what
;; its names of types stand for.
(define (written-out f given since params result env)
  (let ([name (fn-name f)])
    (let* ([each? (= (length given) (length params))]
           [borrowed (make-vector (length params) 0)]
           ;; in the order written, which map doesn't promise; and an
           ;; operand that reads a variable makes none, or that is a
           ;; number, where the parameter can be that
           [names (let each ([ps params]
                             [given (if each? given '())]
                             [k 0]
                             [before '()])
                    (if (null? ps)
                        '()
                        (let-values ([(how theirs)
                                      (if each?
                                          (borrows?
                                           (car given) since before (cdar ps) k)
                                          (values 0 #f))])
                          (vector-set! borrowed k how)
                          (let ([w (if (> how 0)
                                       theirs
                                       (new-local! (caar ps) (cdar ps)))])
                            (cons w (each (cdr ps)
                                          (if each? (cdr given) '())
                                          (+ k 1)
                                          (if (> how 0)
                                              (cons w before)
                                              before)))))))]
           [sets (if each?
                     (let each ([names names] [given given] [k 0])
                       (cond
                         [(null? names) '()]
                         [(> (vector-ref borrowed k) 0)
                          (each (cdr names) (cdr given) (+ k 1))]
                         [else
                          (let ([set `(local.set ,(set-of! (car names))
                                                 ,(car given))])
                            (cons set (each (cdr names) (cdr given)
                                            (+ k 1))))]))
                     ;; an operand gave several: they are taken off, the
                     ;; last first
                     (append given
                             (map (lambda (w) `(local.set ,(set-of! w)))
                                  (reverse names))))]
           [key (begin
                  (set! *serial* (+ *serial* 1))
                  (make-ident name
                              (make-expn name (fn-body-lib f) #f *serial*
                                         (make-eq-hashtable) '() '())))]
           [want (and (valued? result) result)]
           [l (make-label key (label-id key) #f want #f '() #f)]
           [again (vector names #f borrowed (map cdr params) #f)]
           [table (hashtable-ref *inline-writes* f #f)]
           [prior (and table
                       (hashtable-ref table (write-key params names) #f))]
           [sets (if prior
                     (append sets
                             (let loop ([ks (cdr prior)])
                               (if (null? ks)
                                   '()
                                   (let ([set (vary! again (car ks) params)])
                                     (cons set (loop (cdr ks)))))))
                     sets)]
           [locals *locals*]
           [refs *refs*]
           [picks *picked*]
           [body
            (let expand ()
              (when (>= (length *inlining*) 128) (limit-hit "inline depth" 128))
              (expansion-charge! 2 1)
              ;; A failed attempt may have made a loop or a return.
              (vector-set! again 1 #f)
              (label-type-set! l #f)
              (set! *picked* picks)
              (let ([n (call/1cc
                        (lambda (leave)
                          (vector-set! again 4 leave)
                          (fluid-let ([*inlining* (cons f *inlining*)]
                                      [*facts* '()] [*exits* '()]
                                      [*loop-entries* '()]
                                      [*own-forms* (or *own-forms*
                                                       *cur-forms*)]
                                      [*inline-exit* (cons l f)]
                                      [*inline-again* again]
                                      [*borrowings* '()]
                                      [*code-lib* (fn-body-lib f)]
                                      [*labels* (list l)]
                                      [*rethrow* #f]
                                      [*any-env* env]
                                      [*any-names* (fn-anys f)]
                                      [*any-binding* #f])
                            (materialize
                             (ex-body (inline-body f)
                                      (map (lambda (p w)
                                             (cons* (car p) w (cdr p)))
                                           params (vector-ref again 0))
                                      want)
                             want))))])
                (cond
                  [(integer? n)
                   ;; it was left at a set. What this added to the
                   ;; function is taken back, and the parameter is a
                   ;; variable
                   (locals-back! locals)
                   (set! *refs* refs)
                   (unless prior
                     (unless table
                       (set! table (make-hashtable equal-hash equal?))
                       (hashtable-set! *inline-writes* f table))
                     (set! prior (list (write-key params names)))
                     (hashtable-set! table (car prior) prior))
                   (set-cdr! prior (append (cdr prior) (list n)))
                   (set! sets (append sets (list (vary! again n params))))
                   (set! locals *locals*)
                   (set! refs *refs*)
                   (expand)]
                  [else n])))]
           [names (vector-ref again 0)]
           [forms (cond
                    [(not result) (stmt-forms body name)]
                    [(not (eq? result 'never)) (tail-forms body result name)]
                    [(eq? (node-type body) 'never) (seq-forms body)]
                    [else
                     (schwa-error "~s is said never to return, and its \
                                   body can come to an end"
                                  name)])]
           ;; a loop only if it calls itself last
           [forms (cond
                    [(not (vector-ref again 1)) forms]
                    [want
                     `((loop ,(label-wat (vector-ref again 1))
                             (result ,@(result-types result))
                             ,@forms))]
                    [else `((loop ,(label-wat (vector-ref again 1))
                                  ,@forms))])]
           ;; a block only if a return leaves by it
           [forms (cond
                    [(not (label-type l)) forms]
                    [want
                     `((block ,(label-wat l)
                              (result ,@(result-types result))
                              ,@forms))]
                    [else `((block ,(label-wat l) ,@forms))])]
           [type (or result 'void)])
      ;; what was borrowed, and the body set after all, or a number that
      ;; is fewer bytes in a variable: the parameter has its own, in all
      ;; that the body does
      (let loop ([k 0] [ps params] [names names] [sets sets]
                 [forms forms])
        (cond
          [(null? ps)
           (let ([n (make-node `(%seq ,@sets ,@forms) type)])
             (if (null? params) n (stays! n)))]
          [(or (= (vector-ref borrowed k) 2)
               (and (= (vector-ref borrowed k) 3)
                    (begin
                      (vector-set! (number-named (car names)) 1
                                   (reads-in forms (car names)))
                      (dearer? (car names)))))
           (let* ([from (car names)]
                  [to (new-local! (caar ps) (cdar ps))]
                  [forms (mend forms from to)])
             (loop (+ k 1) (cdr ps) (cdr names)
                   (append sets
                           `((local.set ,(set-of! to)
                                        ,(if (number-named from)
                                             (node-wat
                                              (borrowed-node from
                                                             (cdar ps)))
                                             `(local.get ,from)))))
                   forms))]
          [else (loop (+ k 1) (cdr ps) (cdr names) sets forms)])))))

;; A return in a function that is written out leaves that function, and
;; not the one that it is written out in.
(define (inline-return form vars)
  (let* ([l (car *inline-exit*)]
         [f (cdr *inline-exit*)]
         [r (fn-result f)])
    (cond
      [(eq? r 'never)
       (schwa-error "return: ~s is said never to return" (fn-name f))]
      [(not r)
       (unless (null? (cdr form))
         (schwa-error "return: ~s returns nothing" (fn-name f)))
       (label-carry! l 'void 'return)
       (make-node `(br ,(label-wat l) ,@(unwind #f #t)) 'never)]
      ;; of a function for any type, its result as the call says it
      [else
       (let* ([r (label-hint l)]
              [values (ex-args 'return (cdr form) (result-types r) vars)])
         (label-carry! l r 'return)
         (make-node `(br ,(label-wat l) ,@values ,@(unwind #f #t))
                    'never))])))

;; A function that is written out and calls itself last goes round: the
;; operands are worked out, all of them, and then are its parameters,
;; and its body is come to again. So where it is written out it is a
;; loop, and takes no more room however long it goes on.
(define (ex-again f args vars)
  (let* ([again *inline-again*]
         [name (fn-name f)]
         [given (ex-args name args (vector-ref again 3) vars)])
    (loops-here!)
    (unless (vector-ref again 1)
      (set! *serial* (+ *serial* 1))
      (let ([key (make-ident name
                             (make-expn name (fn-body-lib f) #f *serial*
                                        (make-eq-hashtable) '() '()))])
        (vector-set! again 1
                     (make-label key (label-id key) #t #f 'void '() #f))))
    (make-node
     ;; the last operand is the first to be taken off
     `(%seq ,@given
            ,@(map (lambda (w) `(local.set ,(set-of! w)))
                   (reverse (vector-ref again 0)))
            (br ,(label-wat (vector-ref again 1))))
     'never)))

;; A tail call in a function that is written out, or of one that is
;; inline, is a call and a return: there is no function of its own to
;; give up.
(define (untail form vars hint)
  (let ([call (case (id-name (car form))
                [(return_call) (cdr form)]
                [(return_call_indirect) (cons 'call_indirect (cdr form))]
                [else (cons 'call_ref (cdr form))])]
        [result (if *inline-exit*
                    (fn-result (cdr *inline-exit*))
                    (fn-result *cur-fn*))])
    (ex (if result
            `(return ,call)
            `(begin ,call (return)))
        vars hint)))

;;; A function's value is its place in the module's table of functions,
;;; an i32; 0 is no function. Only the functions whose value something
;;; takes are in the table.

;; The table's name in the WAT. It is said wherever the table is meant,
;; since a table that the host gives comes before it.
(define fn-table '$table:functions)
(define *table-fns* '())                ; the functions in it, last first
(define *table-used?* #f)               ; whether anything calls through it
;; The functions whose value something took, where a session's have places
;; without: each -> #t.
(define *valued* (make-eq-hashtable))

;; Returns a function's place in the table, giving it one if it has none.
(define (fn-slot! f)
  (or (fn-slot f)
      (begin
        (set! *table-fns* (cons f *table-fns*))
        (fn-slot-set! f (length *table-fns*))
        (fn-slot f))))

;; (kind f arg ...) calls the function whose value f is, as one of the
;; signature `kind`. f is worked out first, as it is written first. As a
;; tail call, the call takes the place of the function it is in.
(define (ex-call-through sig operands vars tail?)
  (when *scanning* (audit-indirect! sig))
  (let ([who (sigdef-name sig)]
        [types (map cdr (sigdef-params sig))]
        [result (sigdef-result sig)])
    (when (null? operands)
      (schwa-error "~s takes a function's value first" who))
    (runs-on-value!)
    (set! *table-used?* #t)
    (let* ([kind (signature-type sig)]
           [f (co (ex (car operands) vars kind) kind who)]
           [keep (and (not (simple? f)) (new-local! who 'i32))]
           [since *set-clock*]
           [args (ex-args who (cdr operands) types vars)]
           ;; Plain local reads can precede a field load without
           ;; changing the loaded value or trap order.
           [keep (and (not (and (clause? f 'i32.load)
                                (clause? (car (last-pair f)) 'local.get)
                                (for-all (lambda (a) (clause? a 'local.get))
                                         args)))
                      keep)]
           ;; a variable that an operand has set since is kept after all
           [keep (or keep
                     (and (not (waits? f since (for-all quiet? args)))
                          (new-local! who 'i32)))])
      (make-node
       `(%seq ,@(if keep `((local.set ,(set-of! keep) ,f)) '())
              (,(if tail? 'return_call_indirect 'call_indirect)
               ,fn-table
               ,@(if (null? types) '() `((param ,@types)))
               ,@(if (valued? result)
                     `((result ,@(result-types result)))
                     '())
               ,@args
               ,(if keep `(local.get ,keep) f)))
       (if tail? 'never (or result 'void))))))

;; Returns the type of what a vector instruction leaves: the lanes that
;; its name begins with, where it leaves a vector; of a compare of
;; floats, the mask's. One whose name says v128 leaves a v128.
(define (instr-lanes name result)
  (if (eq? result 'v128)
      (let* ([s (symbol->string name)]
             [dot (let loop ([i 0])
                    (if (char=? (string-ref s i) #\.) i (loop (+ i 1))))]
             [lanes (string->symbol (substring s 0 dot))])
        (cond
          [(not (lanes-type? lanes)) 'v128]
          [(and (float-lanes? lanes)
                (member (substring s (+ dot 1) (string-length s))
                        '("eq" "ne" "lt" "gt" "le" "ge")))
           (mask-lanes lanes)]
          [else lanes]))
      result))

;; The instructions that put a number in every lane of a vector.
(define splats
  (map (lambda (shape) (cons (sym (car shape) ".splat") (car shape)))
       simd-shapes))

(define (ex-instr name row args vars)
  (cond
    ;; a number known as the module is built, in every lane, is a vector
    ;; written out
    [(and (assq name splats) (pair? args) (null? (cdr args)))
     (let ([n (ex (car args) vars (car (vector-ref row 1)))]
           [shape (assq (cdr (assq name splats)) simd-shapes)])
       (if (lit? n)
           (ex `(v128.const ,(car shape)
                            ,@(map (lambda (lane) (lit-value n))
                                   (iota (cadr shape))))
               vars 'v128)
           (make-node `(,name ,(co n (car (vector-ref row 1)) name))
                      (cdr (assq name splats)))))]
    [else
     (make-node `(,name ,@(ex-args name args (vector-ref row 1) vars))
                (instr-lanes name (vector-ref row 2)))]))

;; Whether x is offset=n or align=n. What follows the = is a number, of
;; digits alone: anything else is refused here, where the assembler
;; would never be done writing a negative one.
(define (memarg? x)
  (and (id? x)
       (let ([s (symbol->string (id-name x))])
         (define (starts? p)
           (and (> (string-length s) (string-length p))
                (string=? (substring s 0 (string-length p)) p)
                (let digits ([i (string-length p)])
                  (cond
                    [(= i (string-length s)) #t]
                    [(char<=? #\0 (string-ref s i) #\9) (digits (+ i 1))]
                    [else
                     (schwa-error "a number is wanted after the =")]))))
         (or (starts? "offset=") (starts? "align=")))))

;; Returns the memory that x names, or #f: a memory's name, unless a
;; variable has the name.
(define (memory-named x vars)
  (and (id? x) (not (assq x vars))
       (let ([d (lookup x)])
         (and d (memdef? d)
              (begin (ref! d) d)))))

;; Returns the type of an address of a memory, the module's own if m is
;; #f: an i32, or an i64 in a memory that says so.
(define (address-type m)
  (if (and m (memdef-wide? m)) 'i64 'i32))

;; An instruction that reads or writes memory takes a memarg, if any,
;; and its operands, the address first: a place, which says its
;; memory. (i32.load offset=4 ((@ i32 scratch) a)) reads scratch.
(define (ex-memory name row args vars)
  (let ([named (memory-first args (if (vector-ref row 3) 2 1) vars)])
    (when named (named-first name named)))
  (let* ([m #f]
         [at (address-type m)])
    (let loop ([args args] [memargs '()])
      (if (and (pair? args) (memarg? (car args)))
          (loop (cdr args) (cons (id-name (car args)) memargs))
          (let* ([type (vector-ref row 1)]
                 [store? (vector-ref row 3)]
                 [far 0]
                 ;; the memory is the one that the place is in
                 [operands
                  (ex-args name args
                           (if store? (list at type) (list at))
                           vars
                           (lambda (n)
                             (set! m (memory-of n name))
                             (by-offset n name (vector-ref row 2) m
                                        (reverse memargs)
                                        (lambda (f) (set! far f)))))])
            (make-node
             `(,name ,@(if m (list m) '())
                     ,@(offset-more (reverse memargs) far) ,@operands)
             (if store? 'void type)))))))

;; The address that an instruction which goes to memory m is given, of
;; a node, as memory-at says; but of a buffer's thing by a count, the
;; count's bytes, with the buffer's address told to `far!`, which the
;; offset is to have more.
(define (by-offset n name align m memargs far!)
  (let ([address (memory-at n name align m)]
        [part (offset-base n m (memargs-offset memargs))])
    (if part
        (begin (far! (cdr part)) (make-node (car part) 'i32))
        address)))

;; An atomic instruction: the same, with the operands that it has.
(define (ex-atomic name row args vars)
  (let ([named (memory-first args (length (vector-ref row 1)) vars)])
    (when named (named-first name named)))
  (let* ([m #f]
         [at (address-type m)])
    (let loop ([args args] [memargs '()])
      (if (and (pair? args) (memarg? (car args)))
          (loop (cdr args) (cons (id-name (car args)) memargs))
          (let* ([far 0]
                 [operands
                  (ex-args name args (cons at (cdr (vector-ref row 1))) vars
                           (lambda (n)
                             (set! m (memory-of n name))
                             (by-offset n name (vector-ref row 3) m
                                        (reverse memargs)
                                        (lambda (f) (set! far f)))))])
            (make-node `(,name ,@(if m (list m) '())
                               ,@(offset-more (reverse memargs) far)
                               ,@operands)
                       (vector-ref row 2)))))))

;; An instruction that names a lane of a vector: the lane comes first,
;; a number known as the module is built, after the memarg of one that
;; goes to memory. (f32x4.extract_lane 2 v) is v's third float.
(define (ex-lane name row args vars)
  (let ([named (and (vector-ref row 4) (pair? args)
                    (memory-named (car args) vars))])
    (when named (named-first name named)))
  (let* ([m #f]
         [types (if (vector-ref row 4)
                    (cons (address-type m) (cdr (vector-ref row 2)))
                    (vector-ref row 2))])
    (let loop ([args args] [memargs '()])
      (cond
        [(and (vector-ref row 4) (pair? args) (memarg? (car args)))
         (loop (cdr args) (cons (id-name (car args)) memargs))]
        [(null? args) (schwa-error "~a takes a lane first" name)]
        [else
         (let ([lane (const-number (car args) (format "~a's lane" name)
                                   vars)])
           (unless (and (exact? lane) (integer? lane)
                        (>= lane 0) (< lane (vector-ref row 1)))
             (schwa-error "~a: ~s is not one of its ~a lanes" name lane
                          (vector-ref row 1)))
           ;; the memory is the one that the place is in
           (let ([operands
                  (if (vector-ref row 4)
                      (ex-args name (cdr args) types vars
                               (lambda (n)
                                 (set! m (memory-of n name))
                                 (memory-at n name (vector-ref row 4) m)))
                      (ex-args name (cdr args) types vars))])
             (make-node `(,name ,@(if m (list m) '()) ,@(reverse memargs)
                                ,lane ,@operands)
                        (instr-lanes name (vector-ref row 3)))))]))))

;;; -- the forms that the expander knows itself

(define-special (begin form vars hint)
  (ex-body (cdr form) vars hint))

;; Whether x names a type where a variable's value could be.
(define (type-name? x vars)
  (or (and (pair? x)
           (or (named? (car x) 'ref) (place-form? x)))
      (and (id? x)
           (not (assq x vars))
           (or (value-type? (id-name x))
               (let ([d (lookup x)])
                 (and d (or (talias? d) (nominal? d) (gc-type? d)) #t))))))

;; What leaves what a variable of type t begins as, WAT.
(define (zero-of t)
  (cond
    [(ref-type? t) `(ref.null ,(ref-kind t))]
    [(place? t) '(i32.const 0)]
    [(eq? t 'v128) '(v128.const i64x2 0 0)]
    [else (lit->wat 0 t)]))

;; (let ([name init] [name type init] [name type] ...) body ...): each
;; variable is a local of the function, in scope for what follows it.
;; [(name ...) init] names the several values that init has. One with no
;; first value is 0, or none, each time that the let is come to.
;; WebAssembly begins a function's variables so and nothing sets them
;; again: where the let may be come to again, it sets the variable
;; itself.
(define-special (let form vars hint)
  (unless (and (pair? (cdr form)) (list? (cadr form)))
    (schwa-error "it is (let ([name value] ...) form ...)"))
  (fluid-let ([*borrowings* *borrowings*])
    (let ([n (let-bindings form vars hint *borrowings*)])
      ;; Do not accumulate out-of-scope facts across unrolled turns.
      (set! *facts* (filter (lambda (f) (memq (car f) vars)) *facts*))
      n)))

;; Keeps what a let says of a variable that it gives no type, which
;; `var` is then: `b` is its [name value].
(define (unsaid! var b vars)
  (when (and (= (length b) 2) (not (type-name? (cadr b) vars)))
    (hashtable-set! *unsaid* var (cons b vars)))
  var)

;; A let's variables, bound one after another, and then its forms.
;; `around` is the lets' variables that were borrowing as it began; one
;; of its own that borrows is in `sets` where it was bound, as itself.
(define (let-bindings form vars hint around)
  (let loop ([bindings (cadr form)] [vars vars] [sets '()])
    (if (null? bindings)
        (let ([sets (reverse sets)] [body (ex-body (cddr form) vars hint)])
          (if (and (pair? sets) (compiler-private? (car form))
                   (eq? *borrowings* around))
              (stack-fields sets body hint)
              (let-end around sets body hint)))
        (let* ([b (let ([b (car bindings)])
                    (unless (and (pair? b) (list? b)
                                 (or (pair? (car b)) (<= 2 (length b) 3)))
                      (schwa-error "a variable is [name value] or [name \
                                    type value]"))
                    b)]
               [name (car b)]
               [several? (and (pair? name) (pair? (cdr b)))]
               [b (if several? (let-several b vars) b)]
               [typed? (and (pair? (cdr b)) (pair? (cddr b)))]
               [bare? (and (not several?)
                           (pair? (cdr b)) (null? (cddr b))
                           (type-name? (cadr b) vars))]
               [type (and (not several?) (or typed? bare?)
                          (resolve-type (cadr b)))]
               [init (cond [several? (caddr b)]
                           [bare? #f]
                           [typed?
                            (let ([n (ex (caddr b) vars type)])
                              (when (id? name)
                                (unsaid-given! (id-name name) type
                                               (node-type n) (caddr b) vars))
                              n)]
                           [else (materialize (ex (cadr b) vars #f) #f)])]
               [type (or type (node-type init))])
          (cond
            [several?
             ;; [(name ...) init]: init's values go to the names, the last
             ;; value first, as they come off
             (let* ([names (car b)]
                    [types (node-type init)]
                    ;; in the order written, which map doesn't promise
                    [wat-names (let each ([names names] [types types])
                                 (if (null? names)
                                     '()
                                     (let ([w (new-local! (car names)
                                                          (car types))])
                                       (cons w (each (cdr names)
                                                     (cdr types))))))])
               (loop (cdr bindings)
                     (append (reverse (map (lambda (n w t) (cons* n w t))
                                           names wat-names types))
                             vars)
                     (append (map (lambda (w) `(local.set ,(set-of! w)))
                                  wat-names)
                             (reverse (seq-forms init))
                             sets)))]
            [else
             (unless (id? name)
               (schwa-error "~s is not a variable's name"
                            (form->datum name)))
             (unless (value-type? type)
               (schwa-error "~s is given no value~a" (id-name name)
                            (if (or typed? bare?)
                                ""
                                (no-result-text (cadr b)))))
             (when (and (nominal? type) (not init))
               (schwa-error "S5004: nominal values require an initializer"))
             (when (and (never-none? type) (not init))
               (schwa-error "~s can't be none, and is given no first \
                             value: give it one, or say ~a, which begins \
                             as none"
                            (id-name name)
                            (type-label (if (place? type)
                                            (place-or-none type)
                                            (nullable-of type)))))
             (let ([value (and init (co init type (id-name name)))])
               (if (and value
                        (or (let-borrows? value)
                            (and (eq? (car value) 'local.get)
                                 (number-name value)
                                 (hashtable-ref *read-from* init #f))))
                   ;; another variable's name and no more: it borrows
                   ;; that one
                   (let* ([w (gensym "variable")]
                          [read (list 'local.get (cadr value))]
                          [from (or (number-name value) (cadr value))]
                          [r (vector w from #f name type)])
                     (hashtable-set! *numbers* w (vector read #f))
                     (hashtable-set! *number-names* read w)
                     (set! *borrowings* (cons r *borrowings*))
                     (loop (cdr bindings)
                           (cons (unsaid! (cons* name w type) b vars) vars)
                           (cons r sets)))
                   (let* ([wat-name (new-local! name type)]
                          [value (or value
                                     (and (come-again?) (zero-of type)))])
                     (loop (cdr bindings)
                           (cons (unsaid! (cons* name wat-name type) b vars)
                                 vars)
                           (if value
                               (cons `(local.set ,(set-of! wat-name) ,value)
                                     sets)
                               sets)))))])))))

;; The private let of split-owned snapshots distinct fields in order.
;; Feed their values to the first call in that order, or keep one on
;; the stack underneath a void call whose operands only read. A tee
;; retains the local for any later reads. Trim removes it otherwise.
(define (stack-fields sets body hint)
  (define (reads? set arg)
    (and (pair? arg) (eq? (car arg) 'local.get) (eq? (cadr arg) (cadr set))))
  (define (tee set) (cons 'local.tee (cdr set)))
  (define (feed sets args)
    (if (null? sets)
        args
        (and (pair? args) (reads? (car sets) (car args))
             (let ([rest (feed (cdr sets) (cdr args))])
               (and rest (cons (tee (car sets)) rest))))))
  (let* ([row (seq-forms body)]
         [call (and (pair? row) (car row))]
         [args (and (pair? call) (eq? (car call) 'call) (cddr call))])
    (cond
      [(and args (feed sets args))
       => (lambda (args)
            (seq-node (cons (cons* 'call (cadr call) args) (cdr row)) body))]
      [(and args (null? (cdr sets)) (pair? (cdr row)) (null? (cddr row))
            (reads? (car sets) (cadr row)) (not (fn-result (cadr call)))
            (for-all quiet? args))
       (seq-node (list (tee (car sets)) call) body)]
      [else (make-seq sets body hint)])))

;; A let's end. A variable that borrowed, and that was set after all,
;; or the one it borrowed: it has its own, set where it was bound, in
;; all that comes after. The last bound is the first seen to.
(define (let-end around stmts body hint)
  (let loop ([rs *borrowings*] [stmts stmts] [body body])
    (cond
      ;; a number that it leaves has its type, as it had after the
      ;; variable was set
      [(eq? rs around)
       (if (eq? *borrowings* around)
           (make-seq stmts body hint)
           (stays! (make-seq stmts
                             (if (null? stmts) (materialize body hint) body)
                             hint)))]
      [(or (vector-ref (car rs) 2) (number-named (vector-ref (car rs) 1)))
       (let* ([r (car rs)]
              [name (vector-ref r 0)]
              [from (vector-ref r 1)]
              [changed (vector-ref r 2)]
              [to (if changed
                      (new-local! (vector-ref r 3) (vector-ref r 4))
                      from)]
              [copy (and changed
                         `(local.set ,(set-of! to)
                                     ,(if (number-named from)
                                          (number-read from)
                                          `(local.get ,from))))])
         (loop (cdr rs)
               (let from-it ([s stmts])
                 (if (eq? (car s) r)
                     (let ([more (mend (cdr s) name to)])
                       (if copy (cons copy more) more))
                     (cons (car s) (from-it (cdr s)))))
               (make-node (mend (node-wat body) name to) (node-type body))))]
      [else (loop (cdr rs) (remq (car rs) stmts) body)])))

;; Checks a binding of several names, [(name ...) init], and returns it
;; with its init expanded already, as (names #f init-node): init must
;; have a value for each name.
(define (let-several b vars)
  (let ([names (car b)])
    (unless (and (list? names) (for-all id? names) (pair? (cdr b))
                 (null? (cddr b)))
      (schwa-error "~a is not [(name ...) form]" (short-form b)))
    (twice-named! names "a binding names " " twice"))
  (let ([names (car b)]
        [init (ex (cadr b) vars #f)])
    (unless (and (values-type? (node-type init))
                 (= (length (node-type init)) (length names)))
      (schwa-error "~a names ~a values, and is given ~a"
                   (short-form names) (length names)
                   (type-label (node-type init))))
    (list names #f init)))

;; The type of several nodes of which one is taken, as an if's branches
;; are: `who` is the form, and `parts` what it calls them. They leave
;; the same type, apart from those that jump away, and a number among
;; them takes the others' type.
(define (nodes-type nodes hint who parts)
  ;; a string is what its address will be
  (let* ([types (map (lambda (n) (if (str? n) (str-type) (node-type n)))
                     nodes)]
         [valued (filter valued? types)]
         [lits (filter lit? nodes)])
    (cond
      [(for-all (lambda (t) (eq? t 'never)) types) 'never]
      [(for-all (lambda (t) (memq t '(void never))) types) 'void]
      [(memq 'void types)
       (schwa-error "~a: one of its ~a has no value" who parts)]
      [(pair? valued)
       (let ([t (fold-left
                 (lambda (t u)
                   (or (unify-types t u)
                       (schwa-error "~a: its ~a are ~a and ~a" who parts
                                    (type-label t) (type-label u))))
                 (car valued) (cdr valued))])
         (when (and (pair? lits) (values-type? t))
           (schwa-error "~a: its ~a are ~a and a number" who parts t))
         ;; a place, or none: a place that may be none
         (if (and (place? t) (exists none? lits))
             (place-or-none t)
             t))]
      ;; numbers, beside what jumps away, are all the value there is
      [(value-type? hint) hint]
      [(for-all (lambda (n) (eq? (default-type (lit-value n)) 'i32)) lits)
       'i32]
      [else 'f32])))

(define (branch-type a b hint)
  (nodes-type (list a b) hint 'if "branches"))

;; A source decision may use operators on constants, but no local (not
;; even a constant parameter being inlined). A type query inspects its
;; argument with the ordinary name and type rules.
(define *static-test* #f)
;; Preserve provenance even once a lazy address has been placed.
(define *lazy-konsts* (make-weak-eq-hashtable))

(define (not-static)
  (schwa-error "S3001: ~a needs a build-time constant" *static-test*))

(define (static-decision who x vars)
  (fluid-let ([*static-test* who])
    (let ([n (untyped (ex x vars 'i32) #f)])
      (unless (and (lit? n) (exact? (lit-value n)) (integer? (lit-value n)))
        (not-static))
      n)))

;; Check an erased arm in a private expansion context. Keep diagnostics
;; and work charges. The value that escapes is used only for its type
;; or literal fit. In particular, no instruction can reach the linker.
(define (probe thunk)
  (define (copy-label l)
    (make-label (label-key l) (label-wat l) (label-loop? l) (label-hint l)
                (label-type l) (label-vars l) (label-jumped l)))
  (define (copy-match pair)
    (let ([s (cdr pair)])
      (if s (cons (car pair) (make-snapshot (snapshot-source s) #f)) pair)))
  (define (copy-inline a)
    (vector (vector-ref a 0) (vector-ref a 1) (vector-copy (vector-ref a 2))
            (vector-ref a 3) (lambda (slot) (void))))
  (let ([table *table-fns*])
    (fluid-let ([*static-test* #f] [*picked* *picked*]
                [*labels* (map copy-label *labels*)]
                [*inline-exit* (and *inline-exit*
                                    (cons (copy-label (car *inline-exit*))
                                          (cdr *inline-exit*)))]
                [*inline-again* (and *inline-again*
                                     (copy-inline *inline-again*))]
                [*inline-writes* (make-eq-hashtable)]
                [*written-out* (make-eq-hashtable)]
                [*locals* *locals*] [*refs* *refs*]
                [*local-names* (and *local-names*
                                    (hashtable-copy *local-names* #t))]
                [*set-clock* *set-clock*] [*borrowings* '()]
                [*last-set* (hashtable-copy *last-set* #t)]
                [*facts* *facts*] [*exits* '()] [*loop-entries* '()]
                [*read-only* (map copy-match *read-only*)] [*observed* '()]
                [*rethrow* (and *rethrow* (list-copy *rethrow*))]
                [*table-fns* table] [*table-used?* #f]
                [*valued* (make-eq-hashtable)] [*ref-fns* '()]
                [*kept* (list *static-top* *segments* *held*)]
                [*placed-konsts* '()])
      (dynamic-wind
        void thunk
        (lambda ()
          (for-each (lambda (w) (watch-user-set! w #f)) *observed*)
          (let undo ([fs *table-fns*])
            (unless (eq? fs table)
              (fn-slot-set! (car fs) #f)
              (undo (cdr fs))))
          (when (or (pair? *placed-konsts*) (not (= *static-top* (car *kept*))))
            (memory-back!)))))))

(define (folded-choice parts pick arm other? hint who names branches)
  ;; Expand in source order, isolating each untaken arm. Materialize
  ;; a literal with its joined type even when its peer will be erased.
  (let* ([entry *facts*] [taken #f]
         [arms (map-in-order
                (lambda (x)
                  (if (eq? x pick)
                      (begin (set! taken (arm x)) taken)
                      (probe (lambda () (set! *facts* entry) (arm x)))))
                parts)]
         [t (cond [(not other?) 'void]
                  [branches (if-result-type branches (car arms) (cadr arms)
                                            hint)]
                  [else (nodes-type arms hint who names)])]
         [result (if (and (eq? t 'void) taken (eq? (node-type taken) 'never))
                     'never t)]
         [code '()])
    (for-each
     (lambda (n)
       (cond
         [(eq? n taken) (set! code (part-forms n t who))]
         [(and (valued? t) (str? n)) (void)]
         [else (part-forms n t who)]))
     arms)
    (with-held-origin
     (make-node (if (and (pair? code) (null? (cdr code)))
                    (car code) (cons '%seq code)) result)
     (and taken (place? t) (held-origin taken)))))

;; How many times a known if or case picked a branch.
(define *picked* 0)

(define-special (if form vars hint) (ex-if form vars hint #f))
(define-special (static-if form vars hint) (ex-if form vars hint #t))

(define (ex-if form vars hint static?)
  (unless (and (list? form) (<= 3 (length form) 4))
    (schwa-error "it is (if test branch), or (if test branch branch)"))
  (let* ([source (if static?
                     (static-decision 'static-if (cadr form) vars)
                     (ex (cadr form) vars 'i32))]
         [test (untyped source #t)]
         [rest (cddr form)])
    (cond
      [(lit? test)
       (unless (and (exact? (lit-value test)) (integer? (lit-value test)))
         (schwa-error "if: ~s is not a truth" (lit-value test)))
       (set! *picked* (+ *picked* 1))
       (let ([edges (test-paths source)]
             [no? (zero? (lit-value test))]
             [other? (pair? (cdr rest))])
         (define (arm second?)
           (set! *facts* (if second? (cdr edges) (car edges)))
           (if-branch (if second? (cadr rest) (car rest))
                      second? vars hint))
         (set! *facts* (cdr edges))
         (cond
           [(not static?)
            (folded-choice (if other? '(#f #t) '(#f)) no? arm other?
                           hint 'if "branches" rest)]
           [(or (not no?) other?) (arm no?)]
           [else (make-node '(%seq) 'void)]))]
      [else
       (if-of (co (as-truth test "if") 'i32 "if's test") rest vars vars
              hint test)])))

;; A branch of an if: a form, or several, the first branch's as (then
;; form ...) and the second's as (else form ...).
(define (if-branch b second? vars hint)
  (when (and (pair? b) (named? (car b) (if second? 'then 'else)))
    (schwa-error "an if's first branch is (then ...), and its second \
                  (else ...)"))
  (if (and (pair? b) (named? (car b) (if second? 'else 'then)))
      (ex-body (cdr b) vars hint)
      (ex b vars hint)))

;; Refuses an or that is one branch, where the other is a place.
(define (or-of-places form n other)
  (when (and (eq? (node-type n) 'i32) (place? (node-type other))
             (eq? (own-head (branch-last form)) 'or))
    (schwa-error "if: its branches are i32 and ~a: (or a b) is 1 or 0, and \
                  (some-or a b) is the place a, or b where a is none"
                 (type-label (node-type other)))))

;; Folded and dynamic arms use the same context and the same join.
(define (if-result-type branches a b hint)
  (or-of-places (car branches) a b)
  (or-of-places (cadr branches) b a)
  (branch-type a b hint))

;; An if of a test that is made already, and of its branches, one or
;; two. `yes` is what the first branch has in scope: more than the
;; second by a name, where the test gave one (if-some).
(define (if-of test rest yes vars hint source)
  (let* ([paths (test-paths source)]
         [a (begin (set! *facts* (car paths))
                   (if-branch (car rest) #f yes hint))]
         [left (normal-facts a)]
         [b (begin (set! *facts* (cdr paths))
                   (and (pair? (cdr rest))
                        (if-branch (cadr rest) #t vars hint)))])
    (set! *facts* (or (join-facts left (if b (normal-facts b) *facts*)) '()))
    (if (not b)
        (let ([forms (stmt-forms a "if")])
          ;; an if that does nothing but jump is a jump that asks
          (make-node (if (and (= (length forms) 1) (pair? (car forms))
                              (eq? (caar forms) 'br)
                              (= (length (car forms)) 2))
                         `(br_if ,(cadar forms) ,test)
                         `(if ,test (then ,@forms)))
                     'void))
        (let ([t (if-result-type rest a b hint)])
          (if (valued? t)
              (make-node `(if (result ,@(result-types t)) ,test
                              (then ,@(tail-forms a t "if"))
                              (else ,@(tail-forms b t "if")))
                         t)
              (make-node `(if ,test
                              (then ,@(stmt-forms a "if"))
                              (else ,@(stmt-forms b "if")))
                         t))))))

;; Keys are the resolved bindings, compared by identity. A counter has
;; no snapshot. A match has the binding whose value it tests, if it
;; borrows that binding, and whether it needs a copy.
(define *read-only* '())
(define-record-type snapshot (fields source (mutable copy)))

;; Follow execution order in the completed body, including the value
;; before its store. Within a loop an earlier read may run again.
(define (match-used-after-set? body mark local)
  ;; 0 before a store, 1 after a store, 2 after a subsequent read.
  (define (walk state w)
    (cond
      [(or (= state 2) (not (pair? w))) state]
      [(and (= state 1) (eq? (number-name w) mark)) 2]
      [(eq? (car w) 'if)
       ;; Both arms start from the state after the test.
       (let* ([args (if (eq? (caadr w) 'result) (cddr w) (cdr w))]
              [in (walk state (car args))])
         (max (walk in (cadr args)) (walk in (cddr args))))]
      [else
       (let ([out (fold-left walk state w)])
         (cond
           [(and (eq? (car w) 'loop) (> out 0) (> (reads-in w mark) 0)) 2]
           [(and (memq (car w) '(local.set local.tee))
                 (eq? (cadr w) local)) (max out 1)]
           [else out]))]))
  (= (walk 0 body) 2))

;; A new match name denotes the value at the test. A simple local can
;; lend that value until the source binding is assigned in the branch.
;; Mark the test and the snapshot's reads so trim can combine any copy
;; with the test. A constant parameter already retries on a write.
;; A computed place is kept in a local as part of its test.
(define (with-match n vars name type hint emit)
  (let* ([read (node-wat n)]
         [source (hashtable-ref *read-from* n #f)]
         [b (and source
                 (memq (car read) '(local.get i32.const i64.const)) source)]
         [borrow (and b (eq? (car read) 'local.get)
                      (not (assq b *read-only*)) b)]
         [mark (and borrow (gensym "snapshot"))]
         [wat (or mark (and b (cadr b)) (new-local! name type))]
         [snapshot (make-snapshot borrow #f)])
    (define (bind id t)
      (let ([entry (cons* id wat t)])
        (set! *read-only* (cons (cons entry snapshot) *read-only*))
        (cons entry vars)))
    (when mark
      (hashtable-set! *numbers* mark (vector read #f)))
    (let ([body (fluid-let ([*read-only* *read-only*])
                  (emit b wat bind))])
      (if mark
          (let* ([copy (and (snapshot-copy snapshot)
                            (match-used-after-set? (node-wat body) mark
                                                   (cadr b)))]
                 [to (if copy (new-local! (car b) (cddr b)) (cadr b))]
                 [code (make-node (mend (node-wat body) mark to)
                                  (node-type body))])
            (if copy
                (make-seq `((local.set ,(set-of! to) ,read)) code hint)
                code))
          body))))

;; (if-some (name place) ...) binds the tested value in the first
;; branch as a place that can't be none.
(define (ex-if-some form vars hint)
  (unless (and (list? form) (<= 3 (length form) 4)
               (list? (cadr form)) (= (length (cadr form)) 2)
               (id? (caadr form)))
    (schwa-error "it is (if-some (name place) branch), or with a branch \
                  more"))
  (let* ([name (caadr form)]
         [n (materialize (ex (cadadr form) vars #f) #f)]
         [t (node-type n)])
    (unless (place? t)
      (schwa-error "if-some takes a place that may be none, and is given ~a"
                   (type-label t)))
    (let ([test (co (as-truth n "if-some") 'i32 "if-some")]
          [sure (place-sure t)])
      (with-match n vars name sure hint
        (lambda (b wat bind)
          (if-of (if b (node-wat (read-local wat t))
                     `(local.tee ,(set-of! wat) ,test))
                 (cddr form) (bind name sure) vars hint n))))))

;;; -- blocks, and the jumps that leave them

;; A block around the form being expanded, which a jump can name.
(define-record-type label
  (fields key                   ; the identifier that names it
          wat                   ; its name in the WAT
          loop?                 ; whether a jump to it goes back to its start
          hint                  ; the type that the block's place wants
          (mutable type)        ; what a jump to it carries: void, or a
                                ; type, or #f while nothing jumps to it
          vars                  ; the variables where it begins
          (mutable jumped)))    ; whether a jump names it

(define *labels* '())                   ; innermost first

;; A marker on the target stack has a restore call for a key. It is
;; invisible to label lookup. Evaluate the outgoing operands before
;; appending these statements. Each leaves those values on the stack.
(define (unwind stop emit?)
  (let loop ([ls *labels*])
    (cond
      [(or (null? ls) (eq? stop (car ls))) '()]
      [(pair? (label-key (car ls)))
       (unless emit?
         (schwa-error "S6002: unsupported transfer across a frame"))
       (let* ([l (car ls)]
              [n (ex (label-key l) (label-vars l) #f)])
         (append (stmt-forms n 'frame-scope) (loop (cdr ls))))]
      [else (loop (cdr ls))])))

;; Only a global's defining code may save it. In a macro that is
;; the library of the identifier, even in a differently named import.
;; Never fall back to the use site or through a shadowing local.
(define (saved-global id vars)
  (and (id? id) (not (assq id vars))
       (let* ([lib (if (ident? id) (expn-lib (ident-expn id)) (base-lib))]
              [g (lib-ref lib (id-name id))])
         (and (gvar? g) (eq? (gvar-lib g) lib) (gvar-mutable? g)
              (memq (gvar-type g) '(i32 i64 f32 f64)) g))))

;; Evaluate the globals once in declaration order. Both the snapshots
;; and the restore plan are private, so the body cannot alter either.
(define (saved-state form vars)
  (unless (and (pair? (cdr form)) (pair? (cddr form))
               (list? (cadr form)) (pair? (cadr form)))
    (schwa-error "S6002: expected (with-saved (global ...) body ...)"))
  (let ([seen (make-eq-hashtable)] [home (base-lib)])
    (let* ([bindings
            (map (lambda (id)
                   (let ([g (saved-global id vars)])
                     (when (or (not g) (hashtable-contains? seen g))
                       (schwa-error
                         "S6002: save distinct, private numeric globals"))
                     (hashtable-set! seen g #t)
                     (when (lib-checked? home) (global-effect! g 'with-saved))
                     (list (private-in 'saved home) id)))
                 (cadr form))]
           [restore
            (cons (private-in 'begin home)
                  (map (lambda (b) (list 'set! (cadr b) (car b))) bindings))])
      (values bindings restore))))

(define-special (with-saved form vars hint)
  (let-values ([(bindings restore) (saved-state form vars)])
    (ex `(let ,bindings (frame-scope ,restore ,@(cddr form))) vars hint)))

;; A throwing restore on a jump could run twice. A module-local
;; restore is synthesized only by the checked pass, which records
;; a no-throw, no-host constraint on the designated cleanup call.
(define (frame-restore? id)
  (and (ident? id) (ident-expn id)
       (let ([lib (expn-lib (ident-expn id))] [d (lookup id)])
         (and lib (fn? d) (eq? (def-lib d) lib)
              (or (and (lib-checked? lib) (compiler-private? id))
                  (and (or (named? id 'region-restore!)
                           (named? id 'owned-free!))
                       (eq? lib (hashtable-ref *libs*
                                              '(meta checked-runtime) #f)))
                  (and (named? id 'frame-back!) (not (lib-module? lib))
                       (equal? (lib-name lib) '(ggg base))))))))

(define-special (frame-scope form vars hint)
  (ex-frame-scope form vars hint #t))

(define (restore-form? form)
  (let ([id (car form)])
    (cond
      ;; Composite releases and saved globals emit private sequences.
      [(and (compiler-private? id) (named? id 'begin)) #t]
      [(not (frame-restore? id)) #f]
      [(and (named? id 'owned-free!)
            (eq? (expn-lib (ident-expn id))
                 (hashtable-ref *libs* '(meta checked-runtime) #f)))
       (and (= (length form) 3)
            (let ([p (cadr form)] [size (caddr form)])
              (and (list? p) (= (length p) 2)
                   (named? (car p) 'i32) (ident? (cadr p))
                   (or (integer? size)
                       (and (list? size) (= (length size) 2)
                            (compiler-private? (car size))
                            (eq? (cadr p) (cadr size)))))))]
      [else (and (= (length form) 2) (id? (cadr form)))])))

(define (ex-frame-scope form vars hint protect?)
  (unless (and (pair? (cdr form)) (pair? (cddr form))
               (list? (cadr form)) (pair? (cadr form))
               (restore-form? (cadr form)))
    (schwa-error "S6002: use with-frame for frame cleanup"))
  (let* ([restore (cadr form)]
         [l (make-label restore #f #f #f #f vars #f)]
         [body (fluid-let ([*labels* (cons l *labels*)])
                 (if protect?
                     (ex-try (cddr form) `((catch_all ,restore)) vars hint #t)
                     (ex-body (cddr form) vars hint)))])
    (if (eq? (node-type body) 'never)
        body
        (let ([body (materialize body hint)]
              [after (stmt-forms (ex restore vars #f) 'frame-scope)])
          (make-node `(%seq ,@(seq-forms body) ,@after) (node-type body))))))

(define (prelude-id? id)
  (and (ident? id) (ident-expn id)
       (eq? (expn-lib (ident-expn id))
            (def-lib (hashtable-ref *prelude* 'for #f)))))

;; A user label of the same spelling remains an ordinary label.
(define (turn-word? id)
  (and (ident? id) (memq (id-name id) '(break continue)) (prelude-id? id)))

;; Returns the block that is named break or continue, the innermost, or
;; #f. A loop leaves its turn by a jump to continue, which is inside it
;; or is the loop, and itself by one to break, which is around it. So
;; one that is met before any continue is a loop with neither, which
;; jumps by names of its own, and no jump of these goes past it: it
;; would leave more than who reads it sees.
(define (turn-label id)
  (let ([word (id-name id)])
    (let out ([ls *labels*] [turn? #f])
      (and (pair? ls)
           (let* ([l (car ls)] [key (label-key l)])
             (cond
               [(and (turn-word? key) (eq? (id-name key) word)) l]
               [(turn-word? key) (out (cdr ls) #t)]
               [(and (label-loop? l) (id? key) (not turn?))
                (schwa-error "~a: the loop ~a around this is no while, for \
                              or forever: it is gone round, and left, by a \
                              br to a name"
                             word (id-name key))]
               [else (out (cdr ls) turn?)]))))))

;; Returns the block that an identifier names, the innermost of that
;; name, or #f. A name that a macro's template wrote is a block of the
;; same use's, or failing that, what the name is where the macro was
;; used.
(define (label-named id)
  (cond
    [(find (lambda (l) (eq? (label-key l) id)) *labels*)]
    [(ident? id)
     (let ([l (label-named (use-site-id id))])
       (when l (not-taken! id))
       l)]
    [else #f]))

(define (resolve-label id who)
  (unless (id? id)
    (schwa-error "~a: ~a is not a block's name" who (short-form id)))
  (or (label-named id)
      (schwa-error "~a: there is no block ~s around this" who (id-name id))))

(define (find-label id who)
  (let ([l (resolve-label id who)])
    (unwind l #f)
    (label-jumped-set! l #t)
    l))

;; A tail call can turn any surrounding inline call into a loop later.
;; Trim removes redundant initializers once all loops are known.
(define (come-again?)
  (or (pair? *inlining*) (exists label-loop? *labels*)))

;; Expands forms whose values are wanted together: one form's own, or
;; several's in a row.
(define (ex-several forms vars hint)
  (if (and (pair? forms) (null? (cdr forms)))
      (materialize (ex (car forms) vars hint) hint)
      ((hashtable-ref *special* 'values #f) (cons 'values forms) vars
                                            hint)))

;; Notes that a jump to a block carries t, a type or void. The first
;; jump to a block that carries any says what the block's value is; the
;; other jumps to it, and its end, must leave the same. A reference is
;; carried as what the block's place wants, where it is of that: the
;; jumps after it, and the block's end, may then leave another kind of
;; it, or none.
(define (label-carry! l t who)
  (let ([had (label-type l)]
        [hint (label-hint l)]
        [name (id-name (label-key l))])
    (cond
      [(and (label-loop? l) (not (eq? t 'void)))
       (schwa-error "~a: a jump back to the loop ~s carries nothing" who
                    name)]
      [(not had)
       (label-type-set! l (if (and hint (ref-type? t) (ref-type? hint)
                                   (type-fits? t hint))
                              hint
                              t))]
      [(type-fits? t had) (void)]
      [(eq? t 'void)
       (schwa-error "~a: a jump to ~s carries ~a, and this one nothing" who
                    name (type-label had))]
      [(eq? had 'void)
       (schwa-error "~a: a jump to ~s carries nothing, and this one ~a" who
                    name (type-label t))]
      [else
       (schwa-error "~a: a jump to ~s carries ~a, and this one ~a" who name
                    (type-label had) (type-label t))])))

;; Expands the values that a jump carries to the blocks it may leave,
;; which all take the same, and returns their WAT.
(define (jump-values labels forms vars who)
  (if (null? forms)
      (begin
        (for-each (lambda (l) (label-carry! l 'void who)) labels)
        '())
      (let* ([known (find (lambda (l) (valued? (label-type l))) labels)]
             [node (and (not known)
                        (ex-several forms vars (label-hint (car labels))))]
             [t (if known (label-type known) (node-type node))])
        (unless (valued? t)
          (schwa-error "~a: what it carries has no value" who))
        (for-each (lambda (l) (label-carry! l t who)) labels)
        (if known
            (ex-args who forms (result-types t) vars)
            (seq-forms node)))))

;; (block label form ...) and (loop label form ...), as WAT has them; the
;; label may be left out. A jump to a block's label leaves the block, and
;; a jump to a loop's goes back to its start. A block's value is what
;; the jumps to it carry, which its end must leave too; a block that
;; nothing jumps to, and a loop, has its body's. One that ends by jumping
;; and that nothing leaves never ends: it can stand where a value is
;; wanted, as a return can.
(define (ex-block form vars hint)
  (let* ([kind (id-name (car form))]
         [key (and (pair? (cdr form)) (id? (cadr form)) (cadr form))]
         [rest (if key (cddr form) (cdr form))])
    (when (eq? kind 'loop) (loops-here!))
    (if (eq? kind 'try_table)
        ;; what it catches goes to blocks around it, not to itself
        (let split ([rest rest] [catches '()])
          (if (and (pair? rest) (table-catch? (car rest)))
              (split (cdr rest) (cons (ex-catch (car rest)) catches))
              (ex-block* kind key (reverse catches) rest vars hint)))
        (ex-block* kind key '() rest vars hint))))

;; A block of a kind, with its label's name or #f, what follows its head
;; in the WAT, and its body.
(define (ex-block* kind key extra forms vars hint)
  (let* ([loop? (eq? kind 'loop)]
         [l (and key
                 (make-label key (label-id key) loop? hint
                             (and loop? 'void) vars #f))]
         [head (if l (list kind (label-wat l)) (list kind))]
         [picks *picked*]
         [out (and l (not loop?) (cons l #f))]
         [entry (and l loop? (pair? *facts*) (map loop-entry *facts*))]
         [body (fluid-let ([*labels* (if l (cons l *labels*) *labels*)]
                           [*loop-entries* (if entry (cons entry *loop-entries*)
                                               *loop-entries*)]
                           [*exits* (if out (cons out *exits*) *exits*)])
                 (when entry (set! *facts* entry))
                 (materialize (ex-body forms vars hint) hint))]
         [t (node-type body)]
         [carried (and l (not loop?) (label-type l))])
    (when out
      (set! *facts* (or (join-facts (cdr out) (normal-facts body)) '())))
    ;; a loop that nothing goes back to is a block, and is written as
    ;; one where it is meant: else it is a loop that was to go on. But
    ;; in a function that is written out, the jump can be in a branch
    ;; that what the call gives leaves out
    (when (and loop? (not (and l (label-jumped l)))
               (or (null? *inlining*) (= picks *picked*)))
      (schwa-error "a loop that nothing jumps back to runs once, as a \
                    block does: (while test ...) and (forever ...) repeat"))
    (cond
      ;; what a loop has around it to be left by, and its turn, is there
      ;; where something leaves by it
      [(and (eq? kind 'block) (turn-word? key) (not (label-jumped l)))
       body]
      [(valued? carried)
       (make-node
        `(,@head (result ,@(result-types carried)) ,@extra
                 ,@(tail-forms body carried
                               (format "the end of the block ~s"
                                       (as-read (id-name key)))))
        carried)]
      [(and carried (valued? t))
       (schwa-error "the block ~s ends with ~a, and a jump to it carries \
                     nothing"
                    (id-name key) (type-label t))]
      [(valued? t)
       (make-node `(,@head (result ,@(result-types t)) ,@extra
                           ,@(seq-forms body))
                  t)]
      [(and (eq? t 'never) (not carried))
       (make-node `(,@head ,@extra ,@(seq-forms body)) 'never)]
      [else (make-node `(,@head ,@extra ,@(seq-forms body)) 'void)])))

(define-special (block form vars hint) (ex-block form vars hint))
(define-special (loop form vars hint) (ex-block form vars hint))

;; (br label value ...) leaves the block, carrying the values to it.
;; (br loop variable value) goes back to a loop's start with a variable
;; set on the way: the one that the name is where the loop begins. The
;; value is of the type that the variable had there, whatever a form
;; between has found it to be: the jump leaves every such form. A
;; list's walk steps so, whose variable is a place in its body and may
;; be none where it begins.
(define-special (br form vars hint)
  (unless (pair? (cdr form))
    (schwa-error "br: it is (br label value ...)"))
  (let ([l (resolve-label (cadr form) 'br)]
        [rest (cddr form)])
    (label-jumped-set! l #t)
    (if (and (label-loop? l) (pair? rest))
        (let* ([name (car rest)]
               [b (and (id? name) (assq name (label-vars l)))]
               ;; a jump that a macro wrote is said to be the macro's
               [who (if (ident? (label-key l))
                        (expn-macro (ident-expn (label-key l)))
                        'br)])
          (unless (= (length rest) 2)
            (schwa-error
             "~a: to a loop it is (br loop v value), v from before it"
             who))
          (unless b
            (schwa-error "~a: ~a is no variable from before the loop: a \
                          jump back to a loop sets one, (br loop v value)"
                         who (short-form name)))
          (let ([value (ex-given b (cadr rest) vars (label-vars l)
                                 (id-name name))])
            (make-node
             `(%seq (local.set ,(set-of! (cadr b)) ,value)
                    (br ,(label-wat l) ,@(unwind l #t)))
             'never)))
        (let ([carry (jump-values (list l) rest vars 'br)])
          (jump-facts! l *facts*)
          (make-node `(br ,(label-wat l) ,@carry ,@(unwind l #t)) 'never)))))

;; (break) leaves the loop that it is in, a while, a for, a forever or
;; another of the prelude's; and (continue) leaves the turn, and the
;; loop goes on as it does when a turn ends: a for counts, a list's walk
;; steps.
(define (ex-turn form)
  (let ([word (id-name (car form))])
    (unless (null? (cdr form)) (schwa-error "~a takes nothing" word))
    (let ([l (or (turn-label (car form))
                 (schwa-error "~a: there is no loop around this" word))])
      (label-jumped-set! l #t)
      (label-carry! l 'void word)
      (jump-facts! l *facts*)
      (make-node `(br ,(label-wat l) ,@(unwind l #t)) 'never))))

(define-special (break form vars hint) (ex-turn form))
(define-special (continue form vars hint) (ex-turn form))

;; (br_if label value ... test) leaves the block if the test holds; if
;; it doesn't, the values that it would have carried are left here. A
;; test that is known as the module is built is no test: the jump is a
;; br, or nothing.
(define-special (br_if form vars hint) (ex-br-if form vars hint #f))
(define-special (static-br_if form vars hint) (ex-br-if form vars hint #t))

(define (ex-br-if form vars hint static?)
  (unless (and (pair? (cdr form)) (pair? (cddr form)))
    (schwa-error "br_if: it is (br_if label value ... test)"))
  (let* ([rest (cddr form)]
         [x (car (last-pair rest))]
         [choice (and static? (static-decision 'static-br_if x vars))]
         [l (if (and choice (zero? (lit-value choice)))
                (begin
                  (unless (id? (cadr form))
                    (schwa-error "br_if: a block's name is wanted"))
                  #f)
                (resolve-label (cadr form) 'br_if))]
         ;; A carried value runs before the test, even on fallthrough.
         [forms (list-head rest (- (length rest) 1))]
         [want (cond [(not l) hint]
                     [(valued? (label-type l)) (label-type l)]
                     [else (label-hint l)])]
         [n (and (pair? forms) (ex-several forms vars want))]
         [test (or choice (ex x vars 'i32))]
         [skip? (and (lit? test) (zero? (lit-value test)))])
    (when (and (lit? test)
               (not (and (exact? (lit-value test))
                         (integer? (lit-value test)))))
      (schwa-error "br_if: ~s is not a truth" (lit-value test)))
    (when (and n (not (valued? (node-type n))))
      (schwa-error "br_if: what it carries has no value"))
    (when (and l (or (label-type l) (label-loop? l) (not skip?)))
      (label-carry! l (if n (node-type n) 'void) 'br_if))
    (if skip?
        (or n (make-node '(%seq) 'void))
        (begin
          (unwind l #f)
          (label-jumped-set! l #t)
          (let* ([paths (test-paths test)]
                 [carry (if n (seq-forms n) '())])
            (jump-facts! l (car paths))
            (set! *facts* (cdr paths))
            (if (lit? test)
                (make-node `(br ,(label-wat l) ,@carry) 'never)
                (make-node `(br_if ,(label-wat l) ,@carry
                                   ,(co (as-truth test 'br_if) 'i32 'br_if))
                           (label-type l))))))))

;; (br_table label ... value ... index) leaves the block that the index
;; picks, counting the labels from 0; the last label is for every other
;; index. The blocks' names come first, as many as there are, then what
;; the jump carries, which every one of the blocks must want, and the
;; index last.
(define-special (br_table form vars hint)
  (let ([rest (cdr form)])
    (when (or (null? rest) (null? (cdr rest)))
      (schwa-error "br_table: it is (br_table label ... value ... index)"))
    (let loop ([before (list-head rest (- (length rest) 1))] [labels '()])
      (cond
        [(and (pair? before)
              (let ([key (car before)])
                (cond
                  [(id? key) (label-named key)]
                  [(and (pair? key) (null? (cdr key))
                        (or (named? (car key) 'break)
                            (named? (car key) 'continue)))
                   (turn-label (car key))]
                  [else #f])))
         => (lambda (l)
              (unwind l #f)
              (label-jumped-set! l #t)
              (loop (cdr before) (cons l labels)))]
        [(null? labels) (find-label (car before) 'br_table)]
        [else
         (let* ([labels (reverse labels)]
                [carry (jump-values labels before vars 'br_table)]
                [index (co (ex (car (last-pair rest)) vars 'i32) 'i32
                           'br_table)])
           (for-each (lambda (l) (jump-facts! l *facts*)) labels)
           (make-node `(br_table ,@(map label-wat labels) ,@carry ,index)
                      'never))]))))

;;; -- case

;; Returns a number as the i32 that a case's key is.
(define (case-key v what)
  (unless (and (exact? v) (integer? v)
               (>= v (- (expt 2 31))) (< v (expt 2 32)))
    (schwa-error "case: ~a is ~s, which is not an i32" what v))
  (if (>= v (expt 2 31)) (- v (expt 2 32)) v))

;; Returns f of each of xs, worked out in their order.
(define (map-in-order f xs)
  (if (null? xs)
      '()
      (let ([y (f (car xs))])
        (cons y (map-in-order f (cdr xs))))))

;; (case index [(key ...) form ...] ... [else form ...]) runs the forms
;; of the clause that has the index among its keys, or else's, or none.
;; The index is an i32, and a key is a number known as the module is
;; built: a constant's name, or a character. Like an if, a case with an
;; else has its clauses' value. Keys that are close together are found
;; by one jump through a table, however many they are, and keys that are
;; far apart by a test each. Only the selected clause of a static-case
;; is expanded.
(define-special (case form vars hint) (ex-case form vars hint #f))
(define-special (static-case form vars hint) (ex-case form vars hint #t))

(define (ex-case form vars hint static?)
  (unless (pair? (cdr form))
    (schwa-error "case: it is (case index [(key ...) form ...] ...)"))
  (let* ([index (if static?
                    (static-decision 'static-case (cadr form) vars)
                    (ex (cadr form) vars 'i32))]
         [clauses (cddr form)]
         [other (and (pair? clauses)
                     (let ([last (car (last-pair clauses))])
                       (and (pair? last) (named? (car last) 'else)
                            last)))]
         [clauses (if other
                      (list-head clauses (- (length clauses) 1))
                      clauses)]
         [keys (map-in-order
                (lambda (c)
                  (unless (and (pair? c) (pair? (car c)) (list? (car c)))
                    (schwa-error "case: ~a is not [(key ...) form ...]"
                                 (short-form c)))
                  (map-in-order
                   (lambda (k)
                     (case-key
                      (if static?
                          (lit-value (static-decision 'static-case k vars))
                          (const-number k "a case's key" vars))
                      "a key"))
                   (car c)))
                clauses)])
    (let loop ([all (apply append keys)])
      (unless (null? all)
        (when (memv (car all) (cdr all))
          (schwa-error "case: the key ~s is there twice" (car all)))
        (loop (cdr all))))
    (case-of index keys
             (map (lambda (c) (cons vars (cdr c))) clauses)
             (and other (cons vars (cdr other)))
             hint (not static?))))

;; The rest of a case, its index worked out and its keys known: each
;; clause is the variables that it sees and then its forms, and so is
;; the else, if there is one. A case-is gives each clause a name of its
;; own.
(define (case-of index keys clauses other hint ordinary?)
  ;; a constant of a type is known too
  (let ([index (untyped index #t)])
    (if (lit? index)
        (let* ([v (case-key (lit-value index) "the index")]
               [pick (let find ([cs clauses] [ks keys])
                       (cond [(null? cs) other]
                             [(memv v (car ks)) (car cs)]
                             [else (find (cdr cs) (cdr ks))]))])
          (define (arm c) (ex-body (cdr c) (car c) hint))
          (set! *picked* (+ *picked* 1))
          (cond
            [ordinary?
             (folded-choice (if other (append clauses (list other)) clauses)
                            pick arm other hint 'case "clauses" #f)]
            [pick (arm pick)]
            [else (make-node '(%seq) 'void)]))
        (let* ([index (co index 'i32 "a case's index")]
               [entry *facts*]
               [out (and (not other) entry)]
               [arm (lambda (c)
                      (set! *facts* entry)
                      (let ([n (ex-body (cdr c) (car c) hint)])
                        (set! out (join-facts out (normal-facts n)))
                        n))]
               [bodies (map-in-order arm clauses)]
               [other (and other (arm other))]
               [t (if other
                      (nodes-type (append bodies (list other)) hint 'case
                                  "clauses")
                      'void)]
               [count (length (apply append keys))]
               [low (if (zero? count) 0 (apply min (apply append keys)))]
               [high (if (zero? count) 0 (apply max (apply append keys)))])
          (set! *facts* (or out '()))
          (make-node
           (if (and (>= count 4) (<= (- high low -1) (* 4 count)))
               (case-table index keys bodies other t low high)
               (case-tests index keys bodies other t))
           t)))))

;; Returns one of a form's parts, as a case's clause is, as the forms
;; that leave the type of the whole.
(define (part-forms body t who)
  (if (valued? t)
      (tail-forms body t who)
      (stmt-forms body who)))

(define (case-forms body t) (part-forms body t 'case))

;; Returns what says a block's result in the WAT.
(define (block-result t)
  (if (valued? t) `((result ,@(result-types t))) '()))

;; A case as a test for each clause, one inside the other's else.
(define (case-tests index keys bodies other t)
  (let* ([keep (and (not (simple? index)) (new-local! 'case 'i32))]
         [get (if keep `(local.get ,keep) index)])
    (define (test keys)
      (let ([one `(i32.eq ,get (i32.const ,(car keys)))])
        (if (null? (cdr keys))
            one
            `(i32.or ,one ,(test (cdr keys))))))
    (define (chain keys bodies)
      (if (null? keys)
          (if other (case-forms other t) '())
          (let ([rest (chain (cdr keys) (cdr bodies))])
            `((if ,@(block-result t) ,(test (car keys))
                  (then ,@(case-forms (car bodies) t))
                  ,@(if (null? rest) '() `((else ,@rest))))))))
    `(%seq ,@(cond [keep `((local.set ,(set-of! keep) ,index))]
                   ;; with no clause to test it, it is still worked out
                   [(null? keys) `((drop ,index))]
                   [else '()])
           ,@(chain keys bodies))))

;; A case as a jump through a table: a block for each clause, one inside
;; the other, each clause's forms after the end of its block, and
;; innermost a br_table that leaves the block of the index's clause.
;;
;;   (block end
;;     (block else
;;       (block clause-1
;;         (block clause-0
;;           (br_table clause-0 clause-1 ... else (- index low)))
;;         the first clause's forms
;;         (br end))
;;       the second clause's forms
;;       (br end))
;;     else's forms)
(define (case-table index keys bodies other t low high)
  (set! *serial* (+ *serial* 1))
  (let* ([end (sym "$case~" *serial*)]
         [names (map (lambda (i) (sym end "." i)) (iota (length keys)))]
         [else-name (sym end ".else")]
         [default (if other else-name end)]
         ;; for each index from low to high, its clause's block
         [table (map (lambda (i)
                       (let which ([keys keys] [names names])
                         (cond [(null? keys) default]
                               [(memv (+ low i) (car keys)) (car names)]
                               [else (which (cdr keys) (cdr names))])))
                     (iota (- high low -1)))])
    (let wrap ([inner `((br_table
                         ,@table ,default
                         ,(if (zero? low)
                              index
                              `(i32.sub ,index (i32.const ,low)))))]
               [names names]
               [bodies bodies])
      (cond
        [(pair? names)
         (wrap `((block ,(car names) ,@inner)
                 ,@(case-forms (car bodies) t)
                 ;; the last clause of a case with no else is at its end
                 ,@(if (or (eq? (node-type (car bodies)) 'never)
                           (and (not other) (null? (cdr names))))
                       '()
                       `((br ,end))))
               (cdr names) (cdr bodies))]
        [other
         `(block ,end ,@(block-result t)
                 (block ,else-name ,@inner)
                 ,@(case-forms other t))]
        [else `(block ,end ,@inner)]))))

;;; -- references and tables

;; (ref.null kind) is no reference, of the type that kind says: func,
;; extern or exn.
(define-special (ref.null form vars hint)
  (let ([t (and (= (length form) 2) (id? (cadr form))
                (let ([d (lookup (cadr form))])
                  (cond
                    [(and d (gc-type? d)) d]
                    [(and d (sigdef? d)) (sigref-of d)]
                    [(assq (id-name (cadr form)) ref-kinds) => cdr]
                    [else #f])))])
    (unless t
      (schwa-error "ref.null: it is (ref.null kind), where kind is one of \
                    ~s, or a struct's, an array's or a signature's name"
                   (map car ref-kinds)))
    (ref-type! t)
    (make-node `(ref.null ,(ref-kind t)) t)))

;; (ref.is_null x) is whether a reference is none.
(define-special (ref.is_null form vars hint)
  (unless (= (length form) 2)
    (schwa-error "ref.is_null: it is (ref.is_null reference)"))
  (let ([n (ex (cadr form) vars #f)])
    (unless (ref-type? (node-type n))
      (schwa-error "ref.is_null: ~a is not a reference"
                   (type-label (node-type n))))
    (make-node `(ref.is_null ,@(seq-forms n)) 'i32)))

;; The functions that a reference is taken of: the module says them
;; ahead of its code, as WebAssembly asks.
(define *ref-fns* '())

;; (ref.func name) is a reference to a function, which is never none;
;; (ref.func kind name) is one that says its signature, for call_ref.
(define-special (ref.func form vars hint)
  (let* ([kind (and (= (length form) 3) (id? (cadr form))
                    (lookup (cadr form)))]
         [name (car (last-pair form))]
         [f (and (<= 2 (length form) 3) (id? name) (lookup name))])
    (unless (and f (fn? f))
      (not-a "ref.func: " name " is not a function" '(function) '()))
    (raw-function! f)
    (when (= (length form) 3)
      (unless (and kind (sigdef? kind))
        (schwa-error "ref.func: ~a is not a signature"
                     (short-form (cadr form))))
      (unless (and (equal? (map cdr (fn-params f))
                           (map cdr (sigdef-params kind)))
                   (equal? (fn-result f) (sigdef-result kind)))
        (schwa-error "ref.func: ~s is not a ~s" (fn-name f)
                     (sigdef-name kind))))
    (ref! f)
    (unless (memq f *ref-fns*) (set! *ref-fns* (cons f *ref-fns*)))
    (let ([t (nonnull-of (if kind (sigref-of kind) 'funcref))])
      (ref-type! t)
      (make-node `(ref.func ,f) t))))

;; (call_ref kind r arg ...) calls the function that r refers to, as one
;; of the signature `kind`: no table is looked in, and nothing is
;; checked but that r is not none. (return_call_ref ...) is the same as
;; the last thing a function does.
(define (ex-call-ref form vars tail?)
  (let ([who (id-name (car form))])
    (unless (>= (length form) 3)
      (schwa-error "~a: it is (~a kind reference arg ...)" who who))
    (let* ([sig (and (id? (cadr form)) (lookup (cadr form)))]
           [_ (unless (and sig (sigdef? sig))
                (schwa-error "~a: ~a is not a signature" who
                             (short-form (cadr form))))]
           [_ (runs-on-value!)]
           [t (sigref-of sig)]
           [result (sigdef-result sig)]
           [r (co (ex (caddr form) vars t) t who)]
           [keep (and (not (simple? r)) (new-local! who t))]
           [since *set-clock*]
           [args (ex-args who (cdddr form) (sigref-params t) vars)]
           [keep (or keep
                     (and (not (waits? r since (for-all quiet? args)))
                          (new-local! who t)))])
      (ref! t)
      (when tail?
        (unless (and *cur-fn* (equal? result (fn-result *cur-fn*)))
          (schwa-error "~a: the function called returns ~a, and this one \
                        doesn't"
                       who (if result (type-label result) "nothing"))))
      (make-node `(%seq ,@(if keep
                                  `((local.set ,(set-of! keep) ,r))
                                  '())
                        (,who ,t ,@args ,(if keep `(local.get ,keep) r)))
                 (if tail? 'never (or result 'void))))))

(define-special (call_ref form vars hint) (ex-call-ref form vars #f))
(define-special (return_call_ref form vars hint)
  (unwind #f #f)
  (if *inline-exit*
      (untail form vars hint)
      (ex-call-ref form vars #t)))

;; Expands a form that must be a reference, and returns its node.
(define (ref-operand form vars who)
  (let ([n (ex form vars #f)])
    (unless (ref-type? (node-type n))
      (schwa-error "~a: ~a is not a reference" who
                   (type-label (node-type n))))
    n))

;; (ref.as_non_null r) is r as a reference that can't be none: it traps
;; if r is none.
(define-special (ref.as_non_null form vars hint)
  (unless (= (length form) 2)
    (schwa-error "ref.as_non_null: it is (ref.as_non_null reference)"))
  (let ([n (ref-operand (cadr form) vars 'ref.as_non_null)])
    (make-node `(ref.as_non_null ,@(seq-forms n))
               (nonnull-of (node-type n)))))

;; (br_on_null label r) leaves the block if r is none, carrying nothing;
;; if it isn't, r is here, as a reference that can't be none.
(define-special (br_on_null form vars hint)
  (unless (= (length form) 3)
    (schwa-error "br_on_null: it is (br_on_null label reference)"))
  (let ([l (find-label (cadr form) 'br_on_null)]
        [n (ref-operand (caddr form) vars 'br_on_null)])
    (label-carry! l 'void 'br_on_null)
    (jump-facts! l *facts*)
    (make-node `(br_on_null ,(label-wat l) ,@(seq-forms n))
               (nonnull-of (node-type n)))))

;; (br_on_non_null label r) leaves the block if r is something, carrying
;; it there as a reference that can't be none; if r is none, nothing is
;; left here.
(define-special (br_on_non_null form vars hint)
  (unless (= (length form) 3)
    (schwa-error "br_on_non_null: it is (br_on_non_null label reference)"))
  (let ([l (find-label (cadr form) 'br_on_non_null)]
        [n (ref-operand (caddr form) vars 'br_on_non_null)])
    (label-carry! l (nonnull-of (node-type n)) 'br_on_non_null)
    (jump-facts! l *facts*)
    (make-node `(br_on_non_null ,(label-wat l) ,@(seq-forms n)) 'void)))

(define (table-named id who)
  (let ([d (and (id? id) (lookup id))])
    (unless (and d (tabledef? d))
      (schwa-error "~a: ~a is not a table" who (short-form id)))
    (ref! d)
    d))

;; The instructions on a table, which is named first, as WAT has them:
;;
;;   (table.get t i)           the reference at place i
;;   (table.set t i x)
;;   (table.size t)
;;   (table.grow t x n)        n more places, each holding x: the size it
;;                             had, or -1 if it may not grow so far
;;   (table.fill t i x n)      x in n places from i
;;   (table.copy to from i j n)  n places of `from`, from j, to i of `to`
;;
;; A place that a table doesn't have traps.
;; Returns the type of a place's number in a table: an i32, or an i64
;; in a table that says so.
(define (place-type t)
  (if (tabledef-wide? t) 'i64 'i32))

(define (table-instr form vars count types result)
  (let ([name (id-name (car form))])
    (unless (= (length form) (+ count 1))
      (schwa-error "~a takes ~a operands" name count))
    (let* ([t (table-named (cadr form) name)]
           [at (place-type t)])
      (make-node `(,name ,t
                         ,@(ex-args name (cddr form)
                                    (types (tabledef-type t) at) vars))
                 (result (tabledef-type t) at)))))

(define-special (table.get form vars hint)
  (table-instr form vars 2 (lambda (t at) (list at)) (lambda (t at) t)))
(define-special (table.set form vars hint)
  (table-instr form vars 3 (lambda (t at) (list at t))
               (lambda (t at) 'void)))
(define-special (table.size form vars hint)
  (table-instr form vars 1 (lambda (t at) '()) (lambda (t at) at)))
(define-special (table.grow form vars hint)
  (table-instr form vars 3 (lambda (t at) (list t at)) (lambda (t at) at)))
(define-special (table.fill form vars hint)
  (table-instr form vars 4 (lambda (t at) (list at t at))
               (lambda (t at) 'void)))

(define-special (table.copy form vars hint)
  (unless (= (length form) 6)
    (schwa-error "table.copy: it is (table.copy to from i j n)"))
  (let ([to (table-named (cadr form) 'table.copy)]
        [from (table-named (caddr form) 'table.copy)])
    (unless (type-fits? (tabledef-type from) (tabledef-type to))
      (schwa-error "table.copy: ~s holds ~a, and ~s ~a" (tabledef-name to)
                   (type-label (tabledef-type to)) (tabledef-name from)
                   (type-label (tabledef-type from))))
    (make-node `(table.copy ,to ,from
                            ,@(ex-args 'table.copy (cdddr form)
                                       (list (place-type to)
                                             (place-type from)
                                             ;; as many as the narrower
                                             ;; of the two can say
                                             (if (and (tabledef-wide? to)
                                                      (tabledef-wide? from))
                                                 'i64
                                                 'i32))
                                       vars))
               'void)))

(define (elems-named id who)
  (let ([d (and (id? id) (lookup id))])
    (unless (and d (elemdef? d))
      (schwa-error "~a: ~a is not elements kept aside" who (short-form id)))
    (ref! d)
    d))

;; (table.init table elements to from n) puts n of the functions that
;; are kept aside, from the one at `from`, in the table's places from
;; `to`; (elem.drop elements) lets them go.
(define-special (table.init form vars hint)
  (unless (= (length form) 6)
    (schwa-error "table.init: it is (table.init table elements to from n)"))
  (let ([t (table-named (cadr form) 'table.init)]
        [e (elems-named (caddr form) 'table.init)])
    (unless (type-fits? 'funcref (tabledef-type t))
      (schwa-error "table.init: ~s holds ~a, and the elements are \
                    functions"
                   (tabledef-name t) (type-label (tabledef-type t))))
    (make-node `(table.init ,t ,e
                            ,@(ex-args 'table.init (cdddr form)
                                       (list (place-type t) 'i32 'i32) vars))
               'void)))

(define-special (elem.drop form vars hint)
  (unless (= (length form) 2)
    (schwa-error "elem.drop: it is (elem.drop elements)"))
  (make-node `(elem.drop ,(elems-named (cadr form) 'elem.drop)) 'void))

;; (call_indirect table kind place arg ...) calls the function at a
;; place of a table, as one of the signature `kind`; it traps if there
;; is none there, or one of another kind. (return_call_indirect ...) is
;; the same as the last thing a function does. A function's value, the
;; i32 that (kind f arg ...) calls through, is a place in a table of
;; the module's own, and needs none of this.
(define (ex-call-table form vars tail?)
  (let ([who (id-name (car form))])
    (unless (>= (length form) 4)
      (schwa-error "~a: it is (~a table kind place arg ...)" who who))
    (let* ([t (table-named (cadr form) who)]
           [sig (lookup (caddr form))]
           [_ (unless (and sig (sigdef? sig))
                (schwa-error "~a: ~a is not a signature" who
                             (short-form (caddr form))))]
           [_ (runs-on-value!)]
           [types (map cdr (sigdef-params sig))]
           [result (sigdef-result sig)]
           [at (place-type t)]
           [place (co (ex (cadddr form) vars at) at who)]
           [keep (and (not (simple? place)) (new-local! who at))]
           [since *set-clock*]
           [args (ex-args who (cddddr form) types vars)]
           [keep (or keep
                     (and (not (waits? place since (for-all quiet? args)))
                          (new-local! who at)))])
      (unless (eq? (tabledef-type t) 'funcref)
        (schwa-error "~a: ~s holds ~a, and a call is of a function" who
                     (tabledef-name t) (type-label (tabledef-type t))))
      (when tail?
        (unless (and *cur-fn* (equal? result (fn-result *cur-fn*)))
          (schwa-error "~a: the function called returns ~a, and this one \
                        doesn't"
                       who (if result (type-label result) "nothing"))))
      (make-node
       `(%seq ,@(if keep `((local.set ,(set-of! keep) ,place)) '())
              (,who ,t
                    ,@(if (null? types) '() `((param ,@types)))
                    ,@(if (valued? result)
                          `((result ,@(result-types result)))
                          '())
                    ,@args
                    ,(if keep `(local.get ,keep) place)))
       (if tail? 'never (or result 'void))))))

(define-special (call_indirect form vars hint)
  (ex-call-table form vars #f))
(define-special (return_call_indirect form vars hint)
  (unwind #f #f)
  (if *inline-exit*
      (untail form vars hint)
      (ex-call-table form vars #t)))

;; (local.tee x value) sets a variable, and is the value too.
(define-special (local.tee form vars hint)
  (let ([b (and (= (length form) 3) (id? (cadr form))
                (assq (cadr form) vars))])
    (unless b
      (schwa-error "local.tee: it is (local.tee variable value)"))
    (let ([value (ex-given b (caddr form) vars vars 'local.tee)])
      (make-node `(local.tee ,(set-of! (cadr b)) ,value) (cddr b)))))

;;; -- what the collector keeps
;;; A struct or an array is made where the engine keeps it, and not in
;;; the module's memory: it lasts for as long as a reference to it does,
;;; and is taken back when none is left, with nothing for the program to
;;; give back. A reference to one is a value of its type, which may be
;;; none; reading through none traps.
;;;
;;;   (struct.new point 1.0 2.0)      a point, its fields given
;;;   (struct.new_default point)      one of zeros and nones
;;;   (point.x p)                     a field, which set! sets
;;;   (array.new bytes 0 n)           n elements, each 0
;;;   (array.new_default bytes n)
;;;   (array.new_fixed points p q)    the elements given
;;;   (array.get a i)   (array.set a i x)   (array.len a)
;;;   (array.fill a i x n)            x in n places from i
;;;   (array.copy to i from j n)
;;;   (ref.test point r)              whether r is a point, and not none
;;;   (ref.cast point r)              r as a point; traps if it is other
;;;   (ref.eq a b)                    whether two are one and the same

;; Returns the fields of a struct as (name storage type get set?) each:
;; those of the struct that it is a kind of, and then its own. They are
;; read where the struct is defined, and not before they are wanted: a
;; struct may hold references to itself, and to a type that is defined
;; after it.
(define (struct-fields d)
  (unless (structdef-ready? d)
    (structdef-fields-set!
     d (append
        (if (structdef-parent d) (struct-fields (structdef-parent d)) '())
        (map (lambda (f)
               (cons (car f)
                     (storage-of (cadr f) (structdef-lib d)
                                 (type-where (structdef-where d)
                                             (structdef-name d)))))
             (structdef-fields d))))
    (structdef-ready?-set! d #t))
  (structdef-fields d))

;; Returns an array's elements, as (storage type get set?).
(define (array-elem d)
  (unless (arraydef-ready? d)
    (arraydef-elem-set! d (storage-of (arraydef-elem d) (arraydef-lib d)
                                      (type-where (arraydef-where d)
                                                  (arraydef-name d))))
    (arraydef-ready?-set! d #t))
  (arraydef-elem d))

;; Returns where a struct or an array is, for a mistake in its types:
;; they are read when they are first wanted, which is not where they
;; were written.
(define (type-where where name)
  (if where (format "~a: ~a" where name) (format "~a" name)))

;; Returns what a field or an element of a type is, as written in
;; library lib: (storage type get set?). A field narrower than an i32 is
;; an i32 as it is read, with its sign or without it, as a layout's is.
;; (const type) is one that is given as its struct or array is made, and
;; never set after. `where` is the type that it is of, for a mistake.
(define (storage-of form lib where)
  (define (packed storage get)
    (list storage 'i32 get))
  (if (and (pair? form) (eq? (car form) 'const) (pair? (cdr form))
           (null? (cddr form)))
      (append (list-head (storage-of (cadr form) lib where) 3) '(#f))
      (append
       (case (and (symbol? form) form)
         [(i8) (packed 'i8 '_s)]
         [(u8) (packed 'i8 '_u)]
         [(i16) (packed 'i16 '_s)]
         [(u16) (packed 'i16 '_u)]
         [else
          ;; read where it was written, whoever is the first to want
          ;; it: an inline function of another library may be
          (let ([t (fluid-let ([*lib* lib] [*cur-fn* #f] [*code-lib* #f]
                               [*cur-where* where] [*cur-forms* '()])
                     (resolve-type form))])
            (raw-interface! '() t)
            (list (wasm-type t) t '||))])
       '(#t))))

;; Returns a field's or an element's type as its definition writes it.
(define (storage-wat storage set?)
  (if set? `(mut ,storage) storage))

(define (struct-named id who)
  (let ([d (and (id? id) (lookup id))])
    (unless (and d (structdef? d))
      (schwa-error "~a: ~a is not a struct" who (short-form id)))
    (ref! d)
    d))

(define (array-named id who)
  (let ([d (and (id? id) (lookup id))])
    (unless (and d (arraydef? d))
      (schwa-error "~a: ~a is not an array's type" who (short-form id)))
    (ref! d)
    d))

(define-special (struct.new form vars hint)
  (let ([d (struct-named (and (pair? (cdr form)) (cadr form)) 'struct.new)])
    (make-node `(struct.new ,d
                            ,@(ex-args (structdef-name d) (cddr form)
                                       (map caddr (struct-fields d)) vars))
               (nonnull-of d))))

(define-special (struct.new_default form vars hint)
  (let ([d (struct-named (and (pair? (cdr form)) (cadr form))
                         'struct.new_default)])
    (unless (= (length form) 2)
      (schwa-error "struct.new_default takes a struct's name, and no more"))
    (when (exists never-none? (map caddr (struct-fields d)))
      (schwa-error "struct.new_default: a field of ~s can't be none, and \
                    has no value to begin as: struct.new gives each field \
                    one"
                   (structdef-name d)))
    (make-node `(struct.new_default ,d) (nonnull-of d))))

(define-special (array.new form vars hint)
  (let* ([d (array-named (and (pair? (cdr form)) (cadr form)) 'array.new)]
         [type (cadr (array-elem d))])
    (make-node `(array.new ,d
                           ,@(ex-args 'array.new (cddr form) (list type 'i32)
                                      vars))
               (nonnull-of d))))

(define-special (array.new_default form vars hint)
  (let ([d (array-named (and (pair? (cdr form)) (cadr form))
                        'array.new_default)])
    (when (never-none? (cadr (array-elem d)))
      (schwa-error "array.new_default: an element of ~s can't be none, \
                    and has no value to begin as: array.new gives every \
                    element one"
                   (arraydef-name d)))
    (make-node `(array.new_default ,d
                                   ,@(ex-args 'array.new_default (cddr form)
                                              '(i32) vars))
               (nonnull-of d))))

(define-special (array.new_fixed form vars hint)
  (let* ([d (array-named (and (pair? (cdr form)) (cadr form))
                         'array.new_fixed)]
         [type (cadr (array-elem d))]
         [values (cddr form)])
    (make-node `(array.new_fixed ,d ,(length values)
                                 ,@(ex-args 'array.new_fixed values
                                            (map (lambda (v) type) values)
                                            vars))
               (nonnull-of d))))

;; Expands the array that an instruction is given first, and returns its
;; node and its type's definition: the type is known from the array, so
;; an instruction on one doesn't say it.
(define (array-operand form vars who)
  (let* ([n (ex form vars #f)]
         [d (nullable-of (node-type n))])
    (unless (arraydef? d)
      (schwa-error "~a: ~a is not an array of a type that says its \
                    elements"
                   who (type-label d)))
    (ref! d)
    (values n d)))

;; Refuses to set the elements of an array whose elements are given as
;; it is made.
(define (array-set! d who)
  (unless (cadddr (array-elem d))
    (schwa-error "~a: ~a's elements are given as it is made, and not set"
                 who (type-label d))))

;; (array.new_data type data from n) is an array of n elements whose
;; bytes are those of data that is kept aside, from its byte `from`;
;; (array.init_data array i data from n) puts n such elements in an
;; array from its place i. (array.new_elem type elements from n) and
;; (array.init_elem array i elements from n) are the same of functions
;; that are kept aside, for an array of funcref.
(define (array-of-data form vars elems?)
  (let ([who (id-name (car form))])
    (unless (= (length form) 5)
      (schwa-error "~a: it is (~a type ~a from n)" who who
                   (if elems? 'elements 'data)))
    (let ([d (array-named (cadr form) who)]
          [from (if elems?
                    (elems-named (caddr form) who)
                    (aside-named (caddr form) who))])
      (array-holds! d elems? who)
      (make-node `(,who ,d ,from
                        ,@(ex-args who (cdddr form) '(i32 i32) vars))
                 (nonnull-of d)))))

(define (array-from-data form vars elems?)
  (let ([who (id-name (car form))])
    (unless (= (length form) 6)
      (schwa-error "~a: it is (~a array i ~a from n)" who who
                   (if elems? 'elements 'data)))
    (let-values ([(a d) (array-operand (cadr form) vars who)])
      (let ([from (if elems?
                      (elems-named (cadddr form) who)
                      (aside-named (cadddr form) who))])
        (array-set! d who)
        (array-holds! d elems? who)
        (let ([i (co (ex (caddr form) vars 'i32) 'i32 who)])
          (make-node `(,who ,d ,from ,(co a d who) ,i
                            ,@(ex-args who (cddddr form) '(i32 i32) vars))
                     'void))))))

;; Checks that an array's elements can be made of data, which is bytes,
;; or of elements, which are functions.
(define (array-holds! d elems? who)
  (let ([type (cadr (array-elem d))])
    (if elems?
        (unless (type-fits? 'funcref type)
          (schwa-error "~a: the array holds ~a, and the elements are \
                        functions"
                       who (type-label type)))
        (when (or (ref-type? type) (place? type))
          (schwa-error "~a: the array holds ~a, and data is bytes~a" who
                       (if (place? type) "places" "references")
                       (if (never-none? type)
                           ""
                           ": to make them none, use array.new_default \
                            or array.fill"))))))

(define-special (array.new_data form vars hint)
  (array-of-data form vars #f))
(define-special (array.new_elem form vars hint)
  (array-of-data form vars #t))
(define-special (array.init_data form vars hint)
  (array-from-data form vars #f))
(define-special (array.init_elem form vars hint)
  (array-from-data form vars #t))

(define-special (array.get form vars hint)
  (unless (= (length form) 3)
    (schwa-error "array.get: it is (array.get array i)"))
  (let-values ([(a d) (array-operand (cadr form) vars 'array.get)])
    (let ([elem (array-elem d)])
      (make-node `(,(sym "array.get" (caddr elem)) ,d ,(co a d 'array.get)
                   ,(co (ex (caddr form) vars 'i32) 'i32 'array.get))
                 (cadr elem)))))

(define-special (array.set form vars hint)
  (unless (= (length form) 4)
    (schwa-error "array.set: it is (array.set array i value)"))
  (let-values ([(a d) (array-operand (cadr form) vars 'array.set)])
    (array-set! d 'array.set)
    (make-node `(array.set ,d ,(co a d 'array.set)
                           ,@(ex-args 'array.set (cddr form)
                                      (list 'i32 (cadr (array-elem d)))
                                      vars))
               'void)))

(define-special (array.fill form vars hint)
  (unless (= (length form) 5)
    (schwa-error "array.fill: it is (array.fill array i value n)"))
  (let-values ([(a d) (array-operand (cadr form) vars 'array.fill)])
    (array-set! d 'array.fill)
    (make-node `(array.fill ,d ,(co a d 'array.fill)
                            ,@(ex-args 'array.fill (cddr form)
                                       (list 'i32 (cadr (array-elem d)) 'i32)
                                       vars))
               'void)))

(define-special (array.copy form vars hint)
  (unless (= (length form) 6)
    (schwa-error "array.copy: it is (array.copy to i from j n)"))
  (let*-values ([(to to-d) (array-operand (cadr form) vars 'array.copy)]
                [(i) (co (ex (caddr form) vars 'i32) 'i32 'array.copy)]
                [(from from-d) (array-operand (cadddr form) vars
                                              'array.copy)])
    (array-set! to-d 'array.copy)
    (unless (type-fits? (cadr (array-elem from-d)) (cadr (array-elem to-d)))
      (schwa-error "array.copy: ~a's elements don't fit ~a's"
                   (type-label from-d) (type-label to-d)))
    (make-node `(array.copy ,to-d ,from-d ,(co to to-d 'array.copy)
                            ,i
                            ,(co from from-d 'array.copy)
                            ,@(ex-args 'array.copy (cddddr form) '(i32 i32)
                                       vars))
               'void)))

;; Returns the reference type that a form names, for a test or a cast,
;; and whether it was written with (ref ...): a struct's or an array's
;; name, a wide type's, or (ref x) or (ref null x).
(define (cast-type form who)
  (let ([t (cond
             [(pair? form) (resolve-type form)]
             [(and (id? form) (memq (id-name form) ref-types)) (id-name form)]
             [(and (id? form) (lookup form))
              => (lambda (d) (and (gc-type? d) d))]
             [else #f])])
    (unless (and t (ref-type? t))
      (schwa-error "~a: ~a is not a type that a reference is tested for"
                   who (short-form form)))
    (ref-type! t)
    (values t (pair? form))))

;; Returns the widest type of the family that a reference type is of:
;; what a test or a cast to the type is given.
(define (family-top t)
  (let ([t (nullable-of t)])
    (cond
      [(or (sigref? t) (memq t '(funcref nullfuncref))) 'funcref]
      [(memq t '(externref nullexternref)) 'externref]
      [(eq? t 'exnref) 'exnref]
      [else 'anyref])))

;; Returns a reference type as WAT writes it in a test or a cast.
(define (wat-ref t)
  (if (nonnull? t)
      `(ref ,(ref-kind t))
      `(ref null ,(ref-kind t))))

;; (br_on_cast label type r) leaves the block if r is of the type,
;; carrying it there as the type; if it isn't, r is left here. Of a
;; type's name alone, r is of the type if it is one, and not none.
;; (br_on_cast_fail label type r) leaves if r is not of the type,
;; carrying r as it was, and leaves r here as the type if it is.
(define (ex-br-on-cast form vars fail?)
  (let ([who (id-name (car form))])
    (unless (= (length form) 4)
      (schwa-error "~a: it is (~a label type reference)" who who))
    (let-values ([(t written?) (cast-type (caddr form) who)])
      (let* ([l (find-label (cadr form) who)]
             [t (if written? t (nonnull-of t))]
             [n (ref-operand (cadddr form) vars who)]
             [from (node-type n)]
             ;; what r is if it is not of the type: itself, and not
             ;; none if none is of the type
             [rest (if (nonnull? t) from (nonnull-of from))])
        (unless (type-fits? t from)
          (schwa-error "~a: ~a is no kind of ~a" who (type-label t)
                       (type-label from)))
        (label-carry! l (if fail? rest t) who)
        (jump-facts! l *facts*)
        (make-node `(,who ,(label-wat l) ,(wat-ref from) ,(wat-ref t)
                          ,@(seq-forms n))
                   (if fail? t rest))))))

(define-special (br_on_cast form vars hint)
  (ex-br-on-cast form vars #f))
(define-special (br_on_cast_fail form vars hint)
  (ex-br-on-cast form vars #t))

;; (ref.test type r) is whether r is of the type. Of a type's name alone
;; that is whether r is one, and not none; (ref null x) is none too.
(define-special (ref.test form vars hint)
  (unless (= (length form) 3)
    (schwa-error "ref.test: it is (ref.test type reference)"))
  (let-values ([(t written?) (cast-type (cadr form) 'ref.test)])
    (let ([t (if written? t (nonnull-of t))])
      (make-node `(ref.test ,(wat-ref t)
                            ,(co (ex (caddr form) vars #f) (family-top t)
                                 'ref.test))
                 'i32))))

;; (ref.cast type r) is r as the type, and traps if r is something else.
;; To a type's name alone, none stays none; to (ref x), none traps too.
(define-special (ref.cast form vars hint)
  (unless (= (length form) 3)
    (schwa-error "ref.cast: it is (ref.cast type reference)"))
  (let-values ([(t written?) (cast-type (cadr form) 'ref.cast)])
    (make-node `(ref.cast ,(wat-ref t)
                          ,(co (ex (caddr form) vars #f) (family-top t)
                               'ref.cast))
               t)))

;;; -- memories
;;; The module has a memory of its own, which is what an address means
;;; where nothing else is said. A library may define others (memory,
;;; below): each is its own run of bytes from 0, which no address of
;;; another reaches. A place says which memory it is in, (@ u8
;;; scratch), and what goes to a place goes there: a load, a store,
;;; memory.fill, and memory.copy, whose two places may be in two
;;; memories. What is of a memory whole names it:
;;;
;;;   (memory.size scratch)           (memory.grow scratch pages)
;;;
;;; An address of a memory whose addresses are i64 is an i64, and so
;;; are its sizes. A memory named first in a load or a store, as code
;;; was written before a place said its memory, (i32.load scratch p),
;;; is refused.

;; An instruction of the module's own memory, as the table has it.
(define (plain-instr form vars)
  (let ([name (id-name (car form))])
    (ex-instr name (hashtable-ref *instrs* name #f) (cdr form) vars)))

;; An instruction that names a memory first, and takes operands of the
;; types that (types address-type) gives; of the module's own memory it
;; is as the table has it.
(define (memory-instr form vars types result)
  (let ([name (id-name (car form))]
        [m (and (pair? (cdr form)) (memory-named (cadr form) vars))])
    (if m
        (let ([at (address-type m)])
          (make-node `(,name ,m ,@(ex-args name (cddr form) (types at) vars))
                     (result at)))
        (plain-instr form vars))))

(define-special (memory.size form vars hint)
  (memory-instr form vars (lambda (at) '()) (lambda (at) at)))
(define-special (memory.grow form vars hint)
  (memory-instr form vars (lambda (at) (list at)) (lambda (at) at)))
(define-special (memory.fill form vars hint)
  (run-instr form vars #f))

;; Where a run of bytes is, for the instructions that fill and copy
;; them: a place of anything, which is taken as its address in the
;; memory that it is in. Returns the address as WAT, and the memory,
;; #f of the module's own. A number is no place here, nor is a place
;; that may be none.
(define (run-at form vars who)
  (let* ([n (proved (ex form vars 'i32) who)]
         [t (node-type n)])
    (cond
      [(and (place? t) (not (place-maybe? t)))
       (let ([m (memory-of n who)])
         (values (co (as-address n) (address-type m) who) m))]
      [else
       (schwa-error "~a takes a place, and is given ~a"
                    who
                    (if (values-type? t)
                        "several values"
                        (type-label (node-type (materialize n 'i32)))))])))

;; memory.fill and memory.copy: the bytes are where a place is, of
;; anything, in the memory that the place is in, and what is counted
;; is bytes: as many as the narrower of two memories can say.
(define (run-instr form vars copies?)
  (let ([name (id-name (car form))]
        [args (cdr form)])
    (unless (= (length args) 3)
      (schwa-error "~a takes 3, and is given ~a" name
                   (if (> (length args) 3) "more" "fewer")))
    (let*-values ([(to m) (run-at (car args) vars name)]
                  [(from m2) (if copies?
                                 (run-at (cadr args) vars name)
                                 (values #f m))])
      (let ([n (if (and (eq? (address-type m) 'i64)
                        (eq? (address-type m2) 'i64))
                   'i64
                   'i32)])
        (make-node
         (if copies?
             `(memory.copy ,@(if (or m m2) (list (or m 0) (or m2 0)) '())
                           ,to ,from
                           ,@(ex-args name (cddr args) (list n) vars))
             `(memory.fill ,@(if m (list m) '())
                           ,to
                           ,@(ex-args name (cdr args) (list 'i32 n) vars)))
         'void)))))

(define-special (memory.copy form vars hint)
  (run-instr form vars #t))

;;; -- data kept aside

(define (aside-named id who)
  (let ([d (and (id? id) (lookup id))])
    (unless (and d (aside? d))
      (schwa-error "~a: ~a is not data kept aside" who (short-form id)))
    (ref! d)
    d))

;; (memory.init data to from n) puts n bytes of data that is kept aside,
;; from its byte `from` on, in memory at `to`, a place of anything,
;; in the memory that the place is in; (data.drop data) lets the data
;; go, after which there is none of it to put anywhere.
(define-special (memory.init form vars hint)
  (let ([rest (cdr form)])
    (unless (= (length rest) 4)
      (schwa-error "memory.init: it is (memory.init data to from n)"))
    (let*-values ([(d) (aside-named (car rest) 'memory.init)]
                  [(to m) (run-at (cadr rest) vars 'memory.init)])
      (make-node `(memory.init ,@(if m (list m) '()) ,d ,to
                               ,@(ex-args 'memory.init (cddr rest)
                                          '(i32 i32) vars))
                 'void))))

(define-special (data.drop form vars hint)
  (unless (= (length form) 2)
    (schwa-error "data.drop: it is (data.drop data)"))
  (make-node `(data.drop ,(aside-named (cadr form) 'data.drop)) 'void))

;;; -- exceptions
;;; A throw stops what is being done and goes to the nearest try around
;;; it that catches its tag: in the same function, or in the one that
;;; called it, or in that one's caller, and so on out. The values that
;;; the tag carries go with it. Nothing is undone on the way, so what
;;; was taken from the heap below a try is still taken: what may be
;;; thrown past is best kept in an arena that the catcher frees.
;;;
;;; A trap is not an exception, and nothing catches one: dividing by
;;; zero, reading past memory or (unreachable) stops the module.

(define (tag-named id who)
  (let ([d (and (id? id) (lookup id))])
    (unless (and d (tagdef? d))
      (not-a (format "~a: " who) id " is not a tag" '(tag) '()))
    d))

;; (throw tag value ...)
(define-special (throw form vars hint)
  (unless (pair? (cdr form))
    (schwa-error "throw: it is (throw tag value ...)"))
  (let ([t (tag-named (cadr form) 'throw)])
    (ref! t)
    (make-node `(throw ,t
                       ,@(ex-args (tagdef-name t) (cddr form)
                                  (map cdr (tagdef-params t)) vars))
               'never)))

(define (catch-clause? x)
  (and (pair? x) (id? (car x))
       (memq (id-name (car x)) '(catch catch_all))
       #t))

;; A try_table's catches, which may also carry the exception itself.
(define (table-catch? x)
  (and (pair? x) (id? (car x))
       (memq (id-name (car x)) '(catch catch_all catch_ref catch_all_ref))
       #t))

;; Returns the type that is a tag's values together.
(define (tag-carries t)
  (let ([types (map cdr (tagdef-params t))])
    (cond [(null? types) 'void]
          [(null? (cdr types)) (car types)]
          [else types])))

;; (try_table (catch tag label) ... (catch_all label) form ...), as WAT
;; has it: a block whose forms are tried. An exception of the tag that
;; they throw jumps to the label, carrying the tag's values there as a
;; br would; catch_all takes any other, and carries nothing. The labels
;; are of blocks around the try_table.
(define-special (try_table form vars hint) (ex-block form vars hint))

;; Returns a try_table's clause as WAT. catch_ref and catch_all_ref carry
;; the exception itself as well, an exnref, last: for (throw_ref e) to
;; throw on.
(define (ex-catch clause)
  (define (bad)
    (schwa-error "try_table: it is (catch tag label) or (catch_all label), \
                  not ~a"
                 (short-form clause)))
  (let* ([kind (id-name (car clause))]
         [ref? (memq kind '(catch_ref catch_all_ref))])
    (cond
      [(memq kind '(catch_all catch_all_ref))
       (unless (= (length clause) 2) (bad))
       (let ([l (find-label (cadr clause) kind)])
         (jump-facts! l '())
         (label-carry! l (if ref? 'exnref 'void) kind)
         `(,kind ,(label-wat l)))]
      [else
       (unless (= (length clause) 3) (bad))
       (let* ([t (tag-named (cadr clause) kind)]
              [l (find-label (caddr clause) kind)]
              [types (map cdr (tagdef-params t))])
         (ref! t)
         (jump-facts! l '())
         (label-carry! l
                       (cond
                         [(not ref?) (tag-carries t)]
                         [(null? types) 'exnref]
                         [else (append types '(exnref))])
                       kind)
         `(,kind ,t ,(label-wat l)))])))

;; (throw_ref e) throws on an exception that was caught, which e is.
(define-special (throw_ref form vars hint)
  (unless (= (length form) 2)
    (schwa-error "throw_ref: it is (throw_ref exception)"))
  (make-node `(throw_ref ,(co (ex (cadr form) vars 'exnref) 'exnref
                              'throw_ref))
             'never))

;; In a try's handler: a box of the local that keeps the exception it
;; caught, which is made if a (rethrow) wants it.
(define *rethrow* #f)

;; (try form ...
;;   (catch (tag name ...) form ...)
;;   ...
;;   (catch_all form ...))
;;
;; runs the forms. If they throw an exception of a tag that it catches,
;; that clause's forms are run instead, with the tag's values as the
;; variables named, _ for one that isn't wanted; catch_all, which comes
;; last, catches any other. The try has its forms' value, which every
;; clause leaves too, unless it jumps away. In a clause, (rethrow) throws
;; on the exception that it caught.
(define-special (try form vars hint)
  (let split ([body '()] [rest (cdr form)])
    (if (and (pair? rest) (not (catch-clause? (car rest))))
        (split (cons (car rest) body) (cdr rest))
        (ex-try (reverse body) rest vars hint #f))))

(define-special (rethrow form vars hint)
  (unless *rethrow*
    (schwa-error "rethrow: there is no clause of a try around this"))
  (unless (car *rethrow*)
    (set-car! *rethrow* (new-local! 'caught 'exnref)))
  (make-node `(throw_ref (local.get ,(car *rethrow*))) 'never))

;; Expands a try's clause, and returns #(tag sets node caught): its tag,
;; or #f for catch_all; the WAT that puts the values that came with the
;; exception into its variables, the last value first, as they come off;
;; its forms' node; and the local that keeps the exception for a
;; rethrow, 'stack for a frame cleanup, or #f.
(define (ex-handler clause vars hint frame?)
  (let ([keep (list #f)])
    (define (forms-node forms vars)
      (fluid-let ([*rethrow* keep])
        (ex-body forms vars hint)))
    (cond
      [(named? (car clause) 'catch_all)
       (let ([node (forms-node (cdr clause) vars)])
         (if frame?
             ;; The restore consumes no part of the exception below it.
             (let ([after (stmt-forms node 'frame-scope)])
               (vector #f '() (make-node `(%seq ,@after (throw_ref)) 'never)
                       'stack))
             (vector #f '() node (car keep))))]
      [else
       (unless (and (pair? (cdr clause)) (pair? (cadr clause))
                    (list? (cadr clause)) (for-all id? (cadr clause)))
         (schwa-error "try: it is (catch (tag name ...) form ...), not ~a"
                      (short-form clause)))
       (let* ([t (tag-named (caadr clause) 'catch)]
              [names (cdadr clause)]
              [types (map cdr (tagdef-params t))])
         (unless (= (length names) (length types))
           (schwa-error "catch: ~s carries ~a, and ~a are named"
                        (tagdef-name t) (length types) (length names)))
         (twice-named! names "catch: " " names two of the values")
         (ref! t)
         (let loop ([names names] [types types] [vars vars] [sets '()])
           (cond
             [(null? names)
              (let ([node (forms-node (cddr clause) vars)])
                (vector t sets node (car keep)))]
             [(named? (car names) '_)
              (loop (cdr names) (cdr types) vars (cons '(drop) sets))]
             [else
              (let ([w (new-local! (car names) (car types))])
                (loop (cdr names) (cdr types)
                      (cons (cons* (car names) w (car types)) vars)
                      (cons `(local.set ,(set-of! w)) sets)))])))])))

;; A try as WAT: a block for each clause, one inside the other, and
;; innermost a try_table whose catches jump out of them; each clause's
;; forms come after the end of its block.
;;
;;   (block done
;;     (block clause-1
;;       (block clause-0
;;         (br done
;;           (try_table (catch tag-0 clause-0) (catch_all clause-1)
;;             the forms tried)))
;;       the first clause's variables are set, and its forms run
;;       (br done))
;;     the second clause's forms)
(define (ex-try body clauses vars hint frame?)
  (when (null? clauses) (schwa-error "try: it catches nothing"))
  (let loop ([cs clauses] [tags '()])
    (unless (null? cs)
      (let ([c (car cs)])
        (unless (catch-clause? c)
          (schwa-error "try: ~a comes after a catch, and is not one"
                       (short-form c)))
        (cond
          [(named? (car c) 'catch_all)
           (unless (null? (cdr cs))
             (schwa-error "try: catch_all comes last"))]
          [(and (pair? (cdr c)) (pair? (cadr c)) (id? (caadr c)))
           (let ([t (tag-named (caadr c) 'catch)])
             (when (memq t tags)
               (schwa-error "try: ~s is caught twice" (tagdef-name t)))
             (loop (cdr cs) (cons t tags)))]
          [else (loop (cdr cs) tags)]))))
  (let* ([body (ex-body body vars hint)]
         [out (normal-facts body)]
         [handlers
          (map-in-order
           (lambda (c)
             ;; An exception may have been raised after any write.
             (set! *facts* '())
             (let ([h (ex-handler c vars hint frame?)])
               (set! out (join-facts out (normal-facts (vector-ref h 2))))
               h))
           clauses)]
         [t (nodes-type (cons body
                              (map (lambda (h) (vector-ref h 2)) handlers))
                        hint 'try "forms and clauses")])
    (set! *facts* (or out '()))
    (set! *serial* (+ *serial* 1))
    (let* ([done (sym "$try~" *serial*)]
           [names (map (lambda (i) (sym done "." i))
                       (iota (length handlers)))]
           [catches (map (lambda (h name)
                           (let ([tag (vector-ref h 0)]
                                 [caught (vector-ref h 3)])
                             (cond
                               [(and tag caught) `(catch_ref ,tag ,name)]
                               [tag `(catch ,tag ,name)]
                               [caught `(catch_all_ref ,name)]
                               [else `(catch_all ,name)])))
                         handlers names)])
      (let wrap ([inner (if (valued? t)
                            `((br ,done
                                  (try_table (result ,@(result-types t))
                                             ,@catches
                                             ,@(tail-forms body t 'try))))
                            `((try_table ,@catches ,@(stmt-forms body 'try))
                              (br ,done)))]
                 [handlers handlers]
                 [names names])
        (if (null? handlers)
            (make-node `(block ,done ,@(block-result t) ,@inner) t)
            (let* ([h (car handlers)]
                   [tag (vector-ref h 0)]
                   [node (vector-ref h 2)]
                   [caught (vector-ref h 3)]
                   ;; what comes to the clause: the tag's values, and
                   ;; the exception itself if it may be thrown on
                   [carried `(,@(if tag (map cdr (tagdef-params tag)) '())
                              ,@(if caught '(exnref) '()))])
              (wrap `((block ,(car names)
                             ,@(if (null? carried)
                                   '()
                                   `((result ,@carried)))
                             ,@inner)
                      ,@(if (and caught (not (eq? caught 'stack)))
                            `((local.set ,(set-of! caught)))
                            '())
                      ,@(vector-ref h 1)
                      ,@(part-forms node t 'try)
                      ;; the last clause is at the try's end
                      ,@(if (or (eq? (node-type node) 'never)
                                (null? (cdr handlers)))
                            '()
                            `((br ,done))))
                    (cdr handlers) (cdr names))))))))

(define-special (return form vars hint)
  (unless *cur-fn* (schwa-error "return: there is no function to leave"))
  (let ([r (fn-result *cur-fn*)])
    (when (and (eq? r 'never) (not *inline-exit*))
      (schwa-error "return: the function is said never to return"))
    (cond
      [*inline-exit* (inline-return form vars)]
      [(not r)
       (unless (null? (cdr form))
         (schwa-error "return: the function returns nothing"))
       (make-node `(return ,@(unwind #f #t)) 'never)]
      [else
       ;; (return a b) and (return (values a b)) are the same
       (let ([args (ex-args 'return (cdr form) (result-types r) vars)])
         (make-node `(return ,@args ,@(unwind #f #t)) 'never))])))

;; (values form ...) is all the forms' values, in a row: what a function
;; that returns several ends with. A form that has several itself gives
;; them all.
(define-special (values form vars hint)
  (let* ([forms (cdr form)]
         [hints (if (and (values-type? hint) (= (length hint) (length forms)))
                    hint
                    (map (lambda (f) #f) forms))]
         [nodes (map (lambda (f h) (materialize (ex f vars h) h))
                     forms hints)]
         [types (apply append
                       (map (lambda (n)
                              (unless (valued? (node-type n))
                                (schwa-error "values: a form has no value"))
                              (result-types (node-type n)))
                            nodes))])
    (cond
      [(null? types) (make-node '(%seq) 'void)]
      [(null? (cdr types)) (car nodes)]
      [else (make-node `(%seq ,@(apply append (map seq-forms nodes)))
                       types)])))

;; (drop form) works a form out and lets its value go, or its values.
(define-special (drop form vars hint)
  (let* ([n (materialize (ex (cadr form) vars #f) #f)]
         [t (node-type n)])
    (unless (valued? t) (schwa-error "drop: the form has no value"))
    (make-node `(%seq ,@(seq-forms n)
                      ,@(map (lambda (t) '(drop)) (result-types t)))
               'void)))

(define-special (select form vars hint)
  (let* ([a (ex (cadr form) vars hint)]
         [b (ex (caddr form) vars hint)]
         [t (branch-type a b hint)])
    (unless (value-type? t)
      (schwa-error "select: its operands have no value"))
    ;; a select of references says their type, as WebAssembly asks
    (make-node `(select ,@(if (ref-type? t) `((result ,t)) '())
                        ,(co a t 'select) ,(co b t 'select)
                        ,(co (as-truth (ex (cadddr form) vars 'i32)
                                       'select)
                             'i32 'select))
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
    (i64.load32_s . i64.store32) (i64.load32_u . i64.store32)
    (v128.load . v128.store)
    (i32.atomic.load . i32.atomic.store)
    (i64.atomic.load . i64.atomic.store)
    (i32.atomic.load8_u . i32.atomic.store8)
    (i32.atomic.load16_u . i32.atomic.store16)
    (i64.atomic.load8_u . i64.atomic.store8)
    (i64.atomic.load16_u . i64.atomic.store16)
    (i64.atomic.load32_u . i64.atomic.store32)))

;; Stores value through a place, (operator arg ...): an operator with a
;; setter, such as a layout's field; a load, whose place is the memory
;; it reads; or a macro that stands for either.
;; (f32x4.load p), and so for the other lanes, is a v128.load whose
;; lanes are said, as memory doesn't say them: four floats read at once
;; are four floats. It is a place, as any load is.
(for-each
 (lambda (t)
   (hashtable-set! *special* (sym t ".load")
                   (lambda (form vars hint)
                     (make-node (node-wat (ex-pair (cons 'v128.load
                                                         (cdr form))
                                                   vars hint))
                                t))))
 lanes-types)

(define (ex-set-place place value vars hint)
  (let-values ([(what lib) (if (id? (car place))
                               (resolve (car place) '())
                               (values #f #f))])
    (cond
      [(and what (macro? what))
       (in-macro what
         (ex-pair `(set! ,(macro-expand what place) ,value) vars hint))]
      [(and what (op? what) (op-setter what))
       (field-of-one what (cdr place))
       (let* ([operands (map (lambda (f) (ex f vars #f)) (cdr place))]
              [v (ex value vars #f)])
         (apply-meta (op-setter what) (append operands (list v))))]
      [(and (not what) (named? (car place) '^))
       (ex-held (cdr place) value vars)]
      ;; so does an array's element
      [(and (not what) (named? (car place) 'array.get))
       (ex-pair `(array.set ,@(cdr place) ,value) vars hint)]
      ;; a load names the place it reads, which its store writes
      [(and (not what) (id? (car place))
            (assq (id-name (car place)) load-stores))
       => (lambda (pair)
            (ex-pair `(,(cdr pair) ,@(cdr place) ,value) vars hint))]
      [(and (not what) (id? (car place))
            (memq (id-name (car place))
                  (map (lambda (t) (sym t ".load")) lanes-types)))
       (ex-pair `(v128.store ,@(cdr place) ,value) vars hint)]
      [else (not-a "" (car place) " is not a place" wants-place '())])))

;; Save only the dynamic base when the memory instruction has the
;; distance in its offset. Adding it first could wrap at 32 bits.
(define (keep-operand v t)
  (let ([local (new-local! 'at t)]
        [part (and (place? t) (offset-base v (place-memory t) 0))])
    (if part
        (let ([name (gensym "part")])
          (hashtable-set! *numbers* name
                          (vector `(local.get ,local) #f (cdr part)))
          (values name `(local.set ,(set-of! local) ,(car part))))
        (values local `(local.set ,(set-of! local) ,(co v t 'at))))))

;; Keep what locates a place before reading it. A load may have an
;; offset or alignment before its address. For an array, the index
;; may change the variable that names the array.
(define (ex-update form vars hint)
  (unless (memv (length form) '(2 3))
    (schwa-error "it is (inc! place) or (inc! place by), and so for dec!"))
  (let* ([op (if (named? (car form) 'inc!) '+ '-)]
         [by (if (null? (cddr form)) 1 (caddr form))]
         [place (cadr form)]
         [m (and (pair? place) (id? (car place)) (lookup (car place)))]
         [before '()])
    (cond
      [(macro? m)
       (in-macro m
         (ex-update (list (car form) (macro-expand m place) by) vars hint))]
      [else
       (when (and (pair? place) (pair? (cdr place)))
         (let ([array? (and (named? (car place) 'array.get)
                            (= (length place) 3))]
               [end (car (last-pair place))])
           (when (or (pair? end) (and array? (pair? (cadr place))))
             (let ([args (if array? (cdr place) (list end))])
               (set! place (list-head place (- (length place) (length args))))
               (for-each
                (lambda (arg)
                  (let* ([v (materialize (ex arg vars #f) #f)]
                         [t (node-type v)])
                    (unless (value-type? t)
                      (schwa-error "a place takes a value"))
                    (unless (and (not array?) (simple? (node-wat v)))
                      (let-values ([(name save) (keep-operand v t)])
                        (let ([key (make-ident 'at #f)])
                          (set! before (cons save before))
                          (set! vars (cons (cons* key name t) vars))
                          (set! arg key))))
                    (set! place (append place (list arg)))))
                args)))))
       (make-seq (reverse before)
                 (if (pair? place)
                     (ex-set-place place `(,op ,place ,by) vars hint)
                     (ex-set-name place `(,op ,place ,by) vars))
                 hint)])))

(define-special (inc! form vars hint) (ex-update form vars hint))
(define-special (dec! form vars hint) (ex-update form vars hint))

;; (set! name value) sets a local or a global; (set! (place arg ...)
;; value) stores through what names a place in memory: a layout's field,
;; or a load, as in (set! (i32.load p) 1); and (set! (values place ...)
;; form) sets several places from a form that has several values. A
;; global is set only by its own library's code: to the libraries that
;; import it, it is read-only. Whose code a set! is goes by who wrote
;; the global's name.
(define-special (set! form vars hint)
  (unless (= (length form) 3)
    (schwa-error "~a is not (set! place value)" (short-form form)))
  (let ([place (cadr form)] [value (caddr form)])
    (cond
      [(and (pair? place) (named? (car place) 'values))
       (ex-set-values (cdr place) value vars)]
      [(pair? place) (ex-set-place place value vars hint)]
      [else (ex-set-name place value vars)])))

;; Sets several places from a form that has a value for each:
;; (set! (values a b) form). The values come off last first, into the
;; variables themselves where every place is one, or else into variables
;; of the function's from which each place is then set.
(define (ex-set-values places value vars)
  (let* ([init (ex value vars #f)]
         [types (node-type init)])
    (unless (and (values-type? types) (= (length types) (length places)))
      (schwa-error "~a places are given ~a" (length places)
                   (type-label types)))
    (let ([locals (map (lambda (p) (and (id? p) (assq p vars))) places)])
      (if (for-all values locals)
          (begin
            (for-each
             (lambda (l t p)
               (check-write! l vars)
               (wrote! l)
               (unless (type-fits? t (cddr l))
                 (schwa-error "~s is ~a, and is given ~a" (id-name p)
                              (type-label (cddr l)) (type-label t))))
             locals types places)
            (make-node `(%seq ,@(seq-forms init)
                              ,@(map (lambda (l)
                                       `(local.set ,(set-of! (cadr l))))
                                     (reverse locals)))
                       'void))
          (let* ([keys (map (lambda (t) (gensym "value")) types)]
                 [temps (map (lambda (t) (new-local! 'value t)) types)]
                 [vars (append (map (lambda (k w t) (cons* k w t))
                                    keys temps types)
                               vars)])
            (make-node
             `(%seq ,@(seq-forms init)
                    ,@(map (lambda (w) `(local.set ,(set-of! w)))
                           (reverse temps))
                    ,@(apply append
                             (map (lambda (p k)
                                    (stmt-forms (ex `(set! ,p ,k) vars #f)
                                                'set!))
                                  places keys)))
             'void))))))

;; The destination scope of a jump is the loop head. A match it leaves
;; cannot read the new value. A match enclosing that loop still can.
(define (check-write! b scope)
  (let ([entry (assq b *read-only*)])
    (when entry
      (if (cdr entry)
          (schwa-error "~a is a read-only match. Bind a mutable copy with let"
                       (id-name (car b)))
          (schwa-error "~a is a for counter: (break) ends the loop, and a \
                        while sets its own" (id-name (car b))))))
  (when (place? (cddr b))
    (for-each
     (lambda (entry)
       (let ([s (cdr entry)])
         (when (and s (eq? b (snapshot-source s)) (memq (car entry) scope))
           (snapshot-copy-set! s #t))))
     *read-only*)))

(define (ex-given b value vars scope who)
  (check-write! b scope)
  (let ([n (ex value vars (cddr b))])
    (unsaid-given! who (cddr b) (node-type n) value vars)
    (when (and (narrower? (cddr b) (node-type n)) (unsaid? b))
      (schwa-error "~a wants ~a, has ~a~a" who (cddr b) (node-type n)
                   (unsaid-text b (cddr b) (node-type n))))
    (let ([v (co n (cddr b) who)])
      (wrote! b)
      v)))

;; Sets a variable or a global by its name.
(define (ex-set-name place value vars)
  (unless (id? place)
    (schwa-error "~a is not a variable, and can't be set"
                 (short-form place)))
  (let-values ([(what lib) (resolve place vars)])
    (cond
      [(pair? what)
       (let ([v (ex-given what value vars vars (id-name place))])
         (make-node `(local.set ,(set-of! (cadr what)) ,v) 'void))]
      [(not what) (not-a "" place " is not defined" wants-variable vars)]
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
                  'void)])))

;; (call name arg ...), as WAT has it.
;; (call name operand ...) is a call, of an inline function too.
(define-special (call form vars hint)
  (let ([d (and (pair? (cdr form)) (id? (cadr form)) (lookup (cadr form)))])
    (cond
      [(fn? d) (ex-call-of d (cddr form) vars)]
      [(and d (compiler-private? (cadr form)) (slot-of d))
       => (lambda (sig) (ex-call-through sig (cddr form) vars #f))]
      [else (schwa-error "call: it is (call function operand ...)")])))

;; (inline name operand ...) is a call written out where it is, of any
;; function that has a body. Inside what is written out of the function
;; itself it is a call, as it is where there is nowhere to write one
;; out.
(define-special (inline form vars hint)
  (when (and (pair? (cdr form)) (pair? (cadr form)))
    (schwa-error "inline: a function is defined inline with (func inline \
                  (name ...) ...)"))
  (unless (and (pair? (cdr form)) (id? (cadr form)))
    (schwa-error "inline: it is (inline function operand ...)"))
  (let ([d (lookup (cadr form))])
    (unless (and d (fn? d))
      (not-a "inline: " (cadr form) " is not a function" '(function) '()))
    (cond
      [(fn-import d)
       (schwa-error "inline: ~s is the host's, and has no body to write out"
                    (fn-name d))]
      [(not (fn-body d))
       (schwa-error "inline: the hook ~s has no body to write out"
                    (fn-name d))]
      [(and *local-names* (not (memq d *inlining*)))
       (ex-inline d (cddr form) vars)]
      [else (ex-call-of d (cddr form) vars)])))

;; (return_call name arg ...) calls a function as the last thing that
;; this one does, and returns what it returns. The call takes this
;; function's place instead of standing on it, so that functions that
;; end by calling one another can go on for as long as they like. To a
;; function's value it is (return_call kind f arg ...), with the
;; signature that the value is called through.
(define-special (return_call form vars hint)
  (define (says r)
    (cond [(not r) "returns nothing"]
          [(eq? r 'never) "never returns"]
          [else (format "returns ~a" (type-label r))]))
  (unless *cur-fn*
    (schwa-error "return_call: there is no function to leave"))
  (unless (and (pair? (cdr form)) (id? (cadr form)))
    (schwa-error "return_call: it is (return_call name arg ...)"))
  (let* ([name (id-name (cadr form))]
         [d (lookup (cadr form))]
         [mine (fn-result *cur-fn*)])
    ;; the function called returns in this one's place
    (define (check-result r)
      (unless (or (equal? r mine) (and (eq? r 'never) (not mine)))
        (schwa-error "return_call: ~s ~a, and this function ~a" name
                     (says r) (says mine))))
    (when (or *inline-exit* (not (fn? d))
              (and (not (eq? d *cur-fn*)) (inline? d)))
      (unwind #f #f))
    ;; an inline function's own code goes round too
    (when (and (eq? d *cur-fn*) (not *inline-exit*)) (loops-here!))
    (cond
      ;; written out, a function that calls itself last goes round
      [(and *inline-exit* d (eq? d (cdr *inline-exit*)))
       (ex-again d (cddr form) vars)]
      ;; an inline function's own code calls it as any function's does
      [(or *inline-exit* (and d (fn? d) (inline? d) (not (eq? d *cur-fn*))))
       (untail form vars hint)]
      ;; what one for any type returns is known by its call
      [(and d (fn? d))
       (let* ([call (ex-call-of d (cddr form) vars)]
              [r (node-type call)])
         (check-result (if (eq? r 'void) #f r))
         (make-node `(return_call ,@(cdr (node-wat call)) ,@(unwind #f #t))
                    'never))]
      [(and d (sigdef? d))
       (check-result (sigdef-result d))
       (ex-call-through d (cddr form) vars #t)]
      [else (not-a "return_call: " (cadr form) " is not a function"
                   '(function signature) '())])))

(for-each
 (lambda (t)
   (hashtable-set! *special* (sym t ".const")
                   (lambda (form vars hint)
                     (make-node (lit->wat (cadr form) t) t))))
 number-types)

;; (v128.const shape number ...) is a vector written out, as WAT has it:
;; the shape says what its lanes are, and there is a number for each,
;; known as the module is built. (v128.const f32x4 1.0 2.0 3.0 4.0)
(define-special (v128.const form vars hint)
  (let ([shape (and (pair? (cdr form)) (id? (cadr form))
                    (assq (id-name (cadr form)) simd-shapes))])
    (unless shape
      (schwa-error "v128.const: it is (v128.const shape number ...), and \
                    a shape is one of ~s"
                   (map car simd-shapes)))
    (make-node
     (lanes-const (car shape)
                  (map-in-order
                   (lambda (f)
                     (const-number f "a lane of v128.const" vars))
                   (cddr form)))
     (car shape))))

;; (i8x16.shuffle lane ... a b) is sixteen bytes chosen from two
;; vectors: each of the sixteen lanes written is 0 to 15 for a byte of a,
;; or 16 to 31 for one of b.
(define-special (i8x16.shuffle form vars hint)
  (let ([args (cdr form)])
    (unless (= (length args) 18)
      (schwa-error "i8x16.shuffle takes sixteen lanes and two vectors"))
    (let ([lanes (map-in-order
                  (lambda (f)
                    (let ([v (const-number f "a lane of i8x16.shuffle"
                                           vars)])
                      (unless (and (exact? v) (integer? v) (>= v 0) (< v 32))
                        (schwa-error "i8x16.shuffle: ~s is not one of \
                                      the 32 lanes of two vectors"
                                     v))
                      v))
                  (list-head args 16))])
      (make-node `(i8x16.shuffle
                   ,@lanes
                   ,@(ex-args 'i8x16.shuffle (list-tail args 16)
                              '(v128 v128) vars))
                 'i8x16))))

;; (lanes v k k k k) is a vector of four lanes of v, in that order, of
;; a vector of floats or of i32s, or (lanes v k k) of both of an f64x2
;; or an i64x2: an i8x16.shuffle of v and itself, as
;; the compiler in schwa writes it, v kept in a variable where it is no
;; name or number. Two or three lanes are a vector that only the
;; compiler in schwa has.
(define-special (lanes form vars hint)
  (let ([n (- (length form) 2)])
    (unless (<= 2 n 4)
      (schwa-error "lanes: it is (lanes vector number number ...), two \
                    to four"))
    (let* ([v (materialize (ex (cadr form) vars #f) #f)]
           [t (node-type v)])
      (unless (memq t '(f32x4 i32x4 f64x2 i64x2))
        (schwa-error "lanes: ~a is no vector of lanes of 32 or 64 bits: \
                      i8x16.shuffle takes any" t))
      (let ([wide (memq t '(f64x2 i64x2))])
        (when (and wide (not (= n 2)))
          (schwa-error "lanes: ~a is two lanes, and takes both: \
                        (lanes v 1 0)" t))
        (unless (or wide (= n 4))
          (schwa-error "lanes: ~a of them are a vector that only the \
                        compiler in schwa builds" n)))
      (let* ([size (if (memq t '(f64x2 i64x2)) 8 4)]
             [ks (map-in-order
                  (lambda (f)
                    (let ([k (const-number f "the number of a lane" vars)])
                      (unless (and (exact? k) (integer? k)
                                   (<= 0 k (- (quotient 16 size) 1)))
                        (schwa-error "lanes: ~a has ~a lanes" t
                                     (quotient 16 size)))
                      k))
                  (cddr form))]
             [bytes (apply append
                           (map (lambda (k)
                                  (map (lambda (b) (+ (* size k) b))
                                       (iota size)))
                                ks))]
             [w (co v t "lanes")])
        (make-node
         (if (simple? w)
             `(i8x16.shuffle ,@bytes ,w ,w)
             (let ([keep (new-local! 'lanes t)])
               `(i8x16.shuffle ,@bytes (local.tee ,(set-of! keep) ,w)
                               (local.get ,keep))))
         t)))))

;; Returns what a form is, as the module is built: a number, or a
;; string. The form is a definition's own, or one among a function's
;; variables.
(define const-value
  (case-lambda
    [(form who) (const-value form who '())]
    [(form who vars)
     (let* ([made (fluid-let ([*facts* *facts*] [*exits* '()]
                              [*loop-entries* '()])
                    (ex form vars #f))]
            [t (node-type made)]
            [n (untyped (if (nominal? t) (retyped made 'i32) made) #f)])
       ;; Keep the identity with the bits. Only a consumer that checks
       ;; the declared type may use the bits of a nominal constant.
       (set! *const-type* (cond
                            [(or (place? t) (nominal? t)) t]
                            [(none? n) 'none]
                            [else #f]))
       (set! *const-held* (held-origin made))
       (cond
         [(lit? n) (lit-value n)]
         [(str? n) (node-wat n)]
         [(and (equal? who "a constant") (pair? (node-wat n))
               (memq (car (node-wat n)) '(f32.const f64.const)))
          (schwa-error "~a has a type, and a constant's number has none: it \
                        is of the type that it is used as"
                       (short-form form))]
         [(equal? who "a constant")
          (schwa-error "~a must be known as the module is built"
                       (short-form form))]
         [else
          (schwa-error
           "~a must be known as the module is built, and ~a isn't"
           who (short-form form))]))]))

;; Returns the number that a form is, as the module is built.
(define const-number
  (case-lambda
    [(form who) (const-number form who '())]
    [(form who vars)
     (let ([v (const-value form who vars)])
       (raw-interface! '() *const-type*)
       (when (string? v)
         (schwa-error "~a is a number, and ~a is a string" who
                      (short-form form)))
       v)]))

;; Returns a procedure that returns a form's value once memory may be
;; placed, read in the library and at the place where the form is:
;; whoever names it first, an inline function of another library even,
;; it is that library's code.
(define (later-value form who)
  (let ([lib *lib*] [where *cur-where*])
    (lambda ()
      (fluid-let ([*lib* lib]
                  [*cur-fn* #f]
                  [*code-lib* #f]
                  [*cur-where* where]
                  [*cur-forms* '()]
                  [*own-forms* #f]
                  [*local-names* #f]
                  [*lazy-ok* #t])
        (const-value form who)))))

;; Returns a definition's value, or if it waits for memory to be placed,
;; a procedure that returns it then.
(define (const-value-or-later form who)
  (guard (c [(eq? c later) (later-value form who)])
    (const-value form who)))

;; Returns a number that a definition needs at once.
(define (const-value-now form who)
  (guard (c [(eq? c later)
             (schwa-error "~a can't wait for memory to be placed, as ~a does"
                          who (short-form form))])
    (const-number form who)))

;; (type-is? form type) is whether the form's value is of the type,
;; known as the module is built. A macro can use static-if to do one
;; thing for an i32 and another for an i64. A number
;; that is written out is of the type it would take by itself. The form
;; is not worked out.
(define (ask-form x vars hint)
  (probe (lambda () (ex x vars hint))))

(define-special (type-is? form vars hint)
  (unless (= (length form) 3)
    (schwa-error "it is (type-is? form type)"))
  (let* ([t (resolve-type (caddr form))]
         [n (ask-form (cadr form) vars #f)]
         [nt (node-type n)])
    (make-node
     (if (cond [(eq? nt 'lit) (eq? t (default-type (lit-value n)))]
               [(eq? nt 'str) (type-fits? (str-type) t)]
               [else (and (value-type? nt) (type-fits? nt t))])
         1
         0)
     'lit)))

(define (for-word! id)
  (unless (prelude-id? id)
    (schwa-error "for-step and for-turn are the prelude's own: use for")))

;; The prelude's for-step asks about a step in the same way: 1 or
;; -1 for a unit step, 2 or -2 for a larger one, 0 for a step whose
;; value isn't known until the program runs.
(define-special (for-step form vars hint)
  (for-word! (car form))
  (unless (= (length form) 3)
    (schwa-error "it is (for-step step type)"))
  (let ([t (resolve-type (caddr form))])
    (unless (int-type? t) (schwa-error "for-step wants i32 or i64"))
    (let* ([w (co (ask-form (cadr form) vars t) t "for's step")]
           [by (and (known? w) (signed (cadr w) (if (eq? t 'i32) 32 64)))])
      (when (eqv? by 0)
        (schwa-error "for: a step of 0 never comes to the end"))
      (make-node (cond [(not by) 0]
                       [(memv by '(1 -1)) by]
                       [(negative? by) -2]
                       [else 2]) 'lit))))

;; Give the for body's name to the loop's variable, read-only. Its
;; step is outside the body and sets the variable by its other name.
(define-special (for-turn form vars hint)
  (for-word! (car form))
  (let ([b (and (>= (length form) 3) (assq (caddr form) vars))])
    (unless (and b (id? (cadr form)) (int-type? (cddr b)))
      (schwa-error "for: a counter needs a name and an integer variable"))
    (let ([c (cons (cadr form) (cdr b))])
      (fluid-let ([*read-only* (cons (cons c #f) *read-only*)])
        (ex-body (cdddr form) (cons c vars) hint)))))

;; (unroll (i from to) form ...) writes the forms out once for each i
;; from `from` up to but not including `to`, both known as the module is
;; built. i is that number in each, and no variable: it can be a lane, a
;; part of a name, or anything that must be known.
(define-special (unroll form vars hint)
  (unless (and (pair? (cdr form)) (list? (cadr form))
               (= (length (cadr form)) 3) (id? (caadr form)))
    (schwa-error "it is (unroll (i from to) form ...)"))
  (let* ([i (caadr form)]
         [from (const-number (cadr (cadr form)) "where unroll begins" vars)]
         [to (const-number (caddr (cadr form)) "where unroll ends" vars)])
    (unless (and (exact? from) (integer? from) (exact? to) (integer? to))
      (schwa-error "unroll: it counts whole numbers, not ~s to ~s" from to))
    (when (> (- to from) 4096)
      (limit-hit "unroll count" 4096))
    (let loop ([k from] [stmts '()])
      (if (>= k to)
          (make-node `(%seq ,@(reverse stmts)) 'void)
          ;; a form that is written out again is on the line it was
          (begin
            (unroll-work!)
            (let* ([forms (unroll-forms (cddr form) i k)]
                   [body (ex-body forms vars #f)])
              (loop (+ k 1)
                    (append (reverse (stmt-forms body "unroll")) stmts))))))))

(define (unroll-forms x i k)
  (cond
    [(eq? x i) k]
    [(pair? x)
     (unroll-work!)
     (let* ([a (unroll-forms (car x) i k)]
            [new (cons a (unroll-forms (cdr x) i k))]
            [src (hashtable-ref *form-sources* x #f)])
       (when src (hashtable-set! *form-sources* new src))
       new)]
    [else x]))

;; (static-assert test "message") refuses to build the module, with the
;; message, unless the test holds; the test must be known by then.
(define-special (static-assert form vars hint)
  (when (zero? (const-number (cadr form) "what static-assert tests"
                             vars))
    (schwa-error "~a" (caddr form)))
  (make-node '(%seq) 'void))

;; (function kind f) is the value of function f, as one of the signature
;; `kind`, which f's parameters and result must be.
(define-special (function form vars hint)
  (unless (and (= (length form) 3) (id? (cadr form)) (id? (caddr form)))
    (schwa-error "it is (function kind name)"))
  (let* ([d (lookup (cadr form))] [slot (slot-of d)] [sig (or slot d)]
         [f (lookup (caddr form))])
    (when slot (check-slot! (cadr form) d sig f))
    (unless (and sig (sigdef? sig))
      (not-a "" (cadr form) " is not a signature" '(signature) '()))
    (unless (and f (fn? f))
      (not-a "" (caddr form) " is not a function" '(function) '()))
    (not-for-any! f "its value is not taken")
    (when (and (nominal? (signature-type sig))
               (not (eq? (sigdef-lib sig) (fn-lib f)))
               (not (and (checked-fn? f) (not (lib-module? (fn-lib f))))))
      (schwa-error "S5004: callback outside the checked module"))
    (unless (or slot
                (and (equal? (map cdr (fn-params f))
                             (map cdr (sigdef-params sig)))
                     (equal? (fn-result f) (sigdef-result sig))))
      ;; both are said: one that differs by a place where the other has
      ;; a number is seen at once
      (let ([says (lambda (params result)
                    (format "takes ~a and returns ~a"
                            (map type-label (map cdr params))
                            (if result (type-label result) 'nothing)))])
        (schwa-error "~s is not of the kind ~s: it ~a, and the kind ~a"
                     (fn-name f) (sigdef-name sig)
                     (says (or (fn-views f) (fn-params f)) (fn-result f))
                     (says (sigdef-params sig) (sigdef-result sig)))))
    (effect-entry! sig f)
    (ref! f)
    (hashtable-set! *valued* f #t)
    (make-node `(i32.const ,(fn-slot! f)) (signature-type sig))))

(define-special (offset-of form vars hint)
  (let ([field (and (= (length form) 2) (id? (cadr form))
                    (lookup (cadr form)))])
    (unless (hashtable-contains? *field-offsets* field)
      (schwa-error "S5001: offset-of needs a layout field"))
    (when (tag-field? field)
      (schwa-error "S5003: private tag field"))
    (before-seal! (car (hashtable-ref *field-places* field #f)))
    (make-node (hashtable-ref *field-offsets* field 0) 'lit)))

;; (size-of layout) is the size in bytes of a layout's record.
(define-special (size-of form vars hint)
  (let ([d (and (pair? (cdr form)) (id? (cadr form)) (lookup (cadr form)))])
    (cond
      ;; a count that was dropped would be a mistake unseen
      [(and (pair? (cdr form)) (pair? (cddr form)))
       (schwa-error "it is (size-of name), the bytes of one: those of \
                     several are their number times that")]
      ;; of a layout with its types, of a place's type, which is four
      ;; bytes, and of a name that stands for a type
      [(and (pair? (cdr form))
            (or (applied-form? (cadr form))
                (place-form? (cadr form))
                (and (id? (cadr form))
                     (or (assq (id-name (cadr form)) *any-env*)
                         (memq (id-name (cadr form)) *any-names*)))))
       (make-node (place-size (place-thing (cadr form) #f)) 'lit)]
      [(and d (layout-def? d)) (make-node (layout-def-size d) 'lit)]
      ;; and of a buffer or data, in memory or kept aside, its bytes
      [(and d (aside? d))
       (make-node (bytevector-length (aside-bytes d)) 'lit)]
      [(and d (hashtable-ref *data-sizes* d #f))
       => (lambda (bytes) (make-node bytes 'lit))]
      ;; and of what a field can be, its bytes: (size-of i32)
      [(and (pair? (cdr form)) (id? (cadr form))
            (assq (if (and d (talias? d)) (talias-type d) (id-name (cadr form)))
                  word-sizes))
       => (lambda (word) (make-node (cdr word) 'lit))]
      [(null? (cdr form)) (schwa-error "it is (size-of name)")]
      [(unknown? (cadr form))
       (not-a "" (cadr form) " is not defined" wants-sized '())]
      [else
       (schwa-error "size-of is of a layout or of data, and ~a is neither"
                    (short-form (cadr form)))])))

;; (shared-memory?) is whether the module's memory is shared between
;; threads, known as the module is built: an if on it is the branch it
;; takes, so what is only for threads costs a module without them
;; nothing. It is a function's to ask: a library read later may yet say
;; that the memory is shared.
(define-special (shared-memory? form vars hint)
  (unless *cur-fn*
    (schwa-error "shared-memory?: only a function's code asks it"))
  (make-node (if *shared-memory* 1 0) 'lit))

;; (interruptible?) is whether the module's code can be stopped from
;; outside it: whether a file of it says (interruptible). This compiler
;; makes no module so, and to it the answer is always no; the compiler
;; in schwa does (schwa/expand.schwa).
(define-special (interruptible? form vars hint)
  (unless *cur-fn*
    (schwa-error "interruptible?: only a function's code asks it"))
  (make-node 0 'lit))

;; (shading?) is whether the code is being made for a GPU, a part of a
;; shader. This compiler writes no shader, and to it the answer is
;; always no; the compiler in schwa does (schwa/shade.schwa).
(define-special (shading? form vars hint)
  (unless *cur-fn*
    (schwa-error "shading?: only a function's code asks it"))
  (make-node 0 'lit))

;; Whether the module is to check itself as it runs, which is for tests:
;; the word `checks` after its name asks for it (meta/build.ss).
(define *checks* #f)

;; (built-for? name) is whether the module is built for a target: wasm,
;; which every module is, or a language that its shaders are written
;; in; or for checks, which its libraries then make as it runs. This
;; compiler writes no shader, and no language is so to it; the compiler
;; in schwa is told those (schwa/schwac.schwa).
(define-special (built-for? form vars hint)
  (unless *cur-fn*
    (schwa-error "built-for?: only a function's code asks it"))
  (unless (and (= (length form) 2) (id? (cadr form)))
    (schwa-error "built-for?: it is (built-for? name), of a target"))
  (case (id-name (cadr form))
    [(wasm) (make-node 1 'lit)]
    [(checks) (make-node (if *checks* 1 0) 'lit)]
    [(wgsl spirv msl) (make-node 0 'lit)]
    [else
     (schwa-error "built-for?: ~a is no target that schwa knows"
                  (id-name (cadr form)))]))

;; A layout's field's operator -> where the field is in its record.
(define *field-offsets* (make-eq-hashtable))

;; A field's word -> its layout, and the type of the field's place: (@
;; f32) of a float's.
(define *field-places* (make-eq-hashtable))

(define (field-place op)
  (cdr (hashtable-ref *field-places* op #f)))

;; (sure p) is a place that may be none as one that can't be: said by
;; whoever writes it, and nothing is looked at.
(define (ex-sure args vars)
  (unless (= (length args) 1)
    (schwa-error "sure takes one: a place that may be none"))
  (let ([n (ex (car args) vars #f)])
    (unless (place? (node-type n))
      (schwa-error "sure takes a place that may be none, and is given ~a"
                   (type-label (node-type n))))
    (retyped n (place-sure (node-type n)))))

;;; What a place of a family is, one of its kinds, is asked by the
;;; number that the family's sum-layout says tells them: (is? fn d) is
;;; whether d is a fn, (sure-is fn d) is d as a fn's place with nothing
;;; looked at, (if-is (f fn d) ...) tests and names what it found, and
;;; (case-is d [(f fn) ...] ...) chooses by the number. The prelude's
;;; when-is is made of if-is.

;; The kind that a form names: a layout that some sum-layout says.
(define (kind-named form who)
  (let ([k (and (id? form) (lookup form))])
    (unless (and k (layout-def? k) (family-of k))
      (schwa-error "~a: ~a is one of no sum-layout's layouts" who
                   (short-form form)))
    k))

;; A kind's numbers, by its family's sum.
(define (kind-numbers kind)
  (cdr (assq kind (cdr (sum-of (family-of kind))))))

;; Returns what is asked of a kind, a node, as a place of the kind's
;; family: which it is to be, a place of the kind being one always,
;; and a place of another of the kinds never.
(define (asked-of who family kind n)
  (let* ([t (node-type n)]
         [of (and (place? t) (place-of t))])
    (cond
      [(and of (layout-def? of) (not (eq? of family)) kind
            (layout-up? of kind))
       (schwa-error "~a: ~a is a place of ~a always, and there is nothing \
                     to ask"
                    who (type-label t) (layout-def-name kind))]
      [(and of (layout-def? of) (not (eq? of family))
            (layout-up? of family))
       (if kind
           (schwa-error "~a: ~a is no place of ~a, ever" who (type-label t)
                        (layout-def-name kind))
           (schwa-error "~a: ~a is a place of ~a always, and there is \
                         nothing to ask"
                        who (type-label t) (layout-def-name of)))]
      ;; a place that may be none is asked as one that may: none is
      ;; of no kind
      [else
       (let ([wanted (at-type family (and (place? t) (place-maybe? t)))])
         (make-node (co n wanted who) wanted))])))

;; The test of a kind, of a place that may be none: `first` leaves the
;; place, for the test of it, and `second` is the place again, a node,
;; which the number is asked of only where the place is one.
(define (none-or-kind who family kind first second since)
  `(if (result i32) ,first
       (then ,(kind-test who kind (kind-number family second since)))
       (else (i32.const 0))))

;; Works out the number that tells what a place of a family is: the
;; family's own expression of it, written out as a call is.
(define (kind-number family n since)
  (let ([f (car (sum-of family))])
    (if (op? f)
        ((op-proc f) n)
        (begin
          (written-out! f)
          (written-out f (list (node-wat n)) since (fn-params f)
                       (fn-result f) '())))))

;; (is? kind place) is whether a place of a family is of one of its
;; kinds: the family's number of it, compared.
(define (ex-is? args vars)
  (unless (= (length args) 2)
    (schwa-error "it is (is? kind place)"))
  (let* ([kind (kind-named (car args) "is?")]
         [family (family-of kind)]
         [from (cadr args)]
         [b (and (id? from) (assq from vars))]
         [since *set-clock*]
         [n (asked-of "is?" family kind
                      (materialize (ex from vars #f) #f))])
    (make-node
     (cond
       [(not (place-maybe? (node-type n)))
        (kind-test "is?" kind (kind-number family n since))]
       ;; none is of no kind. A variable is read again for its number;
       ;; anything else is kept in one as it is tested
       [b
        (none-or-kind "is?" family kind (node-wat n)
                      (materialize (ex from vars #f) #f) since)]
       [else
        (let* ([w (new-local! 'place (node-type n))]
               [first `(local.tee ,(set-of! w) ,(node-wat n))])
          (none-or-kind "is?" family kind first
                        (make-node `(local.get ,w) (node-type n))
                        *set-clock*))])
     'i32)))

;; Whether a family's number of a place is a kind's: a compare, or of a
;; kind that several numbers tell, as many, the number worked out once.
(define (kind-test who kind number)
  (let ([number (co number 'i32 who)]
        [numbers (kind-numbers kind)])
    (if (null? (cdr numbers))
        `(i32.eq ,number (i32.const ,(car numbers)))
        (let ([keep (new-local! 'kind 'i32)])
          (let test ([numbers numbers] [first? #t])
            (let ([one `(i32.eq ,(if first?
                                     `(local.tee ,(set-of! keep) ,number)
                                     `(local.get ,keep))
                                (i32.const ,(car numbers)))])
              (if (null? (cdr numbers))
                  one
                  `(i32.or ,one ,(test (cdr numbers) #f)))))))))

;; (if-is (name kind place) ...) binds a read-only snapshot of the
;; tested place in its first branch. A place that is none has no kind.
(define (ex-if-is form vars hint)
  (unless (and (list? form) (<= 3 (length form) 4)
               (list? (cadr form)) (= (length (cadr form)) 3)
               (id? (caadr form)))
    (schwa-error "it is (if-is (name kind place) branch), or with a branch \
                  more"))
  (let* ([name (caadr form)]
         [kind (kind-named (cadr (cadr form)) "if-is")]
         [family (family-of kind)]
         [since *set-clock*]
         [arg (materialize (ex (caddr (cadr form)) vars #f) #f)]
         [n (asked-of "if-is" family kind arg)]
         [narrow (at-type kind #f)]
         [maybe? (place-maybe? (node-type n))]
         [rest (cddr form)])
    (with-match arg vars name narrow hint
      (lambda (b wat bind)
        (let* ([kept (and (not b) (set-of! wat))]
               [read (read-local wat (at-type family #f))]
               [clock (if b since *set-clock*)]
               [test (if maybe?
                         (none-or-kind
                          "if-is" family kind
                          (if b (node-wat (read-local wat (node-type n)))
                              `(local.tee ,kept ,(node-wat n)))
                          read clock)
                         (kind-test "if-is" kind
                                    (kind-number family read clock)))]
               [body (if-of test rest (bind name narrow) vars hint arg)])
          (if (and kept (not maybe?))
              (make-seq `((local.set ,kept ,(node-wat n))) body hint)
              body))))))

;; (sure-is kind place) is a place of a family as a place of one of its
;; kinds: said by whoever writes it, and nothing is looked at, nor
;; whether a place that may be none is one.
(define (ex-sure-is args vars)
  (unless (= (length args) 2)
    (schwa-error "it is (sure-is kind place)"))
  (let* ([kind (kind-named (car args) "sure-is")]
         [at (materialize (ex (cadr args) vars #f) #f)]
         [n (asked-of "sure-is" (family-of kind) kind at)])
    (with-held-origin (retyped n (at-type kind #f)) (held-origin at))))

;; (case-is place [(name kind) form ...] ... [else form ...]) is a case
;; of the number that tells what a place of a family is. A clause is of
;; one kind, with a name for the place as that kind's, or of several,
;; (_ kind kind ...), with no name. With no else it has a clause for
;; every kind of the family, and its last clause is then what is left
;; when the others are not it: the sum says that the number is one of
;; theirs. Each named arm gets its own binding of the same snapshot.
(define (ex-case-is form vars hint)
  (unless (and (list? form) (>= (length form) 3))
    (schwa-error "it is (case-is place [(name kind) form ...] ...)"))
  (let* ([from (cadr form)]
         [clauses (cddr form)]
         [other (let ([last (car (last-pair clauses))])
                  (and (pair? last) (named? (car last) 'else) last))]
         [clauses (if other
                      (list-head clauses (- (length clauses) 1))
                      clauses)])
    (for-each
     (lambda (c)
       (unless (and (pair? c) (list? c) (pair? (car c)) (list? (car c))
                    (>= (length (car c)) 2) (for-all id? (car c)))
         (schwa-error "case-is: ~a is not [(name kind) form ...]"
                      (short-form c)))
       (when (and (> (length (car c)) 2) (not (named? (caar c) '_)))
         (schwa-error "case-is: ~a names a place of one kind, and of \
                       several the name is _"
                      (id-name (caar c)))))
     clauses)
    (when (null? clauses)
      (schwa-error "case-is: it has a clause for a kind, [(name kind) \
                    form ...]"))
    (let* ([kinds (map (lambda (c)
                         (map (lambda (k) (kind-named k "case-is"))
                              (cdar c)))
                       clauses)]
           [family (family-of (caar kinds))]
           [all (apply append kinds)])
      (for-each
       (lambda (k)
         (unless (eq? (family-of k) family)
           (schwa-error "case-is: ~a is one of ~a's layouts, and ~a of \
                         ~a's"
                        (layout-def-name (car all)) (layout-def-name family)
                        (layout-def-name k)
                        (layout-def-name (family-of k)))))
       all)
      (let loop ([all all])
        (unless (null? all)
          (when (memq (car all) (cdr all))
            (schwa-error "case-is: ~a is there twice"
                         (layout-def-name (car all))))
          (loop (cdr all))))
      ;; with no else, every kind: one that is added is pointed at
      ;; wherever it was forgotten
      (unless other
        (let ([lacks (filter (lambda (k) (not (memq (car k) all)))
                             (cdr (sum-of family)))])
          (unless (null? lacks)
            (schwa-error "case-is: it has no clause for ~a, and no else"
                         (said-all (map (lambda (k)
                                          (layout-def-name (car k)))
                                        lacks))))))
      (let* ([wide (at-type family #f)]
             [arg (materialize (ex from vars #f) #f)]
             [n (asked-of "case-is" family #f arg)]
             [maybe? (place-maybe? (node-type n))])
        (when (and maybe? (not other))
          (schwa-error "case-is: ~a may be none, which is of no kind: an \
                        else is for that" (type-label (node-type n))))
        (with-match arg vars 'case-is (node-type n) hint
          (lambda (b wat bind)
            (let* ([kept (and (not b) (set-of! wat))]
                   [read (read-local wat wide)]
                   [number (kind-number family read *set-clock*)]
                   [index (if maybe?
                              (let ([test
                                     (if b (node-wat (read-local wat wide))
                                         `(local.tee ,kept ,(node-wat n)))])
                                (make-node
                                 `(if (result i32) ,test
                                      (then ,(co number 'i32 "case-is"))
                                      (else (i32.const ,(none-number family))))
                                 'i32))
                              number)]
                   [keys (map (lambda (ks)
                                (apply append (map kind-numbers ks)))
                              kinds)]
                   [arms (map (lambda (c ks)
                                (let ([id (caar c)])
                                  (cons
                                   (if (named? id '_)
                                       vars
                                       (bind id (at-type (car ks) #f)))
                                   (cdr c))))
                              clauses kinds)]
                   ;; With no else the last kind is what is left.
                   [body
                    (cond
                      [other
                       (case-of index keys arms (cons vars (cdr other))
                                hint #f)]
                      [(and (null? (cdr arms)) (sealed-tag family))
                       (ex-body (cdar arms) (caar arms) hint)]
                      [else
                       (let ([most (- (length arms) 1)])
                         (case-of index (list-head keys most)
                                  (list-head arms most)
                                  (list-ref arms most) hint #f))])])
              (if (and kept (not maybe?))
                  (make-seq `((local.set ,kept ,(node-wat n))) body hint)
                  body))))))))

;; The missing arm needs an unused key, even if both signed i32
;; extremes are tags.
(define (none-number family)
  (let ([keys (apply append (map cdr (cdr (sum-of family))))])
    (let loop ([n (signed (- (apply min keys) 1) 32)])
      (if (memv n keys) (loop (- n 1)) n))))

;; Names, as a message lists them: a, b and c.
(define (said-all names)
  (let ([names (map symbol->string names)])
    (cond
      [(null? (cdr names)) (car names)]
      [(null? (cddr names)) (string-append (car names) " and " (cadr names))]
      [else (string-append (car names) ", " (said-all
                                             (map string->symbol
                                                  (cdr names))))])))

;; (^ p) is what a place holds, read by the instruction that the thing
;; it is of is read by: a float of an (@ f32), an i32 of an (@ u8), a
;; place of an (@ (@ shot)). With a value it is written. A record is
;; read by its fields, and there is no ^ of one.
(define (ex-held args value vars)
  (unless (= (length args) 1)
    (schwa-error "^ takes one: the place whose thing it is"))
  (let* ([at (proved (ex (car args) vars #f) '^)]
         [t (node-type at)])
    (unless (place? t)
      (schwa-error "^ takes a place, and is given ~a" (type-label t)))
    (when (thing-layout (place-of t))
      (schwa-error "^: ~a is a place of a record, which is read by its \
                    fields, and copied whole by memory.copy"
                   (type-label t)))
    (when (tvar? (place-of t)) (any-not-known (tvar-name (place-of t))))
    (when (place-maybe? t) (not-for-place '^ t))
    (holds-there! 'held at)
    (let* ([of (place-of t)]
           [kind (and (symbol? of) (assq of field-kinds))]
           [type (if kind (caddr kind) of)]
           [load (if kind (cadddr kind) 'i32.load)]
           [store (if kind (car (cddddr kind)) 'i32.store)]
           [in (memory-operand at)]
           [p (place-address at '^)]
           ;; a buffer's thing by a count: the count's bytes, and the
           ;; buffer's address in the offset
           [part (offset-base at (and (pair? in) (car in)) 0)]
           [p (if part (car part) p)]
           [offset (if part (memarg-offset (cdr part)) '())])
      (if value
          (let ([v (ex value vars type)])
            (make-node `(,store ,@in ,@offset ,p ,(co v type '^)) 'void))
          (make-node `(,load ,@in ,@offset ,p) type)))))

;; Returns the node of what is `offset` bytes on from an address: the
;; address of a place in memory, a place of type
;; `gives`.
(define (place-at at offset gives)
  (let ([sum (add2 (if (lit? at) at (as-address at))
                   (make-node offset 'lit))])
    (as-place sum gives)))

;; How many bytes an instruction that goes to memory reads there, as
;; the power of 2 that they are: a load or a store, plain or atomic.
(define (memory-align name)
  (cond
    [(hashtable-ref *memory-instrs* name #f)
     => (lambda (row) (vector-ref row 2))]
    [(hashtable-ref *atomic-instrs* name #f)
     => (lambda (row) (vector-ref row 3))]
    [else 2]))

;; Returns the type of a place of what an instruction that goes to
;; memory reads there.
(define (reads-type name align)
  (let ([float? (char=? (string-ref (symbol->string name) 0) #\f)])
    (at-type (case align
               [(0) 'u8]
               [(1) 'u16]
               [(2) (if float? 'f32 'i32)]
               [(3) (if float? 'f64 'i64)]
               [else 'v128])
             #f)))

;; (place-of what) is the place in memory of a layout's field,
;; (place-of (rec.x r)), or of what a load reads, or of a macro that
;; stands for either: where the field is, and not what is in it.
(define-special (place-of form vars hint)
  (define (bad)
    (schwa-error "place-of: it is of a field or a load"))
  (unless (= (length form) 2) (bad))
  (let ([place (let expand ([place (cadr form)])
                 (unless (and (pair? place) (id? (car place))) (bad))
                 (let ([m (lookup (car place))])
                   (if (macro? m)
                       (in-macro m (expand (macro-expand m place)))
                       place)))])
    (let-values ([(what lib) (resolve (car place) '())])
      (cond
        [(and what (op? what) (hashtable-ref *field-offsets* what #f))
         => (lambda (offset)
              (unless (= (length place) 2)
                (schwa-error "place-of: a field is of one record"))
              (let* ([at (placed (ex (cadr place) vars 'i32))]
                     [of (hashtable-ref *field-places* what #f)]
                     [gives (part-gives at (car of) (cdr of))]
                     [m (place-memory-of at)])
                (with-held-origin
                 (if m
                     ;; of a record in another memory, a place there
                     (begin (record-at at (car of) (op-name what))
                            (place-in at m offset gives))
                     (place-at (make-node (record-at at (car of)
                                                     (op-name what))
                                          'i32)
                               offset gives))
                 (held-origin at))))]
        ;; a load, plain or atomic: its address, and its offset if it
        ;; has one
        [(and (not what)
              (or (assq (id-name (car place)) load-stores)
                  (hashtable-ref *memory-instrs* (id-name (car place)) #f)))
         (let loop ([args (cdr place)] [offset 0])
           (cond
             [(and (pair? args) (memarg? (car args)))
              (let ([s (symbol->string (id-name (car args)))])
                (loop (cdr args)
                      (if (and (> (string-length s) 7)
                               (string=? (substring s 0 7) "offset="))
                          (string->number
                           (substring s 7 (string-length s)))
                          offset)))]
             [(and (pair? args) (null? (cdr args)))
              (let* ([name (id-name (car place))]
                     [align (memory-align name)]
                     [at (placed (ex (car args) vars 'i32))]
                     [m (place-memory-of at)]
                     [address (memory-at at name align m)]
                     [t (node-type at)]
                     [gives (reads-type name align)])
                ;; a place of a place is itself where its load goes, and
                ;; must not be had as a place of a number; and what is
                ;; at an offset from it may be no place
                (when (and (place? t) (place? (place-of t)))
                  (schwa-error "place-of takes no load from an ~a: that is \
                                where its place is, (+ p 1) is the next, \
                                and ~a"
                               (type-label t) as-number))
                (if m
                    (place-in at m offset gives)
                    (place-at address offset gives)))]
             [else (bad)]))]
        [else (bad)]))))

;; The comparison that a check is of, while its test is worked out: the
;; call of its operator says so to binary (*tee*), which keeps what it
;; compares in two variables, and says here which, and their type.
(define *tee-form* #f)
(define *tee* #f)
;; whether that form is the difference of a check-near
(define *tee-near* #f)
(define *teed* #f)                      ; (type first second)

;; Whether the function whose code is worked out is a test's own, as
;; (test name form ...) defines one: the name of no other begins so. One
;; that is written out in a test is not the test.
(define (in-test?)
  (let* ([f (if *inline-exit* (cdr *inline-exit*) *cur-fn*)]
         [name (if f (symbol->string (fn-name f)) "")])
    (and (>= (string-length name) 5)
         (string=? (substring name 0 5) "test:"))))

;; (check test), in a test: unless the test holds, the test returns
;; what the check says, a string, "line 12: (= n 3)" or with no line
;; the form alone. Of a comparison of two numbers it leaves them too,
;; as the test's module has them to give (check-globals!): their bits
;; as i64s in check:a and check:b, an f32 made an f64 first, and in
;; check:type which type they are, 1 to 4 for i32, i64, f32 and f64. A
;; test that passes returns 0. In any other function that string would
;; be the function's result, and as a number a truth: it is refused.
;;
;; Of (check-near a b eps) the prelude writes (check (< (abs (- a b)) eps)
;; (check-near a b eps)): it says that, and leaves a and b, with 8 more in
;; check:type.
(define-special (check form vars hint)
  (unless (and (pair? (cdr form))
               (or (null? (cddr form))
                   (and (null? (cdddr form)) (pair? (caddr form))
                        (id? (car (caddr form)))
                        (eq? (id-name (car (caddr form))) 'check-near))))
    (schwa-error "it is (check form)"))
  (unless (in-test?)
    (schwa-error "check stands in a (test name form ...), and ends it: \
                  a function that a test calls returns a truth, and the \
                  test checks that"))
  (let* ([line (or (inner-line *cur-forms*) 0)]
         [test-form (cadr form)]
         [near (and (pair? (cddr form)) (caddr form))]
         [said (string-append (if (zero? line) "" (format "line ~a: " line))
                              (short-form (or near test-form)))]
         [test (fluid-let ([*tee-form*
                            ;; the -, in (< (abs (- a b)) eps)
                            (if near (cadr (cadr test-form)) test-form)]
                           [*tee-near* (and near #t)]
                           [*teed* #f])
                 (let ([test (untyped (ex `(not ,test-form) vars 'i32) #t)])
                   (cons test *teed*)))]
         [teed (and (cdr test) (lookup 'check:type) (cdr test))]
         [test (car test)]
         [yes (if teed
                  (cons* (cons* 'checked.1 (caddr teed) (car teed))
                         (cons* 'checked (cadr teed) (car teed))
                         vars)
                  vars)]
         [rest `((then ,@(if teed
                             (map (lambda (global x)
                                    `(set! ,global
                                           ,(case (car teed)
                                              [(i32) `(i64 ,x)]
                                              [(i64) x]
                                              [(f32) `(i64.reinterpret_f64
                                                       (f64 ,x))]
                                              [else `(i64.reinterpret_f64
                                                      ,x)])))
                                  '(check:a check:b) '(checked checked.1))
                             '())
                       ,@(if teed
                             `((set! check:type
                                     ,(+ (if near 8 0)
                                         (cadr (assq (car teed)
                                                     '((i32 1) (i64 2) (f32 3)
                                                       (f64 4)))))))
                             '())
                       (return (i32 ,said))))])
    (if (lit? test)
        (if (zero? (lit-value test))
            (make-node '(%seq) 'void)
            (if-branch (car rest) #f vars hint))
        (if-of (co (as-truth test "if") 'i32 "if's test") rest yes vars
               hint test))))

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

;; A definition gets a plain copy. A template can use one input in
;; several places, so each occurrence copied here costs work too.
(define (definition-datum x)
  (cond
    [(pair? x)
     (macro-work!)
     (let ([head (definition-datum (car x))])
       (cons head (definition-datum (cdr x))))]
    [else (id-name x)]))

;; Makes the definition that a library's top-level form is. A use of a
;; macro among the definitions stands for the definitions that its
;; template writes, as if they were written there: their words mean what
;; they do in the library that uses the macro.
(define (define-form! form)
  (let* ([safe? (and *lib* (lib-checked? *lib*))]
         [inline? (and safe? (clause? form 'func) (pair? (cdr form))
                       (eq? (cadr form) 'inline))]
         [form (if inline? (cons 'func (cddr form)) form)]
         [head (and (pair? form) (list? form) (symbol? (car form))
                    (car form))]
         [definer (and head (hashtable-ref *definers* head #f))]
         [m (and head (not definer) (lookup head))])
    (when safe? (checked-definition! form inline?))
    (cond
      [definer (if safe? (checked-define! form definer) (definer form))
               (when inline?
                 (hashtable-set! *inline-fns* (lookup (caadr form)) #t))]
      [(eq? head 'begin) (for-each define-form! (cdr form))]
      [(eq? head 'inline)
       (schwa-error "~a: a function is defined inline with (func inline \
                     (name ...) ...)"
                    (short-form form))]
      [(and m (macro? m))
       (in-macro m
         (fluid-let ([*cur-forms* (cons form *cur-forms*)])
           (define-form! (definition-datum (macro-expand m form)))))]
      [(and (string? *cur-where*) (hashtable-ref *outside* *cur-where* #f))
       => (lambda (said)
            (schwa-error "~a is not a definition: ~a" (short-form form)
                         said))]
      [else (schwa-error "~a is not a definition~a" (short-form form)
                         (meant head wants-definition '()))])))

;; Checks a definition's shape: that it has `least` parts after its
;; word or more, and no more than `most`, where there is a most. What
;; is said of one that hasn't is what the compiler in schwa says.
(define (want-parts form least most what)
  (unless (and (>= (length (cdr form)) least)
               (or (not most) (<= (length (cdr form)) most)))
    (schwa-error "it is ~a" what)))

(define (parse-params params)
  (let ([parsed (map (lambda (p)
                       (unless (and (list? p) (= (length p) 2)
                                    (symbol? (car p)))
                         (schwa-error "a parameter is [name type], not ~s"
                                      p))
                       (cons (car p)
                             (or (and *lib* (lib-checked? *lib*)
                                      (view-mode (cadr p)))
                                 (resolve-type (cadr p)))))
                     params)])
    ;; a name is one parameter's: of two, which would it be
    (let each ([names (map car parsed)])
      (unless (null? names)
        (when (memq (car names) (cdr names))
          (schwa-error "two parameters are named ~a" (car names)))
        (each (cdr names))))
    parsed))

;; Refuses a list of names that has one twice, with what is said before
;; the name and after it. _ is no name, where it may be written.
(define (twice-named! names before after)
  (let each ([names names])
    (when (pair? names)
      (when (and (id? (car names)) (not (named? (car names) '_))
                 (memq (car names) (cdr names)))
        (schwa-error "~a~a~a" before (id-name (car names)) after))
      (each (cdr names)))))

;; Splits what follows a function's head: -> type, then the body. The
;; type may be several, of a function that returns several values, or
;; never, of one that doesn't return: a call of that one can stand where
;; any value is wanted, as a jump can.
(define (parse-result rest)
  (if (and (pair? rest) (eq? (car rest) '->) (pair? (cdr rest)))
      (let ([type (result-type (cadr rest))] [body (cddr rest)])
        (when (and (pair? body) (symbol? (cadr rest))
                   (memq (car body) '(i32 i64 f32 f64)))
          (schwa-error "several results are a list, -> (~a ~a)"
                       (short-form (cadr rest)) (short-form (car body))))
        (values type body))
      (values #f rest)))

;; Returns what a function returns, from what is written after its ->:
;; a type; several, as (i32 i32); or never.
(define (result-type x)
  (cond
    [(and *lib* (lib-checked? *lib*) (owned-layout x))
     => (lambda (l) (at-type l #f))]
    [(eq? x 'never) 'never]
    [(null? x) #f]
    ;; (ref x) is one type, and not two; and so is a place's, (@ x)
    [(and (pair? x)
          (or (named? (car x) 'ref) (named? (car x) 'values)
              (place-form? x)))
     (resolve-type x)]
    [(and (pair? x) (list? x))
     (if (null? (cdr x))
         (resolve-type (car x))
         (map resolve-type x))]
    [else (resolve-type x)]))

(define (make-fn* name params result body import hook?)
  (let ([views (and (exists slice-param? params) params)])
    (make-fn name (if views (slice-abi params) params) views
             result body *lib* *lib* import hook? (next-seq!)
             *cur-where* #f #f #f '() '())))

;; The types that a function is written for any of: the names of (any
;; T ...), where that is first in its body; none, of most functions.
(define *fn-anys* (make-eq-hashtable))
(define (fn-anys f) (hashtable-ref *fn-anys* f '()))

;; Returns them, of what follows a function's head.
(define (anys-of rest)
  (let* ([body (if (and (pair? rest) (eq? (car rest) '->) (pair? (cdr rest)))
                   (cddr rest)
                   rest)]
         [first (and (pair? body) (car body))])
    (cond
      [(and (pair? first) (eq? (car first) 'any))
       (unless (and (list? first) (pair? (cdr first))
                    (for-all symbol? (cdr first)))
         (schwa-error "it is (any T ...), first in a function's body: the \
                       types that it is written for any of"))
       (twice-named! (cdr first) "any names " " twice")
       (cdr first)]
      [else '()])))

;; Defines a function.
(define (def-func! name params rest)
  (let ([anys (anys-of rest)])
    (fluid-let ([*any-names* anys])
      (let ([params (parse-params params)])
        (let-values ([(result body) (parse-result rest)])
          (let ([f (make-fn* name params result
                             (if (null? anys) body (cdr body)) #f #f)])
            (for-each
             (lambda (a)
               (unless (exists (lambda (p) (names-any? (cdr p) a)) params)
                 (schwa-error "~a: ~a is in no parameter's type, and so \
                               nothing that the function is given says \
                               what it is"
                              name a)))
             anys)
            (unless (null? anys) (hashtable-set! *fn-anys* f anys))
            (def! name f)))))))

;; (any T ...) is no form of the code: it is read where a function is
;; defined, first in its body.
(define-special (any form vars hint)
  (schwa-error "(any T ...) is first in the body of a function that func \
                defines"))

;; Whether a function is one that is only written out where it is
;; called: for any type, and defined with func inline. Its body knows
;; its types, each call's own, so there is no code of it but there: it
;; is not checked by itself, and not called.
(define (only-written-out? f)
  (and (pair? (fn-anys f)) (inline? f)))

;; A function for any type is no function of one: its value is not
;; taken, and the host is not given it.
(define (not-for-any! f what)
  (when (and (fn? f) (pair? (fn-anys f)))
    (schwa-error "~a is written for any type, and ~a: a function of one \
                  type calls it"
                 (fn-name f) what)))

;; Gives a hook its body: the function that a library below declared,
;; and calls, is this library's code from here on, and stays the other's
;; name. A hook has one body in a module; a session may say one again,
;; as it may define anything again.
(define (def-impl! name params rest)
  (let ([params (parse-params params)])
    (let-values ([(result body) (parse-result rest)])
      (let ([old (and (symbol? name) (lookup name))])
        (unless (hook-declared? old)
          (if old
              (schwa-error "~s is not a hook" name)
              (let ([help (meant name wants-hook '())])
                (schwa-error "~s is not a hook~a" name
                             (if (string=? help "") ": nothing declares it"
                                 help)))))
        (unless (and (equal? (map cdr params) (map cdr (fn-params old)))
                     (equal? result (fn-result old)))
          (schwa-error "~s doesn't have its hook's signature" name))
        (when (and (lib-uninterruptible? (fn-lib old))
                   (not (lib-uninterruptible? *lib*)))
          (schwa-error "~s is a hook of ~a, which is uninterruptible, and \
                        ~a isn't" name (lib-label (fn-lib old))
                       (lib-label *lib*)))
        (cond
          ;; a hook of the session's own is defined again, as any name
          ;; of the session's is, and is a hook still
          [(and *session-defs* (eq? (fn-lib old) *lib*))
           (let ([f (make-fn* name params result body #f #f)])
             (hashtable-set! *declared-hooks* f #t)
             (fluid-let ([*implementing* #t])
               (def! name f)))]
          [(not (fn-hook? old))
           (schwa-error "the hook ~s has its body already, from ~a"
                        name (lib-label (fn-body-lib old)))]
          [else
           (fn-params-set! old params)
           (fn-body-set! old body)
           (fn-body-lib-set! old *lib*)
           (fn-where-set! old *cur-where*)
           (fn-seq-set! old (next-seq!))
           (fn-hook?-set! old #f)])))))

(define (want-head form)
  (unless (and (pair? (cdr form)) (pair? (cadr form)) (list? (cadr form)))
    (schwa-error "~a has no (name [parameter type] ...)" (short-form form))))

;; (func (name [parameter type] ...) -> type form ...) defines a
;; function, and (func inline (name [parameter type] ...) -> type
;; form ...) one whose calls are written out where they are.
(define-definer (func form)
  (let* ([inline (and (pair? (cdr form)) (eq? (cadr form) 'inline))]
         [form (if inline (cons (car form) (cddr form)) form)])
    (want-head form)
    (def-func! (caadr form) (cdadr form) (cddr form))
    (when inline
      (hashtable-set! *inline-fns* (lookup (caadr form)) #t))))

;; (impl (name [parameter type] ...) -> type form ...) gives a hook its
;; body. Its parameters' types and what it returns are the hook's.
(define-definer (impl form)
  (want-head form)
  (def-impl! (caadr form) (cdadr form) (cddr form)))

;; (hook (name [parameter type] ...) -> type default ...) declares a
;; function that a library above gives its body, with impl: the library
;; below calls up without naming who answers. With a default body, an
;; impl of it is optional.
(define-definer (hook form)
  (want-head form)
  (let ([params (parse-params (cdadr form))])
    (let-values ([(result body) (parse-result (cddr form))])
      (let ([f (make-fn* (caadr form) params result
                         (and (pair? body) body) #f #t)])
        (hashtable-set! *declared-hooks* f #t)
        (def! (caadr form) f)))))

;; (host-func (name [parameter type] ...) -> type "module" "field") names
;; a function that the host provides.
(define-definer (host-func form)
  (want-head form)
  (let ([params (parse-params (cdadr form))])
    (let-values ([(result names) (parse-result (cddr form))])
      (raw-interface! params result)
      (unless (and (= (length names) 2) (string? (car names))
                   (string? (cadr names)))
        (schwa-error "a host-func ends with \"module\" \"field\""))
      (def! (caadr form)
            (make-fn* (caadr form) params result #f
                      (cons (car names) (cadr names)) #f)))))

;; (signature (name [parameter type] ...) -> type) declares a callback.
;; The name is a type and (name f arg ...) calls one.
(define-definer (signature form)
  (want-head form)
  (let ([params (parse-params (cdadr form))])
    (let-values ([(result rest) (parse-result (cddr form))])
      (unless (and *lib* (lib-checked? *lib*))
        (raw-interface! params result))
      (unless (null? rest)
        (schwa-error "a signature has no body: ~a" (short-form form)))
      (def! (caadr form)
            (make-sigdef (caadr form) params result *lib*)))))

(define (tag-params form)
  (let ([params (parse-params (cdadr form))])
    (raw-interface! params #f)
    params))

;; (tag (name [value type] ...)) names a kind of exception, and says
;; what values one carries: (throw name value ...) throws one, and a try
;; catches it by the name.
(define-definer (tag form)
  (want-head form)
  (unless (null? (cddr form))
    (schwa-error "a tag has no body: ~a" (short-form form)))
  (def! (caadr form)
        (make-tagdef (caadr form) (tag-params form) *lib*
                     (next-seq!) #f #f)))

;; (host-tag (name [value type] ...) "module" "field") names a kind of
;; exception that the host has: what the host throws of it, a try here
;; catches, and what is thrown of it here, the host can tell.
(define-definer (host-tag form)
  (want-head form)
  (let ([names (cddr form)])
    (unless (and (= (length names) 2) (string? (car names))
                 (string? (cadr names)))
      (schwa-error "a host-tag ends with \"module\" \"field\""))
    (def! (caadr form)
          (make-tagdef (caadr form) (tag-params form) *lib*
                       (next-seq!) (cons (car names) (cadr names)) #f))))

;; (table name type size most) defines a table of references of a type,
;; funcref, externref or exnref, or a struct's or an array's: so many
;; places, each holding none, and the most it may grow to, if it says.
;; A table is how a reference is kept by a number, which memory can hold
;; where it can't hold the reference. (table name i64 type size most) is
;; one whose places are numbered by an i64.
(define-definer (table form)
  (want-parts form 3 #f "(table name type size most)")
  (let* ([rest (cddr form)]
         [wide? (eq? (car rest) 'i64)]
         [rest (if wide? (cdr rest) rest)]
         [type (resolve-type (car rest))]
         [sizes (map (lambda (x) (const-value-now x "a table's size"))
                     (cdr rest))])
    (unless (ref-type? type)
      (schwa-error "a table holds references, and ~a is none"
                   (type-label type)))
    (when (nonnull? type)
      (schwa-error "a table begins with none in every place, and ~a \
                    can't be none"
                   (type-label type)))
    (unless (and (<= 1 (length sizes) 2)
                 (for-all (lambda (n) (and (exact? n) (integer? n) (>= n 0)))
                          sizes))
      (schwa-error "it is (table name type size most)"))
    (def! (cadr form)
          (make-tabledef (cadr form) type (car sizes)
                         (and (pair? (cdr sizes)) (cadr sizes))
                         *lib* (next-seq!) #f wide? #f '()))))

;; Returns a form without the two strings that it ends with, and the
;; strings as a pair: the names that the host gives a thing by.
(define (host-names form shape)
  (let* ([n (length form)]
         [names (if (>= n 3) (list-tail form (- n 2)) '())])
    (unless (and (pair? names) (string? (car names)) (string? (cadr names)))
      (schwa-error "it is ~a" shape))
    (values (list-head form (- n 2)) (cons (car names) (cadr names)))))

;; (host-table name type size most "module" "field") is a table that the
;; host gives, of that size at least and that most at most. It is used
;; as one of the module's own.
(define-definer (host-table form)
  (let*-values ([(shape) "(host-table name type size most \"m\" \"f\")"]
                [(form names) (host-names form shape)])
    (unless (>= (length form) 4) (schwa-error "it is ~a" shape))
    (let* ([rest (cddr form)]
           [wide? (eq? (car rest) 'i64)]
           [rest (if wide? (cdr rest) rest)]
           [type (resolve-type (car rest))]
           [sizes (map (lambda (x) (const-value-now x "a table's size"))
                       (cdr rest))])
      (unless (ref-type? type)
        (schwa-error "a table holds references, and ~a is none"
                     (type-label type)))
      (unless (and (<= 1 (length sizes) 2)
                   (for-all (lambda (n)
                              (and (exact? n) (integer? n) (>= n 0)))
                            sizes))
        (schwa-error "it is ~a" shape))
      (def! (cadr form)
            (make-tabledef (cadr form) type (car sizes)
                           (and (pair? (cdr sizes)) (cadr sizes))
                           *lib* (next-seq!) #f wide? names '())))))

(define (table-function x)
  (let ([d (and (symbol? x) (lookup x))])
    (unless (fn? d) (schwa-error "~s is not a function" x))
    (raw-function! d)
    d))

;; (elem table place function ...) says what is in a table as the module
;; starts: the functions, from that place on. It traps there, and the
;; module is not made, if the table is too small.
(define-definer (elem form)
  (want-parts form 3 #f "(elem table place function ...)")
  (let* ([t (let ([d (and (symbol? (cadr form)) (lookup (cadr form)))])
              (unless (and d (tabledef? d))
                (schwa-error "~a is not a table" (short-form (cadr form))))
              d)]
         [at (const-value-now (caddr form) "a place in a table")]
         [fns (map table-function (cdddr form))])
    (unless (type-fits? 'funcref (tabledef-type t))
      (schwa-error "~s holds ~a, and these are functions" (tabledef-name t)
                   (type-label (tabledef-type t))))
    (unless (and (exact? at) (integer? at) (>= at 0))
      (schwa-error "a place in a table is a whole number, not ~s" at))
    (tabledef-placed-set! t (cons (cons at fns) (tabledef-placed t)))))

;; (elem-aside name function ...) keeps functions aside, in no table
;; until (table.init table name to from n) puts them in one.
(define-definer (elem-aside form)
  (want-parts form 2 #f "(elem-aside name function ...)")
  (let ([fns (map table-function (cddr form))])
    (def! (cadr form)
          (make-elemdef (cadr form) fns *lib* (next-seq!) #f))))

;;; A module whose memory is shared is one that several threads can run
;;; at once, each in an instance of its own: the instances have one
;;; memory between them, which the host makes and gives to each, and
;;; everything else of the module to themselves. So a var is a thread's
;;; own, and what threads share is in memory.

;; The most pages that a shared memory may grow to, or #f if the module
;; has its memory to itself.
(define *shared-memory* #f)

;; (shader name function) and (shader name vertex fragment) name a
;; shader of the module's, which the compiler in schwa writes for a
;; host's GPU (schwa/shade.schwa). This one writes none: the functions
;; are functions like any others here, and a module that it builds is
;; the one that the compiler in schwa builds for no host. The name is a
;; constant, the shader's number among the module's, as it is there.
(define *shader-names* '())             ; (library . name), the first first

(define-definer (shader form)
  ;; after its functions a shader's form may say more, a form each
  ;; (schwa/build.schwa), which is the compiler in schwa's to read
  (let ([names (let take ([rest (cdr form)])
                 (if (and (pair? rest) (symbol? (car rest)))
                     (cons (car rest) (take (cdr rest)))
                     '()))])
    (unless (and (memv (length names) '(2 3))
                 (for-all pair? (list-tail (cdr form) (length names))))
      (schwa-error "~a: it is (shader name function), or (shader name \
                    vertex fragment)"
                   (short-form form))))
  (let* ([key (cons *lib* (cadr form))]
         [had (let find ([names *shader-names*] [k 0])
                (cond [(null? names) #f]
                      [(equal? (car names) key) k]
                      [else (find (cdr names) (+ k 1))]))])
    (unless had
      (set! *shader-names* (append *shader-names* (list key))))
    (def-const! (cadr form) (or had (- (length *shader-names*) 1)))))

;; (shader-memory name type) names a buffer of the GPU's, of things of
;; a type, which a shader's code goes to by places, and (shader-func
;; (name ...) -> type) a function that the GPU has of its own
;; (schwa/shade.schwa). No code that this compiler builds has either:
;; they are names here, and no more.
(define-definer (shader-memory form)
  ;; what it holds follows its name, with how many, how it is kept and
  ;; a host's name for it (schwa/build.schwa)
  (define shape
    "it is (shader-memory name type), with how many, own, group or \
     uniform, and \"its name\" after if it likes")
  (define (kept-word? x) (and (memq x '(own group uniform)) #t))
  ;; how it is kept, as a memory once said it: (own 8)
  (define (kept-form? x) (and (pair? x) (kept-word? (car x))))
  (unless (and (>= (length form) 3) (symbol? (cadr form))
               (not (string? (caddr form)))
               (not (kept-word? (caddr form)))
               (not (kept-form? (caddr form))))
    (schwa-error "~a" shape))
  (when (and (pair? (cdddr form)) (kept-form? (cadddr form)))
    (schwa-error "~a" shape))
  (let* ([what (caddr form)]
         [rest (cdddr form)]
         [count (and (pair? rest) (not (string? (car rest)))
                     (not (kept-word? (car rest)))
                     (let ([n (const-value-now (car rest)
                                               "how many a memory holds")])
                       (unless (and (exact? n) (integer? n) (> n 0))
                         (schwa-error "a memory holds one or more"))
                       n))]
         [rest (if count (cdr rest) rest)]
         [kept (and (pair? rest) (kept-word? (car rest)) (car rest))]
         [rest (if kept (cdr rest) rest)]
         [named (and (pair? rest) (string? (car rest)) (car rest))]
         [rest (if named (cdr rest) rest)])
    (unless (null? rest) (schwa-error "~a" shape))
    (when (and kept (not count))
      (schwa-error "a memory that is kept so says how many it holds: \
                    (shader-memory eight i32 8 own)"))
    ((hashtable-ref *definers* 'host-memory #f)
     `(host-memory ,(cadr form) 1 "shader"
                   ,(or named (symbol->string (cadr form)))))
    (let ([m (lookup (cadr form))])
      (hashtable-set! *shader-memories* m #t)
      ;; what it holds, and how many
      (let* ([t (place-thing what #f)]
             [size (place-size t)])
        (unless (or (and (> size 0) (zero? (mod size 4))) (memv size '(1 2)))
          (schwa-error "a shader's memory is words: it holds things of \
                        whole words, or u8 or u16, and ~a is ~a bytes"
                       (short-form what) size))
        (hashtable-set! *memory-holds* m (cons (at-in t m) count))
        (when kept
          (let ([words (quotient (+ (* count size) 3) 4)])
            (unless (<= 1 words 16384)
              (schwa-error "a memory that is kept so is 1 to 16384 \
                            words"))
            (when (and named (not (eq? kept 'uniform)))
              (schwa-error "a memory that no host binds has no name of \
                            a host's"))))))))

;; (shader-texture name word ...) names a texture of the GPU's, which
;; only a shader's code goes to: a name here, as a shader's memory is.
(define-definer (shader-texture form)
  (unless (and (>= (length form) 2) (symbol? (cadr form)))
    (schwa-error "~a: it is (shader-texture name word ...)"
                 (short-form form)))
  ((hashtable-ref *definers* 'host-memory #f)
   `(host-memory ,(cadr form) 1 "shader" ,(symbol->string (cadr form))))
  (hashtable-set! *shader-textures* (lookup (cadr form)) #t))

(define-definer (shader-func form)
  (want-head form)
  (let* ([rest (cddr form)]
         [named (and (pair? rest) (string? (car (last-pair rest)))
                     (car (last-pair rest)))]
         [before (if named (list-head rest (- (length rest) 1)) rest)])
    ((hashtable-ref *definers* 'host-func #f)
     `(host-func ,(cadr form) ,@before "shader"
                 ,(or named (symbol->string (caadr form)))))))

;; (interruptible) is the compiler in schwa's to build: the bootstrap has
;; no use for it.
(define-definer (interruptible form)
  (schwa-error "(interruptible): the compiler that Chez runs makes no ~a"
               "module so; the compiler in schwa does (./build)"))

;; (shared-memory pages) says that the module's memory is shared between
;; threads, and may grow to that many pages of 64 KB: a shared memory
;; says its most as it is made. A library that is for threads says it,
;; and a module that holds the library is of that kind.
(define-definer (shared-memory form)
  (want-parts form 1 1 "(shared-memory pages)")
  (let ([pages (const-value-now (cadr form) "a memory's most pages")])
    (unless (and (exact? pages) (integer? pages) (> pages 0)
                 (<= pages 65536))
      (schwa-error "a memory is 1 to 65536 pages, not ~s" pages))
    (set! *shared-memory* (max pages (or *shared-memory* 0)))))

;; (static-assert test "message"), among a library's definitions as in a
;; function: the module isn't built, and the message says why, unless
;; the test holds.
(define-definer (static-assert form)
  (want-parts form 2 2 "(static-assert test \"message\")")
  (when (zero? (const-value-now (cadr form) "what static-assert tests"))
    (schwa-error "~a" (caddr form))))

;; (var name type init) defines a global that can be set. A global
;; vector's first value is written out, as (f32x4 1.0 2.0 3.0 4.0) or a
;; number for every lane; a reference begins as none if it has no init.
(define-definer (var form)
  (want-parts form 2 3 "(var name type init)")
  (let* ([type (resolve-type (caddr form))]
         [init (cdddr form)])
    (define (want-init)
      (when (null? init)
        (schwa-error "it is (var name type init)")))
    (raw-interface! '() type)
    (def! (cadr form)
          (make-gvar
           (cadr form) type
           (cond
             ;; a reference begins as none, or as what is made of
             ;; constants as the module is
             [(ref-type? type)
              (cond
                [(pair? init)
                 (or (global-init-wat (car init) type)
                     (schwa-error "~s is a reference: it begins as none, \
                                   or as what ref.func, struct.new, \
                                   array.new or ref.i31 makes of constants"
                                  (cadr form)))]
                [(nonnull? type)
                 (schwa-error "~s is a global, which begins as none \
                               unless it says its first value, and its \
                               type can't be none"
                              (cadr form))]
                [else 'null])]
             [(or (eq? type 'v128) (lanes-type? type))
              (want-init)
              ;; a number is in every lane; and a vector written out
              ;; has the global's lanes, as it would anywhere
              (let ([n (ex (car init) '() type)])
                (cond
                  [(lit? n) (lit->wat (lit-value n) type)]
                  [(and (pair? (node-wat n))
                        (eq? (car (node-wat n)) 'v128.const))
                   (co n type (cadr form))]
                  [else
                   (schwa-error "~s is a vector, whose first value is \
                                 written out"
                                (cadr form))]))]
             [else
              (want-init)
              ;; a string is placed if the global is ever used
              (let ([v (guard (c [(and (recoverable? c)
                                       (guard (c [(recoverable? c) #f])
                                         (global-init-wat (car init) type)))
                                  => (lambda (wat) wat)])
                         (const-value-or-later (car init)
                                               "a global's first value"))]
                    [name (cadr form)]
                    [lib *lib*]
                    [where *cur-where*])
                (cond
                  ;; and is held to the variable's type here: it is
                  ;; a place
                  [(string? v)
                   (unless (type-fits? (str-type) type)
                     (schwa-error "~a wants ~a, has ~a" name
                                  (type-label type)
                                  (type-label (str-type))))
                   (lambda () (intern-string! v))]
                  ;; what waits for memory is held to the type when it
                  ;; is worked out, as its library's code
                  [(procedure? v)
                   (lambda ()
                     (let ([v (v)])
                       (fluid-let ([*lib* lib] [*cur-fn* #f] [*code-lib* #f]
                                   [*cur-where* where] [*cur-forms* '()])
                         (first-value-fits! name type v))
                       v))]
                  [else
                   (unless (pair? v) (first-value-fits! name type v))
                   v]))])
           #t *lib* (next-seq!) #f #f))))

;; Returns a global's first value as WAT, where it isn't known as the
;; module is built but is made as the module is, of constants: the
;; host's globals that aren't set, and numbers, added, taken away and
;; multiplied; and a reference to a function, or to a struct, an array
;; or a small number made of those. Or #f, if it is anything else. A
;; mistake in the form is said as it is.
(define (global-init-wat form type)
  (define (constant? w)
    (and (pair? w)
         (case (car w)
           [(i32.const i64.const f32.const f64.const v128.const) #t]
           [(global.get)
            (let ([g (cadr w)])
              (and (gvar? g) (gvar-import g) (not (gvar-mutable? g))))]
           [(i32.add i32.sub i32.mul i64.add i64.sub i64.mul)
            (for-all constant? (cdr w))]
           [(ref.null ref.func) #t]
           ;; what an instruction names is no operand
           [(ref.i31 any.convert_extern extern.convert_any
             struct.new struct.new_default
             array.new array.new_default array.new_fixed)
            (for-all (lambda (x) (or (not (pair? x)) (constant? x)))
                     (cdr w))]
           [else #f])))
  (let ([n (ex form '() type)])
    (and (not (lit? n)) (not (str? n))
         (if (ref-type? type)
             (type-fits? (node-type n) type)
             (eq? (node-type n) type))
         (constant? (node-wat n))
         (node-wat n))))

;; (host-var name type "module" "field") names a global that the host
;; gives, a number that it chose as the module was made: it is read and
;; not set. (host-var name (mut type) ...) is one that both set, which
;; the host keeps as a global of its own.
(define-definer (host-var form)
  (unless (and (= (length form) 5) (symbol? (cadr form))
               (string? (cadddr form)) (string? (car (cddddr form))))
    (schwa-error "it is (host-var name type \"module\" \"field\")"))
  (let* ([t (caddr form)]
         [mut? (and (pair? t) (eq? (car t) 'mut) (pair? (cdr t)))]
         [type (resolve-type (if mut? (cadr t) t))]
         [names (cdddr form)])
    (raw-interface! '() type)
    (def! (cadr form)
          (make-gvar (cadr form) type #f mut? *lib* (next-seq!) #f
                     (cons (car names) (cadr names))))))

;; The function that runs as an instance of the module is made, before
;; the host calls anything: in a module of several threads, in each
;; thread's instance.
(define *start* #f)

;; (start function) has a function of no parameters and no result run
;; so.
(define-definer (start form)
  (let ([d (and (= (length form) 2) (symbol? (cadr form))
                (lookup (cadr form)))])
    (unless (and d (fn? d) (null? (fn-params d)) (not (fn-result d)))
      (schwa-error "a start is a function that takes nothing and returns \
                    nothing"))
    (when *start*
      (schwa-error "the module has a start already"))
    (set! *start* d)))

(define (def-const! name value)
  (def! name (make-konst name value *lib*)))

;; (const name value) names a number or a string that is known as the
;; module is built.
(define-definer (const form)
  (want-parts form 2 2
              (if (> (length form) 3)
                  "(const name value): its number is of the type that it \
                   is used as"
                  "(const name value)"))
  (let* ([k (make-konst (cadr form) #f *lib*)]
         ;; what is made of a place is a place: of a buffer or data
         [typed! (lambda ()
                   (when *const-type*
                     (hashtable-set! *konst-types* k *const-type*))
                   (when *const-held*
                     (hashtable-set! *konst-held* k *const-held*)))]
         [v (const-value-or-later (caddr form) "a constant")])
    (when (procedure? v) (hashtable-set! *lazy-konsts* k #t))
    (konst-value-set! k (if (procedure? v)
                            (lambda ()
                              (let ([v (v)])
                                (typed!)
                                v))
                            (begin (typed!) v)))
    (def! (cadr form) k)))

;; (alias name type) gives a type another name.
;; (consts from name ...) names whole numbers in a row: the first name
;; is `from`, and each after it one more. It is for kinds, which only
;; have to differ: none is written twice, and none is left out.
(define-definer (consts form)
  (want-parts form 1 #f "(consts from name ...)")
  (let ([from (const-value-now (cadr form) "where constants begin")])
    (unless (and (exact? from) (integer? from))
      (schwa-error "constants in a row are whole numbers, and they begin \
                    at ~s"
                   from))
    (let loop ([names (cddr form)] [n from])
      (unless (null? names)
        (def-const! (car names) n)
        (loop (cdr names) (+ n 1))))))

;; (export name ...), among a library's definitions, exports the names
;; as its header does: for a macro that writes definitions, which only
;; it can name. What a library gives is otherwise read in its header.
(define *more-exports* '())

(define-definer (export form)
  (when (and *lib* (lib-module? *lib*))
    (schwa-error "a module's top file exports nothing"))
  (for-each
   (lambda (name)
     (unless (symbol? name)
       (schwa-error "~a is not a name to export" (short-form name)))
     (set! *more-exports* (cons name *more-exports*)))
   (cdr form)))

(define-definer (handle form)
  (let ([linear? (and *lib* (lib-checked? *lib*)
                      (= (length form) 4)
                      (equal? (cadddr form) '(linear)))])
    (unless (and (or linear? (= (length form) 3)) (symbol? (cadr form))
                 (eq? (caddr form) 'i32))
      (schwa-error "S5004: expected (handle name i32)"))
    (def! (cadr form) (make-handledef (cadr form) *lib* linear?))))

(define-definer (alias form)
  (want-parts form 2 2 "(alias name type)")
  (def! (cadr form)
        (make-talias (cadr form) (resolve-type (caddr form)) *lib*)))

;; Validate the count before the product, as in the Wasm32 compiler.
(define (extent what each n)
  (unless (and (exact? n) (integer? n))
    (schwa-error "how many ~a holds is a whole number" what))
  (unless (> each 0)
    (schwa-error "~a needs a positive element size" what))
  (unless (<= 0 n (quotient #x7fffffff each))
    (schwa-error "~a holds none or more, and no more than memory has \
                  room for: this is ~a"
                 what (signed n 64)))
  (* n each))

;; Embedded layouts are already complete when their owner is defined.
;; Visit each one at most once, even when many fields share a layout.
;; A field of several contributes its element type, not its address.
(define (zeroable? of)
  (define done (make-eq-hashtable))
  (define (accept? of)
    (cond
      [(place? of) (place-maybe? of)]
      [(thing-layout of)
       => (lambda (layout)
            (or (hashtable-ref done layout #f)
                (and (not (sealed-tag layout))
                     (for-all (lambda (f) (accept? (place-of (field-place f))))
                              (hashtable-ref *layout-ops* layout '()))
                     (begin (hashtable-set! done layout #t) #t))))]
      [else (assq of word-sizes)]))
  (accept? of))

;; (buffer name type count) reserves zeroed memory at a fixed address,
;; for so many things of a type: (buffer shots shot 128). Its name is
;; the place of the first of them.
(define-definer (buffer form)
  (unless (and (= (length form) 4) (id? (cadr form)))
    (schwa-error "it is (buffer name type count)"))
  (let* ([type (place-thing (caddr form) #f)]
         [each (place-size type)]
         [n (const-value-now (cadddr form) "how many a buffer holds")]
         [size (extent "a buffer" each n)])
    (before-seal! (place-of type))
    (when (and *lib* (lib-checked? *lib*) (not (zeroable? (place-of type))))
      (schwa-error "S5002: buffer element requires construction"))
    (let ([k (make-konst (cadr form) #f *lib*)] [where *cur-where*])
      (konst-value-set!
       k (lambda ()
           (let* ([at (at-declaration where (static-alloc! size 16))]
                  [range (held-note! at size type (cadr form))])
             (hashtable-set! *konst-held* k range)
             at)))
      (hashtable-set! *konst-types* k type)
      (hashtable-set! *data-sizes* k size)
      (def! (cadr form) k))))

;; Refuses a number in data that is no whole number, or is past what its
;; place holds, from `least` up to `most`.
(define (data-fits! v what place least most)
  (unless (and (exact? v) (integer? v))
    (schwa-error "~a is a whole number" what))
  (unless (and (>= v least) (<= v most))
    (schwa-error "~a doesn't fit ~a" v place)))

;; A value's type in data -> its size, and how it is written.
(define data-kinds
  (list
   (cons* 'u8 1
          (lambda (bv i v)
            (data-fits! v "a byte" "a u8" 0 255)
            (bytevector-u8-set! bv i v)))
   (cons* 'i8 1
          (lambda (bv i v)
            (data-fits! v "an i8" "an i8" -128 127)
            (bytevector-s8-set! bv i v)))
   (cons* 'u16 2
          (lambda (bv i v)
            (data-fits! v "a u16" "a u16" 0 65535)
            (bytevector-u16-set! bv i v 'little)))
   (cons* 'i16 2
          (lambda (bv i v)
            (data-fits! v "an i16" "an i16" -32768 32767)
            (bytevector-s16-set! bv i v 'little)))
   (cons* 'i32 4
          (lambda (bv i v)
            (data-fits! v "an i32" "an i32" -2147483648 4294967295)
            (bytevector-u32-set! bv i (mod v (expt 2 32)) 'little)))
   (cons* 'i64 8
          (lambda (bv i v)
            (data-fits! v "an i64" "an i64" (- (expt 2 63))
                        (- (expt 2 64) 1))
            (bytevector-u64-set! bv i (mod v (expt 2 64)) 'little)))
   (cons* 'f32 4
          (lambda (bv i v)
            (bytevector-ieee-single-set! bv i (float-out v) 'little)))
   (cons* 'f64 8
          (lambda (bv i v)
            (bytevector-ieee-double-set! bv i (float-out v) 'little)))))

;; (struct name [field type] ...) defines a struct that the collector
;; keeps: a type, which a variable of it is a reference to one of, or
;; none. (name.field s) reads a field and is a place for set!, as a
;; layout's is. A field's type is a number's, a vector's or a
;; reference's, another struct's or an array's among them; or i8, u8,
;; i16 or u16, which are read as an i32; and (const type) is a field
;; that is given as the struct is made, and not set.
;;
;; (struct name (sub other) [field type] ...) is a struct that is a kind
;; of another: it has the other's fields and then its own, and stands
;; wherever the other is wanted.
(define-definer (struct form)
  (want-parts form 1 #f "(struct name [field type] ...)")
  (let* ([name (cadr form)]
         [kind-of (and (pair? (cddr form)) (pair? (caddr form))
                       (eq? (car (caddr form)) 'sub)
                       (caddr form))]
         [parent (and kind-of
                      (let ([p (and (= (length kind-of) 2)
                                    (symbol? (cadr kind-of))
                                    (lookup (cadr kind-of)))])
                        (unless (and p (structdef? p))
                          (schwa-error "~a is not (sub struct)"
                                       (short-form kind-of)))
                        p))]
         [fields (if kind-of (cdddr form) (cddr form))]
         ;; the names of the fields before its own
         [before (let up ([p parent])
                   (if p
                       (append (up (structdef-parent p))
                               (map car (if (structdef-ready? p)
                                            (list-tail
                                             (structdef-fields p)
                                             (length (up (structdef-parent
                                                          p))))
                                            (structdef-fields p))))
                       '()))])
    (for-each
     (lambda (f)
       (unless (and (list? f) (= (length f) 2) (symbol? (car f)))
         (schwa-error "a field is [name type], not ~s" f)))
     fields)
    (let* ([all (append before (map car fields))]
           [names (map (lambda (f) (sym name "." f)) all)]
           [d (make-structdef name fields #f names *lib* (next-seq!) #f
                              parent *cur-where*)])
      (def! name d)
      (let loop ([names names] [i 0])
        (unless (null? names)
          (let ([who (car names)])
            (def! who
                  (struct-field!
                   who
                   (lambda (s)
                     (let ([f (list-ref (struct-fields d) i)])
                       (ref! d)
                       (make-node `(,(sym "struct.get" (cadddr f)) ,d ,i
                                    ,(co s d who))
                                  (caddr f))))
                   (lambda (s v)
                     (let ([f (list-ref (struct-fields d) i)])
                       (unless (list-ref f 4)
                         (schwa-error "~s is given as its struct is made, \
                                       and not set"
                                      who))
                       (ref! d)
                       (make-node `(struct.set ,d ,i ,(co s d who)
                                               ,(co v (caddr f) who))
                                  'void))))))
          (loop (cdr names) (+ i 1)))))))

;; Returns the word that reads and sets a struct's field.
(define (struct-field! who get set)
  (let ([op (make-op who get set *lib*)])
    (hashtable-set! *struct-fields* op #t)
    op))

;; (array name type) defines an array that the collector keeps, of
;; elements of a type: a type as a struct is, of which one is made of
;; whatever length is asked for.
(define-definer (array form)
  (want-parts form 2 2 "(array name type)")
  (def! (cadr form)
        (make-arraydef (cadr form) (caddr form) #f *lib* (next-seq!) #f
                       *cur-where*)))

;; (memory name pages most) defines a memory besides the module's own:
;; so many pages of 64 KB as the module starts, all zero, and the most
;; it may grow to, if it says. (memory name i64 pages most) is one whose
;; addresses are i64, which can be bigger than an i32 can address. Each
;; instance of the module has the memory to itself: in a module of
;; several threads, a thread has its own.
;;
;; Not every engine has more than one memory, nor addresses that are
;; i64: a module that holds either runs only where they are. The stack's
;; own libraries keep to the module's own memory.
(define-definer (memory form)
  (want-parts form 2 #f "(memory name pages most)")
  (let* ([rest (cddr form)]
         [wide? (eq? (car rest) 'i64)]
         [rest (if (memq (car rest) '(i32 i64)) (cdr rest) rest)]
         [sizes (map (lambda (x) (const-value-now x "a memory's pages"))
                     rest)])
    (unless (and (<= 1 (length sizes) 2)
                 (for-all (lambda (n) (and (exact? n) (integer? n) (>= n 0)))
                          sizes))
      (schwa-error "it is (memory name pages most)"))
    (def! (cadr form)
          (make-memdef (cadr form) wide? (car sizes)
                       (and (pair? (cdr sizes)) (cadr sizes))
                       *lib* (next-seq!) #f #f))))

;; Whether the module's own memory is one that the host gives.
(define *host-memory* #f)

;; (host-memory) says that the module's own memory is one that the host
;; gives it, as "host" "memory", and not one that it makes: the host can
;; then give one memory to several modules.
;;
;; (host-memory name pages most "module" "field") is another memory, the
;; host's, used as (memory name ...) is. What a host gives comes before
;; what a module makes, and the module's own memory is the first: so its
;; own is then the host's too.
(define-definer (host-memory form)
  (if (null? (cdr form))
      (set! *host-memory* #t)
      (let*-values ([(shape)
                     "(host-memory name pages most \"m\" \"f\")"]
                    [(form names) (host-names form shape)])
        (unless (>= (length form) 3) (schwa-error "it is ~a" shape))
        (let* ([rest (cddr form)]
               [wide? (eq? (car rest) 'i64)]
               [rest (if (memq (car rest) '(i32 i64)) (cdr rest) rest)]
               [sizes (map (lambda (x)
                             (const-value-now x "a memory's pages"))
                           rest)])
          (unless (and (<= 1 (length sizes) 2)
                       (for-all (lambda (n)
                                  (and (exact? n) (integer? n) (>= n 0)))
                                sizes))
            (schwa-error "it is ~a" shape))
          (def! (cadr form)
                (make-memdef (cadr form) wide? (car sizes)
                             (and (pair? (cdr sizes)) (cadr sizes))
                             *lib* (next-seq!) #f names))))))

;; What data of places holds: the place's type, where the data's type
;; is one written out, (@ type) or (@? type), in the module's own
;; memory; or #f.
(define (data-held type)
  (and (place-form? type)
       (let ([t (place-type-of type)])
         (and (not (place-memory t)) t))))

;; The layout that data is of, (data names layout (value ...) ...); or #f.
(define (data-layout type)
  (and (id? type) (not (assq type data-kinds))
       (let ([d (lookup type)])
         (and d (layout-def? d)
              (begin
                (when (pair? (layout-params d)) (takes-types d))
                d)))))

;; How data of a type is written, one of data-kinds: a number's, or an
;; address's where the data is of places.
(define (data-kind type)
  (or (and (data-held type) (assq 'i32 data-kinds))
      (and (symbol? type) (assq type data-kinds))
      (schwa-error "data is of u8, i8, u16, i16, i32, i64, f32 or f64, of \
                    (@ type), or of a layout")))

;; A value of data that holds places of a type, as the address that it
;; is: a string, none, or a place that is known as the module is built.
;; A number is none of them. `x` was just worked out,
;; and *const-type* is of it. Where memory may not be placed yet a
;; string is only looked at, as the values after it are to be.
(define (held-value x held placed?)
  (define (wants has)
    (unless (type-fits? has held)
      (schwa-error "data wants ~a, has ~a" (type-label held)
                   (type-label has))))
  (cond
    [(string? x)
     (wants (str-type))
     (if placed? (intern-string! x) 0)]
    [(eq? *const-type* 'none) (lit-node->wat (node-none) held) 0]
    [*const-type* (wants *const-type*) x]
    [else (lit->wat x held) x]))

;; Writes a value of data, which is no place, where it is to be: `kind`
;; is one of data-kinds.
(define (data-number! form kind bv at placed?)
  (let ([x (const-value form "data")])
    (raw-interface! '() *const-type*)
    ((cddr kind) bv at
     (cond
       [(not (string? x)) x]
       [(not (eq? (car kind) 'i32))
        (schwa-error "a string in data is its address, an i32")]
       [placed? (intern-string! x)]
       [else (raise later)]))))

;; Writes one thing of a record, which is of a field of the type that
;; `gives` is a place of: a record in it, a place or a number. Returns
;; whether it holds an address.
(define (data-thing! form gives who bv at placed? depth)
  (expansion-charge! 3 1)
  (let ([of (place-of gives)])
    (cond
      [(applied? of)
       (schwa-error "~a is of a layout that takes types, and data has no \
                     record of one"
                    who)]
      [(layout-def? of) (data-record! form of bv at placed? (+ depth 1))]
      [(place? of)
       (bytevector-u32-set! bv at
                            (mod (held-value (const-value form "data") of
                                             placed?)
                                 (expt 2 32))
                            'little)
       #t]
      [(not (assq of data-kinds))
       (schwa-error "~a is a vector, and data has none" who)]
      [else (data-number! form (assq of data-kinds) bv at placed?) #f])))

;; Writes a record of data, a list of what each of its fields holds, in
;; the layout's order; what a field of several holds is a list too.
;; Returns whether it holds an address.
(define (data-record! form l bv at placed? depth)
  (when (> depth 200) (limit-hit "row depth" 200))
  (when (sealed-tag l) (row-error l "expected row"))
  (let* ([ops (reverse (hashtable-ref *layout-ops* l '()))]
         [count (length ops)])
    ;; one that is short of a value, or has one more, is where that is
    (fluid-let ([*cur-forms* (if (and (pair? form) (list? form))
                                 (cons form *cur-forms*)
                                 *cur-forms*)])
      (unless (and (list? form) (= (length form) count))
        (schwa-error "a record of ~a in data is a list of its ~a ~a~a"
                     (layout-def-name l) count
                     (if (= count 1) "field" "fields, in their order")
                     (if (and (pair? form) (list? form))
                         ""
                         (string-append ", and not " (short-form form)))))
      (let each ([ops ops] [values form] [address? #f])
        (if (null? ops)
            address?
            (let* ([op (car ops)]
                   [who (op-name op)]
                   [to (+ at (hashtable-ref *field-offsets* op 0))]
                   [gives (cdr (hashtable-ref *field-places* op #f))]
                   [several (hashtable-ref *field-counts* op #f)]
                   [value (car values)]
                   [here?
                    (if (not several)
                        (data-thing! value gives who bv to placed? depth)
                        (begin
                          (unless (and (list? value)
                                       (= (length value) several))
                            (schwa-error "~a in data is a list of ~a: ~a"
                                         who several (short-form value)))
                          (let next ([value value] [to to] [here? #f])
                            (if (null? value)
                                here?
                                (let ([one? (data-thing! (car value) gives
                                                         who bv to placed?
                                                         depth)])
                                  (next (cdr value) (+ to (place-size gives))
                                        (or one? here?)))))))])
              (each (cdr ops) (cdr values) (or here? address?))))))))

;; Returns the bytes of (word name type value ...): the values one
;; after another, each as its type has it.
;; A value that is a string is its address, in data that is in memory:
;; `placed?` says that memory may be placed now, and else such data is
;; refused by raising `later`.
(define (data-bytes form placed?)
  (cond
    [(data-layout (caddr form))
     => (lambda (l)
          (let* ([size (layout-def-size l)]
                 [bytes (* size (length (cdddr form)))]
                 [bv (begin
                       (when (> bytes #x7fffffff)
                         (schwa-error "data is too large"))
                       (make-bytevector bytes 0))])
            (let each ([values (cdddr form)] [at 0] [address? #f])
              (if (null? values)
                  ;; an address waits for memory
                  (when (and address? (not placed?)) (raise later))
                  (let ([here? (data-record! (car values) l bv at placed? 0)])
                    (each (cdr values) (+ at size) (or here? address?)))))
            bv))]
    [else (data-values form placed?)]))

;; The same of data whose values are numbers or places.
(define (data-values form placed?)
  (let* ([kind (data-kind (caddr form))]
         [held (data-held (caddr form))]
         [size (cadr kind)]
         [values (map (lambda (v)
                        (let ([x (const-value v "data")])
                          (raw-interface! '() *const-type*)
                          (cond
                            [held (held-value x held placed?)]
                            [(not (string? x)) x]
                            [(not (eq? (car kind) 'i32))
                             (schwa-error "a string in data is its \
                                           address, an i32")]
                            [placed? (intern-string! x)]
                            [else (raise later)])))
                      (cdddr form))]
         [bv (make-bytevector (* size (length values)))])
    ;; data of places is of addresses, which wait for memory
    (when (and held (not placed?)) (raise later))
    (let loop ([values values] [i 0])
      (unless (null? values)
        ((cddr kind) bv i (car values))
        (loop (cdr values) (+ i size))))
    bv))

;; The type of the place that data of a type is: of the first of its
;; values; or #f of a type that data has none of.
(define (data-place type)
  (let ([held (data-held type)])
    (cond [held (at-type held #f)]
          [(and (symbol? type) (assq type word-sizes)) (at-type type #f)]
          [(data-layout type) => (lambda (l) (at-type l #f))]
          [else #f])))

(define (row-error layout message . args)
  (schwa-error "S5001: ~a: ~a" (layout-def-name layout)
               (apply format message args)))

;; Resolve a constructor against the declared layout, including fields
;; of its base. The consumer gets each initializer once in source order.
(define (check-fields! layout fields visit)
  (define prefix (layout-def-name layout))
  (define ops (reverse (hashtable-ref *layout-ops* layout '())))
  (define names (make-eq-hashtable))
  (for-each (lambda (f) (hashtable-set! names (op-name f) f)) ops)
  (for-each
   (lambda (pair)
     (expansion-charge! 3 1)
     (unless (and (list? pair) (= (length pair) 2) (symbol? (car pair)))
       (row-error layout "expected [field value]"))
     (let* ([name (car pair)]
            [who (sym prefix "." name)]
            [f (hashtable-ref names who 'unknown)])
       (when (eq? f 'unknown) (row-error layout "unknown field ~a" name))
       (unless f (row-error layout "duplicate field ~a" name))
       (when (tag-field? f) (row-error layout "private tag field ~a" name))
       (hashtable-set! names who #f)
       (visit f name (cadr pair))))
   fields)
  (for-each
   (lambda (f)
     (when (hashtable-ref names (op-name f) #f)
       (let ([name (symbol->string (op-name f))]
             [skip (+ 1 (string-length (symbol->string prefix)))])
         (if (tag-field? f)
             (visit f (op-name f) (car (kind-numbers layout)))
             (row-error layout "missing field ~a"
                        (substring name skip (string-length name)))))))
   ops))

;; Check every row now, even when no code will use it. Numeric fields
;; share scalar data's writers. Only addresses wait for placement.
(define (row-data layout rows)
  (define size (layout-def-size layout))
  (define bytes (* size (length rows)))
  (define writes '())
  (define (add! pos value) (set! writes (cons (cons pos value) writes)))
  (define checked? (and *lib* (lib-checked? *lib*)))
  (define (plan-row! at layout row depth)
    (when (> depth 200) (limit-hit "row depth" 200))
    (unless (and (pair? row) (list? row) (eq? (car row) 'row))
      (row-error layout "expected row"))
    (when (and (sum-of layout) (sealed-tag layout))
      (row-error layout "cannot construct a sealed base"))
    (check-fields!
     layout (cdr row)
     (lambda (f name x)
       (define (invalid) (row-error layout "invalid field ~a" name))
       (define (unsupported) (row-error layout "unsupported field ~a" name))
       (let ([of (place-of (field-place f))]
             [pos (+ at (hashtable-ref *field-offsets* f 0))])
         (cond
           [(cdr (hashtable-ref *field-makers* f #f)) (unsupported)]
           [(layout-def? of) (plan-row! pos of x (+ depth 1))]
           [(place? of)
            (let ([d (and (symbol? x) (lookup x))])
              (cond
                [(and (eq? x 'none) (not d) (place-maybe? of)) (void)]
                [(and (konst? d)
                      (> (hashtable-ref *data-sizes* d 0) 0)
                      (eq? (hashtable-ref *konst-types* d #f)
                           (place-sure of)))
                 (add! pos d)]
                [else (invalid)]))]
           [(assq (if (nominal? of) 'i32 of) data-kinds)
            => (lambda (kind)
                 (guard (c [(or (eq? c later) (recoverable? c)) (invalid)])
                   (fluid-let ([*static-test* (and checked? 'row)])
                     (let ([v (const-value x "data")]
                           [word (make-bytevector (cadr kind))])
                       (unless (and (eq? (and (nominal? of) of) *const-type*)
                                    (not (string? v)))
                         (invalid))
                       ((cddr kind) word 0 v)
                       (add! pos word)))))]
           [else (unsupported)])))))
  (before-seal! layout)
  (when (or (zero? size) (pair? (layout-params layout)))
    (row-error layout "expected a fixed layout"))
  (when (> bytes #x7fffffff) (row-error layout "rows are too large"))
  (let loop ([rows rows] [at 0])
    (unless (null? rows)
      (plan-row! at layout (car rows) 0)
      (loop (cdr rows) (+ at size))))
  ;; Never allocate space for an unsupported field, e.g. a long array.
  (let ([plan (reverse writes)])
    (lambda ()
      (let ([bv (make-bytevector bytes 0)])
        (for-each
         (lambda (write)
           (let ([pos (car write)] [v (cdr write)])
             (if (bytevector? v)
                 (bytevector-copy! v 0 bv pos (bytevector-length v))
                 (bytevector-u32-set! bv pos (konst-number v) 'little))))
         plan)
        bv))))

;; (data name type value ...) places the values in memory, one after
;; another, each as its type (u8, i8, u16, i16, i32, i64, f32 or f64)
;; has it, a record as a list of what its fields hold; name is
;; their address. Data of a place's type, (data names (@ str) "one"
;; "two"), is the addresses of what its values are: strings, none where
;; the type may be, and places that are known as the module is built.
;; A constant that is data's or a buffer's place -> its bytes.
(define *data-sizes* (make-eq-hashtable))

(define-definer (data form)
  (want-parts form 2 #f "(data name type value ...)")
  ;; a row of numbers, whose type was written as the place of one
  (let ([type (caddr form)] [values (cdddr form)])
    (when (and (pair? values) (pair? type) (list? type)
               (named? (car type) '@) (= (length type) 2)
               (memq (cadr type) '(u8 i8 u16 i16 i32 i64 f32 f64))
               (number? (car values)) (not (eqv? (car values) 0)))
      (schwa-error "a number written out is no place: numbers in a row are \
                    (data ~a ~a ...)"
                   (short-form (cadr form)) (short-form (cadr type)))))
  ;; data that holds a string's address, or anything else that waits
  ;; for memory, is worked out when it is placed itself: read then in
  ;; the library and at the place where the data is, as a constant is,
  ;; whoever names it first
  (let* ([layout (layout-named (caddr form))]
         [values (cdddr form)]
         ;; Checked records use named fields. Ordinary data also accepts
         ;; positional records. Choose the format once for the whole table.
         [rows (and layout
                    (or (and *lib* (lib-checked? *lib*)) (sealed-tag layout)
                        (null? values) (clause? (car values) 'row))
                    (row-data layout values))]
         [bv (and (not rows)
                  (guard (c [(eq? c later) #f]) (data-bytes form #f)))]
         [lib *lib*]
         [where *cur-where*]
         [type (if layout (at-type layout #f) (data-place (caddr form)))]
         [k (make-konst (cadr form) #f *lib*)]
         ;; data that says what it holds is noted where it is placed
         [noted (lambda (bv)
                  (let ([at (at-declaration where (static-data! bv 16))])
                    (when type
                      (let ([range (held-note! at (bytevector-length bv)
                                               type (cadr form))])
                        (hashtable-set! *konst-held* k range)))
                    at))])
    (konst-value-set!
     k (cond
          [rows (lambda () (noted (rows)))]
          [bv (lambda () (noted bv))]
          [else
           (lambda ()
             (let ([bv (fluid-let ([*lib* lib]
                                   [*cur-fn* #f]
                                   [*code-lib* #f]
                                   [*cur-where* where]
                                   [*cur-forms* '()]
                                   [*own-forms* #f]
                                   [*local-names* #f])
                         (data-bytes form #t))])
               (noted bv)))]))
    (def! (cadr form) k)
    (let ([size (if layout (layout-def-size layout)
                    (cadr (data-kind (caddr form))))])
      (hashtable-set! *data-sizes* k (* size (length (cdddr form)))))
    ;; its name is the place of the first of them
    (when type (hashtable-set! *konst-types* k type))))

;; (data-aside name type value ...) is the same values kept aside: in no
;; memory until (memory.init name to from n) puts them there, as often
;; as it likes. (size-of name) is how many bytes they are.
(define-definer (data-aside form)
  (want-parts form 2 #f "(data-aside name type value ...)")
  (def! (cadr form)
        (make-aside (cadr form)
                    (guard (c [(eq? c later)
                               (schwa-error "data kept aside is in no \
                                             memory, and can't hold an \
                                             address in it")])
                      (data-bytes form #f))
                    *lib* (next-seq!) #f)))

;; (string-file name "file") names a file's text, as a string that is
;; known as the module is built. The file is beside the library's own.
(define-definer (string-file form)
  (want-parts form 2 2 "(string-file name \"file\")")
  (unless (and (symbol? (cadr form)) (string? (caddr form)))
    (schwa-error "it is (string-file name \"file\")"))
  (let ([path (string-append (path-parent (lib-path *lib*)) "/"
                             (caddr form))])
    (unless (file-exists? path)
      (schwa-error "there is no file ~a" path))
    (def-const! (cadr form) (read-file path))))

;; (macro (name pattern ...) template ...) defines a macro of one rule;
;; (macro name [(name pattern ...) template ...] ...) one of several.
(define-definer (macro form)
  (want-parts form 2 #f "(macro (name part ...) template ...)")
  ;; a use of it among the definitions would be the word, and not the
  ;; macro
  (let ([name (if (pair? (cadr form)) (caadr form) (cadr form))])
    (when (hashtable-ref *definers* name #f)
      (schwa-error "~s is a word that defines, and no macro can have its \
                    name"
                   name)))
  ;; a name is one part of a pattern: of two, which would a template
  ;; mean
  (for-each
   (lambda (rule)
     (when (and (pair? rule) (pair? (car rule)))
       (let each ([vars (pattern-vars (cdar rule))])
         (when (pair? vars)
           (when (memq (car vars) (cdr vars))
             (schwa-error "a macro's pattern names ~a twice" (car vars)))
           (each (cdr vars))))))
   (if (pair? (cadr form)) (list (cdr form)) (cddr form)))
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

;; A name is exposed once: the host asks for a thing by it, and an
;; engine takes no module that gives two things one name. "memory" is
;; the module's own memory, which every module gives.
(define (expose! string name)
  (let ([d (lookup name)])
    (unless d
      (let ([help (meant name wants-given '())])
        (schwa-error "the export ~s names ~a, which is not defined here~a"
                     string (id-name name)
                     (if (string=? help "")
                         ": is the library that defines it imported?"
                         help))))
    (unless (or (fn? d) (tagdef? d) (memdef? d) (gvar? d) (tabledef? d))
      (schwa-error "the export ~s names nothing that the host can be \
                    given: a function, a global, a table, a memory or a \
                    tag"
                   string))
    (not-for-any! d "the host is not given it")
    (when (fn? d) (raw-function! d))
    (when (equal? string "memory")
      (schwa-error "\"memory\" is the module's own memory, and nothing \
                    else is exposed by that name"))
    (when (assoc string *exports*)
      (schwa-error "~s is exposed twice" string))
    (set! *exports* (cons (cons string d) *exports*))))

(define-definer (expose form)
  (want-parts form 2 2 "(expose \"name\" function)")
  (expose! (cadr form) (caddr form)))

;; The globals that a failed check leaves the numbers it compared in,
;; as the module has them to give from its first test on (check).
(define (check-globals!)
  (unless (assoc "check:type" *exports*)
    (for-each (lambda (name type)
                ((hashtable-ref *definers* 'var #f) `(var ,name ,type 0))
                (expose! (symbol->string name) name))
              '(check:a check:b check:type) '(i64 i64 i32))))

;; (test name form ...) defines a function that the module exports as
;; "test:name". It returns 0 if every check in it holds, or else what
;; the first that doesn't says (check).
(define (want-test-name form)
  (unless (symbol? (cadr form))
    (schwa-error "it is (test name form ...)~a"
                 (if (string? (cadr form))
                     ", and its name is a symbol, no string"
                     ""))))

(define-definer (test form)
  (want-parts form 1 #f "(test name form ...)")
  (want-test-name form)
  (check-globals!)
  (let ([f (sym "test:" (cadr form))])
    (def-func! f '() (append '(-> i32) (cddr form) '(0)))
    (expose! (symbol->string f) f)))

;; (test-trap name form ...) defines a test that passes by trapping: the
;; module exports it as "trap:name", and it must not return.
(define-definer (test-trap form)
  (want-parts form 1 #f "(test name form ...)")
  (want-test-name form)
  (check-globals!)
  (let ([f (sym "trap:" (cadr form))])
    (def-func! f '() (cddr form))
    (expose! (symbol->string f) f)))

;;; -- layouts

;; A field's type -> #(size value-type load store).
(define field-kinds
  `((i32 4 i32 i32.load i32.store) (i64 8 i64 i64.load i64.store)
    (f32 4 f32 f32.load f32.store) (f64 8 f64 f64.load f64.store)
    (u8 1 i32 i32.load8_u i32.store8) (i8 1 i32 i32.load8_s i32.store8)
    (u16 2 i32 i32.load16_u i32.store16)
    (i16 2 i32 i32.load16_s i32.store16)
    (v128 16 v128 v128.load v128.store)
    ,@(map (lambda (t) (list t 16 t 'v128.load 'v128.store)) lanes-types)))

;; Returns the word that a field's type is said by: its own, or the one
;; that a name a library gave a type stands for.
(define (field-word type)
  (let ([d (and (symbol? type) (guard (c [#t #f]) (lookup type)))])
    (or (nominal-def d) (if (talias? d) (talias-type d) type))))

(define (memarg-offset n)
  (if (zero? n) '() (list (sym "offset=" n))))

;; Returns the address that a field's word is given, as WAT: a place
;; that it is given is of the layout's record.
(define (record-at p self who)
  (let* ([p (proved (placed p) who)]
         [t (node-type p)])
    (cond
      [(or (and (place? t)
                (not (layout-begins? (thing-layout (place-of t)) self)))
           (memq t '(lit i32)))
       (schwa-error "~a is of a record of ~a, and is given ~a" who
                    (layout-def-name self) (type-label t))]
      [(place? t)
       (when (place-maybe? t) (not-for-place who t))
       (holds-there! who p)
       (place-address p who)]
      [else (co p 'i32 who)])))

;; Returns the memory that a node's place is in, or #f: of what is no
;; place, and of one in the module's own.
(define (place-memory-of p)
  (let ([t (node-type p)])
    (and (place? t) (place-memory t))))

;; Returns the node of the place that is `at` bytes on from a place in
;; another memory, m: a place there of what `gives` is of, kept as a
;; word's number where it is of whole words in a shader's, and else as
;; a byte's.
(define (place-in p m at gives)
  (let ([gives (at-in gives m)]
        [from (as-address p)])
    (as-place
     (cond
       [(place-words? gives) (add2 from (whole (quotient at 4)))]
       [(place-words? (node-type p))
        (add2 (shift 'shl bitwise-arithmetic-shift-left 'shl from
                     (whole 2))
              (whole at))]
       [else (add2 from (whole at))])
     gives)))

;;; A field of a record in a record is read by the outermost record's
;;; address, with the distances of the records in it in the field's
;;; offset: one load or store. Each record in a record has here, by its
;;; node, the WAT that leaves the outermost one's address and how far in
;;; it is; but not in a shader's memory. What else takes the node takes
;;; its own WAT, which works the address out.
(define *parts* (make-weak-eq-hashtable))

;; A place of a buffer's or data's thing by a count that is worked out
;; as the code runs, `place`, of the place `a` that is known as the
;; module is built, its address `from`: `to` adds that and the count's
;; bytes, the operand that is not the number (`first?` says whether the
;; number is the first). Where `a` is the buffer's first, what reads or
;; writes there goes by the count's bytes alone, with the address in its
;; offset (offset-base, and a field's *parts*): an instruction less, in
;; a byte or three less. Memory adds those two without going round 32
;; bits, as a sum does: so a count below 0, which is before the buffer,
;; is past what memory has and stops the module. Not in another memory.
;; (by-offset! in schwa/expand.schwa)
(define (by-offset! place to from a first?)
  ;; A checked inline place is an immutable slice base. Use its
  ;; constant address for this offset. A folded sum remains guarded
  ;; by the slice check, even one past the caller's buffer.
  (let ([x (node-wat from)])
    (when (and (pair? x) (eq? (car x) 'i32.const) (number-name x)
               *code-lib* (lib-checked? *code-lib*))
      (stays! place)
      (set! from (make-node (mod (cadr x) (expt 2 32)) 'lit))))
  (let ([w (node-wat to)]
        [held (and (lit? from) (not (lit? to))
                   (or (held-origin a)
                       (held-of (lit-value from) (node-type a))))])
    (when (and held (pair? w) (eq? (car w) 'i32.add) (= (length w) 3)
               (not (place-memory (node-type place)))
               (= (lit-value from) (vector-ref held 0)))
      (let ([number (if first? (cadr w) (caddr w))])
        (when (and (pair? number) (eq? (car number) 'i32.const)
                   (= (mod (cadr number) (expt 2 32)) (lit-value from)))
          (hashtable-set! *parts* place
                          (cons (if first? (caddr w) (cadr w))
                                (lit-value from))))))))

;; Of a place that an instruction which goes to memory m reads or writes
;; by, with `offset` in its offset already: the WAT that the instruction
;; is to go by and how far, of a place that by-offset! made; or #f, of
;; any other, or where the offset would be 2^32 or more.
(define (offset-base at m offset)
  (let ([part (hashtable-ref *parts* at #f)])
    (and part (not m) (< (+ offset (cdr part)) (expt 2 32)) part)))

;; The number of an offset=n.
(define (offset-value x)
  (let ([s (symbol->string x)])
    (string->number (substring s 7 (string-length s)))))

;; The offset that memargs, as written, say: the last offset=n's.
(define (memargs-offset memargs)
  (fold-left (lambda (o x) (if (offset? x) (offset-value x) o)) 0 memargs))

;; Memargs as written, with `far` more in the offset: as they are where
;; far is 0.
(define (offset-more memargs far)
  (if (zero? far)
      memargs
      (append (memarg-offset (+ (memargs-offset memargs) far))
              (filter (lambda (x) (not (offset? x))) memargs))))

;; Returns what a field of `size` bytes, `offset` into the record, is
;; read or written by: the memory, the offset and the record's address.
;; A field of a record that is known as the module is built is held to
;; the buffer that the record's place was made of, all its bytes.
(define (record-field-args p self who offset size)
  (let* ([memory (memory-operand p)]
         [address (record-at p self who)]
         [part (hashtable-ref *parts* p #f)])
    (when (held-origin p)
      (let ([start (as-address p)])
        (when (lit? start)
          (within-held! who p (lit-value start)
                        (+ (lit-value start) offset size) (node-type p)))))
    (if part
        `(,@memory ,@(memarg-offset (+ (cdr part) offset)) ,(car part))
        `(,@memory ,@(memarg-offset offset) ,address))))

;; How far into a record something is, as what is added to the record's
;; address: a number that is known for that, for the record is all in
;; memory, and so is its address (part-borrows?).
(define *distances* (make-weak-eq-hashtable))
(define (distance far)
  (let ([w `(i32.const ,far)])
    (hashtable-set! *distances* w #t)
    w))

;; Returns the node of where a part of a record is, `at` bytes into it:
;; a record in it, bytes, or several of a thing. Of a record in another
;; memory it is a place in that memory, and of one in the module's own
;; a place there.
(define (part-place p self who at gives)
  (let* ([p (placed p)]
         [t (node-type p)]
         [m (place-memory-of p)]
         [address (record-at p self who)]
         [outer (hashtable-ref *parts* p #f)]
         [part
          (if m
              (place-in p m at gives)
              (let ([from (if (place? t) (as-address p) p)])
                (if (lit? from)
                    ;; of a record whose place is known as the module is
                    ;; built, a buffer's name, the part's place is known
                    ;; too: one number
                    (let ([sum (add2 from (make-node at 'lit))])
                      (as-place sum gives))
                    ;; the outermost record's address, and the distance
                    (let ([address (if outer (car outer) address)]
                          [at (if outer (+ (cdr outer) at) at)])
                      (make-node (if (zero? at)
                                     address
                                     `(i32.add ,address ,(distance at)))
                                 gives)))))])
    ;; a record in a record, which a field of it is read through
    (when (and (thing-layout (place-of gives))
               (not (and m (hashtable-ref *shader-memories* m #f))))
      (hashtable-set! *parts* part
                      (if outer
                          (cons (car outer) (+ (cdr outer) at))
                          (cons address at))))
    ;; the buffer that the record's place was made of
    (with-held-origin part (held-origin p))))

;; (layout name [field type] ...) describes a record in memory:
;; (name.field place) reads a field and is a place for set!, and
;; (size-of name) is the record's size in bytes. [field type n] is room
;; for n of a type, and its word is the place of the first. A field
;; whose type is a layout, one defined before, is room for a record of
;; it, at a multiple of what its biggest field is at: its word is the
;; record's place, which that layout's fields then take.
;; What a field gives, of the record that it is read of: where the
;; layout takes types, with those that the record's place says.
(define (field-gives p self type)
  (if (null? (layout-params self))
      type
      (let* ([t (node-type p)]
             [of (and (place? t) (place-of t))]
             [env (if (and (applied? of) (eq? (applied-layout of) self))
                      (map cons (layout-params self) (applied-args of))
                      '())])
        (set! *any-missed* #f)
        (let ([given (subst-type type env)])
          (if *any-missed* 'i32 given)))))

;; The same of a part of a record, which is a place always: as it was
;; written, where the record's place says no types.
(define (part-gives p self type)
  (let ([given (field-gives p self type)])
    (if (eq? given 'i32) type given)))

(define (def-layout! name base fields . params)
  ;; the layout's definition, which is its own from the first: a field
  ;; of it may be a place of its record, and a field's word holds a
  ;; place that it is given to it
  (define promised (promised-layout name #t))
  (define self
    ;; the layout that a field promised by this name, if one did
    (or promised
        (make-layout-def name '() 0 *lib* 1)))
  (unless (null? params) (hashtable-set! *layout-params* self params))
  (when base
    (when (and (family-of base) (sealed-tag base))
      (schwa-error "S5003: invalid sealed family"))
    ;; a family is closed by its sum: what begins as it does is one of
    ;; the kinds that it says
    (when (and (sum-of base)
               (not (and *session-defs* (lib-checked? *lib*))))
      (schwa-error "~a is one of the layouts that its sum-layout says, \
                    and ~a is none of them"
                   (layout-def-name base) name))
    (hashtable-set! *layout-base* self base)
    (hashtable-set! *layout-subs* base
                    (cons self (hashtable-ref *layout-subs* base '()))))
  (when (and *lib* (lib-checked? *lib*))
    (set! fields (checked-fields self base fields promised)))
  (fluid-let ([*any-names* params])
    (layout-fields! name self fields
                    (if base (layout-def-size base) 0)
                    (if base (layout-def-align base) 1)
                    (if base (base-fields! name self base) '())))
  (when (composite? self) (plan-release! self)))

;; Defines a field's word: the operator that `make` makes of the word
;; and the layout, how far into a record the field is, and the type of
;; its place. And keeps `make`, for a layout that begins as this one
;; does to have the field by a word of its own.
;; An array field and an embedded layout both return places. Keep
;; the distinction for construction, including inherited fields.
(define *field-makers* (make-eq-hashtable)) ; operator -> (make . array?)
(define *field-counts* (make-eq-hashtable)) ; that of a field of several ->
                                            ; how many
(define *layout-ops* (make-eq-hashtable))   ; a layout -> its fields'
                                            ; operators, the last first
(define (field! who self at gives array? make)
  (before-seal! (place-of gives))
  (let ([op (make who self)])
    (hashtable-set! *field-offsets* op at)
    (hashtable-set! *field-places* op (cons self gives))
    (hashtable-set! *field-makers* op (cons make array?))
    (hashtable-set! *layout-ops* self
                    (cons op (hashtable-ref *layout-ops* self '())))
    (def! who op)))

;; Says that the field that a layout was just given is of so many.
(define (several! self n)
  (hashtable-set! *field-counts* (car (hashtable-ref *layout-ops* self #f))
                  n))

;; A layout that begins as its base does has the base's fields by its
;; own name too, fn.kind of def.kind: each the operator that the
;; base's is, of a record of this layout. Returns their words, the last
;; first.
(define (base-fields! name self base)
  (let ([skip (+ 1 (string-length
                    (symbol->string (layout-def-name base))))])
    (let each ([ops (reverse (hashtable-ref *layout-ops* base '()))]
               [names '()])
      (if (null? ops)
          names
          (let* ([theirs (symbol->string (op-name (car ops)))]
                 [who (sym name "."
                           (substring theirs skip (string-length theirs)))]
                 [made (hashtable-ref *field-makers* (car ops) #f)])
            (field! who self (hashtable-ref *field-offsets* (car ops) 0)
                    (field-place (car ops)) (cdr made) (car made))
            (let ([several (hashtable-ref *field-counts* (car ops) #f)])
              (when several (several! self several)))
            (each (cdr ops) (cons who names)))))))

(define (layout-fields! name self fields from align before)
  (let loop ([fields fields] [at from] [most align] [names before])
    ;; each field fits, and so must all of them: a field of a record in
    ;; a record is then at an offset that a load says
    (when (> at #x7fffffff)
      (schwa-error "a record is no bigger than memory has room for, and \
                    this one is bigger at ~a"
                   (car names)))
    (if (null? fields)
        (begin
          (layout-def-names-set! self (reverse names))
          (when (> (align-up at most) #x7fffffff)
            (schwa-error "a record is too large after alignment"))
          (layout-def-size-set! self (align-up at most))
          (layout-def-align-set! self most)
          (def! name self))
        (let* ([field (caar fields)]
               [type (cadar fields)]
               [who (sym name "." field)]
               ;; a layout that takes types, with its types: (vec shot)
               [applied (and (applied-form? type)
                             (fluid-let ([*layout-in-hand* self])
                               (applied-thing type)))]
               [in (or (and applied (applied-layout applied))
                       (and (symbol? type)
                            (let ([d (guard (c [#t #f]) (lookup type))])
                              (and d (layout-def? d) d))))]
               ;; a place, written out or by a name that a library gave
               ;; its type
               [place (cond
                        [(place? type) type] ; checked ownership link
                        [(place-form? type)
                         (fluid-let ([*layout-in-hand* self])
                           (place-type-of type))]
                        [(and (symbol? type)
                              (let ([d (guard (c [#t #f]) (lookup type))])
                                (and d (talias? d) (place? (talias-type d))
                                     (talias-type d))))]
                        [else #f])])
          (cond
           ;; several of a thing, [hawks hawk 8]: room for so many, and
           ;; the field's word gives where the first is
           [(= (length (car fields)) 3)
            (let* ([t (fluid-let ([*layout-in-hand* self])
                        (place-thing type #f))]
                   [n (const-value-now (caddar fields)
                                       "how many a field holds")]
                   [of (place-of t)]
                   [to (cond [(thing-layout of) => layout-def-align]
                             [(place? of) 4]
                             [else (place-size t)])])
              (when (eq? (thing-layout of) self)
                (schwa-error "a record has no room for records of its own"))
              ;; and none for those of a layout that is not defined yet,
              ;; whose size nothing knows
              (when (and (layout-def? of) (layout-promised? of))
                (schwa-error "~a is not defined yet, and a field of \
                              several needs its size"
                             (layout-def-name of)))
              (let ([at (align-up at to)]
                    [size (extent "a field" (place-size t) n)])
                (field! who self at t #t
                        (lambda (who self)
                          (make-op who
                                   (lambda (p)
                                     (part-place p self who at
                                                 (part-gives p self t)))
                                   #f *lib*)))
                (several! self n)
                (loop (cdr fields) (+ at size) (max most to)
                      (cons who names))))]
           [place
            ;; a place is kept as the i32 that it is
            (let ([at (align-up at 4)]
                  [place (place-kept place)])
              (field!
               who self at (at-type place #f) #f
               (lambda (who self)
                 (make-op
                  who
                  (lambda (p)
                    (make-node `(i32.load
                                 ,@(record-field-args p self who at 4))
                               (field-gives p self place)))
                  (lambda (p v)
                    (make-node `(i32.store
                                 ,@(record-field-args p self who at 4)
                                 ,(co v (field-gives p self place) who))
                               'void))
                  *lib*)))
              (loop (cdr fields) (+ at 4) (max most 4) (cons who names)))]
           [(and (pair? type) (not in))
            (no-type type "a field's type is a type, and n bytes are \
                           [name u8 n]")]
           [in
              (when (eq? in self)
                (schwa-error "a record has no room for records of its own"))
              (let* ([to (layout-def-align in)]
                     [at (align-up at to)]
                     [bytes (layout-def-size in)])
                (let ([gives (at-type (or applied in) #f)])
                  (field! who self at gives #f
                          (lambda (who self)
                            (make-op who
                                     (lambda (p)
                                       (part-place p self who at
                                                   (part-gives p self
                                                               gives)))
                                     #f *lib*))))
                (loop (cdr fields) (+ at bytes) (max most to)
                      (cons who names)))]
           [else
              (when (memq type *any-names*)
                (schwa-error "~a is a type of the layout's head, and a \
                              field holds a place of one: (@ ~a)"
                             type type))
              (let* ([word (field-word type)]
                     [nominal (nominal? word)]
                     [kind (or (assq (if nominal 'i32 word) field-kinds)
                               (not-a "" type " is not a field's type"
                                      wants-thing '()))]
                     [size (cadr kind)]
                     [vt (if nominal word (caddr kind))]
                     [load (cadddr kind)]
                     [store (car (cddddr kind))]
                     [at (align-up at size)])
                (unless (lib-checked? *lib*) (raw-interface! '() word))
                (field!
                 who self at (at-type word #f) #f
                 (lambda (who self)
                  (make-op
                           who
                           (lambda (p)
                             (make-node `(,load
                                          ,@(record-field-args
                                            p self who at size))
                                        vt))
                           (lambda (p v)
                             ;; a number written out that is past a
                             ;; narrow field's bits, with a sign or
                             ;; without one, would lose some of them
                             (when (and (< size 4) (eq? vt 'i32) (lit? v)
                                        (exact? (lit-value v))
                                        (integer? (lit-value v))
                                        (or (< (lit-value v)
                                               (- (expt 2 (- (* 8 size) 1))))
                                            (>= (lit-value v)
                                                (expt 2 (* 8 size)))))
                               (schwa-error "~a doesn't fit ~a, a field \
                                             of ~a bits"
                                            (lit-value v) who (* 8 size)))
                             (make-node `(,store
                                          ,@(record-field-args
                                            p self who at size)
                                          ,(co v vt who))
                                        'void))
                           *lib*)))
                (loop (cdr fields) (+ at size) (max most size)
                      (cons who names)))])))))

;; (layout name [field type] ...), and (layout (name T ...) [field
;; type] ...) of a layout that takes types. (layout name (sub other)
;; [field type] ...) begins as the other does: it has the other's
;; fields, by the other's words and by its own, and then these.
(define-definer (layout form)
  (want-parts form 1 #f "(layout name [field type] ...)")
  (let* ([head (cadr form)]
         [says (and (pair? (cddr form)) (pair? (caddr form))
                    (eq? (car (caddr form)) 'sub)
                    (caddr form))]
         [fields (if says (cdddr form) (cddr form))]
         [base (and says
                    (let ([b (and (list? says) (= (length says) 2)
                                  (symbol? (cadr says))
                                  (lookup (cadr says)))])
                      (unless (and b (layout-def? b)
                                   (not (layout-promised? b))
                                   (null? (layout-params b)))
                        (schwa-error "~a is not (sub layout)"
                                     (short-form says)))
                      b))])
    (for-each
     (lambda (f)
       (unless (and (list? f) (<= 2 (length f) 3) (symbol? (car f)))
         (schwa-error "a field is [name type], not ~s" f)))
     fields)
    (cond
      [(symbol? head) (def-layout! head base fields)]
      [(and (pair? head) (list? head) (pair? (cdr head))
            (for-all symbol? head))
       (when base
         (schwa-error "a layout that takes types begins as no other \
                       does"))
       (twice-named! (cdr head) "a layout's head names " " twice")
       (apply def-layout! (car head) #f fields (cdr head))]
      [else
       (schwa-error "a layout's head is its name, or (name T ...) of one \
                     that takes types")])))

;; The function that tells which kind a place of a family is, of the
;; family's sum-layout, as a form: the expression, written out wherever
;; it is asked.
(define (sum-teller form)
  (let ([says (caadr form)])
    `(func inline (,(sym says ":kind") [,(cadadr form) (@ ,says)]) -> i32
       ,(caddr form))))

;; Stale layouts in a session are no longer subtypes.
(define (current-subs family)
  (let ([subs (hashtable-ref *layout-subs* family '())])
    (if (and *session-defs* (lib-checked? *lib*))
        (filter (lambda (l) (eq? (lookup (layout-def-name l)) l)) subs)
        subs)))

;; (sum-layout (family name) expression [number kind] ...) says that a
;; record of the family's layout is one of the kinds, each a layout,
;; and how it is told which: the expression is of `name`, a place of
;; the family, and gives a number, and each kind has its number, or
;; several, [(3 4) curve]. It is said once, in the library that the
;; family's layout is defined in. A layout stays its writer's: nothing
;; is laid out here, and nothing kept.
(define-definer (sum-layout form)
  (define (invalid) (schwa-error "S5003: invalid sealed family"))
  (define (check-tag family x)
    (when (package-of family) (bad-package))
    (when (composite? family) (bad-linear))
    (when (and (pair? x) (eq? (car x) 'sealed)
               (not (and *lib* (lib-checked? *lib*))))
      (invalid))
    (and *lib* (lib-checked? *lib*)
         (let* ([op (and (list? x) (= (length x) 2) (eq? (car x) 'sealed)
                         (symbol? (cadr x)) (lookup (cadr x)))]
                [slot (hashtable-ref *field-places* op #f)])
           (unless (and slot (eq? (car slot) family) (not (layout-base family))
                        (not (hashtable-ref *before-seal* family #f))
                        (not (cdr (hashtable-ref *field-makers* op #f)))
                        (memq (place-of (cdr slot)) '(i8 u8 i16 u16 i32)))
             (invalid))
           op)))
  (define (sealed-key tag family kind n)
    (unless (and (eq? (layout-base kind) family)
                 (not (hashtable-ref *before-seal* kind #f))
                 (null? (current-subs kind)))
      (invalid))
    (let ([writer (assq (place-of (field-place tag)) data-kinds)]
          [n (cond [(boolean? n) (if n 1 0)]
                   [(char? n) (char->integer n)]
                   [else n])])
      (guard (c [(recoverable? c)
                 (schwa-error "S5003: invalid sealed tag number")])
        (unless (and (integer? n) (exact? n))
          (schwa-error "not an integer"))
        ((cddr writer) (make-bytevector (cadr writer)) 0 n))
      (case-key n "a kind's number")))
  (unless (and (list? form) (>= (length form) 4)
               (list? (cadr form)) (= (length (cadr form)) 2)
               (symbol? (caadr form)) (symbol? (cadadr form))
               (for-all (lambda (k)
                          (and (list? k) (= (length k) 2)
                               (symbol? (cadr k))))
                        (cdddr form)))
    (schwa-error "it is (sum-layout (family name) expression [number \
                  kind] ...)"))
  (let* ([says (caadr form)]
         [family (lookup says)]
         [teller (sym says ":kind")])
    (unless (and family (layout-def? family) (not (layout-promised? family))
                 (null? (layout-params family)))
      (schwa-error "~a is not a layout" says))
    (unless (eq? (layout-def-lib family) *lib*)
      (schwa-error "~a is a layout of ~a, and what it is one of is said \
                    there"
                   says (lib-label (layout-def-lib family))))
    (when (sum-of family)
      (unless (and *session-defs* (lib-checked? *lib*))
        (schwa-error "~a has a sum-layout already" says))
      (for-each (lambda (k) (hashtable-delete! *kind-family* (car k)))
                (cdr (sum-of family)))
      (hashtable-delete! *sums* family))
    (when (family-of family)
      (schwa-error "~a is one of ~a's layouts, and no family of its own"
                   says (layout-def-name (family-of family))))
    (let* ([tag (check-tag family (caddr form))]
           [kinds
            (map-in-order
            (lambda (k)
              (let ([kind (lookup (cadr k))]
                    [numbers (if (pair? (car k)) (car k) (list (car k)))])
                (unless (and kind (layout-def? kind)
                             (not (layout-promised? kind))
                             (null? (layout-params kind)))
                  (schwa-error "~a is not a layout" (cadr k)))
                (when (eq? kind family)
                  (schwa-error "~a is the family, and none of its own \
                                kinds"
                               says))
                (when (family-of kind)
                  (schwa-error "~a is one of ~a's layouts already: a \
                                layout is of one sum-layout"
                               (cadr k)
                               (layout-def-name (family-of kind))))
                (when (sum-of kind)
                  (schwa-error "~a is a family, and no kind of another"
                               (cadr k)))
                (cons kind
                      (if tag
                          (list (sealed-key tag family kind (car k)))
                          (map-in-order
                           (lambda (n)
                             (case-key (const-value-now n "a kind's number")
                                       "a kind's number"))
                           numbers)))))
            (cdddr form))])
      (let loop ([ks kinds])
        (unless (null? ks)
          (when (assq (caar ks) (cdr ks))
            (schwa-error "sum-layout: ~a is there twice"
                         (layout-def-name (caar ks))))
          (loop (cdr ks))))
      (let loop ([all (apply append (map cdr kinds))])
        (unless (null? all)
          (when (memv (car all) (cdr all))
            (schwa-error "sum-layout: the number ~a is of two kinds"
                         (car all)))
          (loop (cdr all))))
      ;; what begins as the family does is one of its kinds
      (for-each
       (lambda (l)
         (unless (assq l kinds)
           (schwa-error "~a begins as ~a does, and is none of the kinds \
                         said"
                        (layout-def-name l) says)))
       (reverse (current-subs family)))
      (cond
        [(not tag) ((hashtable-ref *definers* 'func #f) (sum-teller form))]
        [*session-defs*
         ;; Invisible to source. Keep the declaration for replay.
         (let ([key (sym "(sealed " says ")")])
           (def! key (make-konst key 0 *lib*)))])
      (hashtable-set! *sums* family (cons (or tag (lookup teller)) kinds))
      (for-each (lambda (k) (hashtable-set! *kind-family* (car k) family))
                kinds))))

;;; ---------------------------------------------------------------- linking

(define (expand-fn! f)
  (if (only-written-out? f)
      (begin
        (fn-wat-set! f '())
        (fn-locals-set! f '())
        (fn-refs-set! f '()))
      (if (checked-fn? f)
          (checked-expand! f)
          (expand-fn-of! f))))

(define (expand-fn-of! f)
  (fluid-let ([*cur-fn* f]
              [*facts* '()] [*exits* '()] [*loop-entries* '()]
              [*code-lib* #f]
              [*inlining* '()]
              [*inline-again* #f]
              [*last-set* (make-eq-hashtable)]
              [*numbers* (make-eq-hashtable)]
              [*number-names* (make-eq-hashtable)]
              [*borrowings* '()]
              [*stays* (make-eq-hashtable)]
              [*own-forms* #f]
              [*macro-deep* 0]
              [*inline-exit* #f]
              [*cur-forms* '()]
              [*lazy-ok* #t]
              [*locals* '()]
              [*local-names* (make-eq-hashtable)]
              [*labels* '()]
              [*rethrow* #f]
              [*refs* '()]
              [*any-names* (fn-anys f)]
              [*any-env* '()]
              [*any-binding* #f])
    (let* ([vars (map (lambda (p)
                        (let ([wat-name ($ (car p))])
                          (hashtable-set! *local-names* wat-name #t)
                          (cons* (car p) wat-name (cdr p))))
                      (fn-params f))]
           [result (fn-result f)]
           [forms (if (checked-fn? f)
                      (checked-body (fn-body f) (fn-params f))
                      (fn-body f))]
           [body (ex-body forms vars (and (valued? result) result))])
      (fn-wat-set!
       f
       (cond
         [(not result)
          (when (leaves? body)
            (schwa-error "the function: a value of type ~a is left unused: \
                          drop it, or say -> ~a after the parameters"
                         (leaves-text body) (leaves-text body)))
          (stmt-forms body "the function")]
         [(not (eq? result 'never))
          (tail-forms body result "the function")]
         ;; a function that never returns must end by going elsewhere
         [(eq? (node-type body) 'never)
          (let ([forms (seq-forms body)])
            (if (and (pair? forms) (jump? (car (last-pair forms))))
                forms
                (append forms '((unreachable)))))]
         [else
          (schwa-error "the function is said never to return, and its \
                        body can come to an end")]))
      (fn-locals-set! f (reverse *locals*))
      (fn-refs-set! f *refs*))))

;; A function's variables with each type's together, the types in the
;; order that they first come in. A module declares variables in runs
;; of one type, two bytes a run, and the code makes them in whatever
;; order it wants them: a whole number among floats was three runs
;; where one does. A type is what the module says of it: a place is an
;; i32 there.
(define (locals-by-type locals)
  (let loop ([ls locals] [types '()])
    (cond
      [(null? ls)
       (apply append
              (map (lambda (type)
                     (filter (lambda (l) (equal? (wasm-type (cdr l)) type))
                             locals))
                   (reverse types)))]
      [(member (wasm-type (cdar ls)) types) (loop (cdr ls) types)]
      [else (loop (cdr ls) (cons (wasm-type (cdar ls)) types))])))

(define (def-name d)
  (cond [(fn? d) (fn-name d)]
        [(gvar? d) (gvar-name d)]
        [(tagdef? d) (tagdef-name d)]
        [(tabledef? d) (tabledef-name d)]
        [(memdef? d) (memdef-name d)]
        [(structdef? d) (structdef-name d)]
        [(arraydef? d) (arraydef-name d)]
        [(elemdef? d) (elemdef-name d)]
        [(sigref? d) (sigref-name d)]
        [else (aside-name d)]))

;; Returns a library's file without its .schwa, which says whose a name
;; is where two have it; of a library that has no file, a session's own,
;; its name's first word: what is said there is no file, and has a
;; space in it.
(define (lib-file lib)
  (let* ([path (lib-path lib)] [n (string-length path)])
    (if (and (> n 6) (string=? (substring path (- n 6) n) ".schwa"))
        (substring path 0 (- n 6))
        (symbol->string (car (lib-name lib))))))

;; Gives each function, global and tag its name in the WAT: its own, or
;; with its library's ahead of it where two libraries have a name each
;; for their own use. No two have one name: the text says which is
;; meant by it.
(define (assign-ids! defs)
  (let ([count (make-eq-hashtable)] [taken (make-eq-hashtable)])
    (for-each (lambda (d)
                (hashtable-update! count (def-name d)
                                   (lambda (n) (+ n 1)) 0))
              defs)
    (for-each
     (lambda (d)
       (let* ([id (if (and (def-lib d)
                           (> (hashtable-ref count (def-name d) 0) 1))
                      (sym "$" (lib-file (def-lib d)) ":" (def-name d))
                      ($ (def-name d)))]
              ;; two of one library that have one name, which a session
              ;; has of what was defined again: the first is the name,
              ;; and each after it says which it is
              [n (+ 1 (hashtable-ref taken id 0))]
              [_ (hashtable-set! taken id n)]
              [id (if (> n 1) (sym id "." n) id)])
         (cond [(fn? d) (fn-id-set! d id)]
               [(gvar? d) (gvar-id-set! d id)]
               [(tagdef? d) (tagdef-id-set! d id)]
               [(tabledef? d) (tabledef-id-set! d id)]
               [(memdef? d) (memdef-id-set! d id)]
               [(structdef? d) (structdef-id-set! d id)]
               [(arraydef? d) (arraydef-id-set! d id)]
               [(elemdef? d) (elemdef-id-set! d id)]
               [(sigref? d) (sigref-id-set! d id)]
               [else (aside-id-set! d id)])))
     defs)))

;; Expands every function that the exports reach, and returns what the
;; module is made of: its functions, its globals, its tags, and the rest
;; (tables, data kept aside), each in the order they were defined.
;; Returns the types that a definition says, of which the collector's
;; are definitions too.
(define (def-types d)
  (define (flat t) (if (pair? t) t (list t)))
  (cond
    [(fn? d) (append (map cdr (fn-params d)) (flat (fn-result d)))]
    [(gvar? d) (list (gvar-type d))]
    [(tagdef? d) (map cdr (tagdef-params d))]
    [(tabledef? d) (list (tabledef-type d))]
    [(structdef? d)
     (append (if (structdef-parent d) (list (structdef-parent d)) '())
             (map caddr (struct-fields d)))]
    [(arraydef? d) (list (cadr (array-elem d)))]
    [(sigref? d) (append (sigref-params d) (flat (sigref-result d)))]
    [else '()]))

;; What is exposed by a name that begins with "check:" is for what runs a
;; module's tests (tools/test.mjs): the host is given it by a module that
;; has a test, and that reaches it from something else.
(define (begins? name with)
  (let ([n (string-length with)])
    (and (>= (string-length name) n)
         (string=? (substring name 0 n) with))))

(define (for-tests? e) (begins? (car e) "check:"))

(define (has-tests?)
  (exists (lambda (e) (or (begins? (car e) "test:") (begins? (car e) "trap:")))
          *exports*))

(define (link!)
  (let ([reached (make-eq-hashtable)] [defs '()]
        [exposed (remp for-tests? *exports*)])
    (define (reach! d)
      (unless (hashtable-ref reached d #f)
        (hashtable-set! reached d #t)
        (set! defs (cons d defs))
        (for-each (lambda (t)
                    (let ([t (if (nonnull? t) (nonnull-base t) t)])
                      (when (type-def? t) (reach! t))))
                  (def-types d))
        ;; the functions that elements hold, and the globals that a
        ;; global's first value is made of
        (when (elemdef? d) (for-each reach! (elemdef-fns d)))
        (when (tabledef? d)
          (for-each (lambda (p) (for-each reach! (cdr p)))
                    (tabledef-placed d)))
        (when (and (gvar? d) (pair? (gvar-init d)))
          (let walk ([w (gvar-init d)])
            (cond [(or (gvar? w) (fn? w) (type-def? w)) (reach! w)]
                  [(pair? w) (for-each walk w)])))
        (when (fn? d)
          (cond
            [(fn-import d) (void)]
            [(not (fn-body d))
             (schwa-error "the hook ~s is not filled" (fn-name d))]
            [else (unless (fn-wat d) (expand-fn! d))
                  (for-each reach! (fn-refs d))]))))
    (when (null? exposed)
      (schwa-error "nothing is exposed to the host: the module is empty"))
    ;; Expand checked entry points in source order before following
    ;; dependencies. A second export of the same function reuses it.
    (when (checked-fn? (cdar exposed))
      (for-each (lambda (e)
                  (let ([f (cdr e)])
                    (unless (or (fn-import f) (fn-wat f)) (expand-fn! f))))
                (reverse exposed)))
    (for-each (lambda (e) (reach! (cdr e))) exposed)
    (when *start* (reach! *start*))
    ;; a function in the table is in the module, whoever took its
    ;; value: a variable's first value may, and that is worked out
    ;; where the variable is defined, though nothing should reach it.
    ;; Reaching one may put more in the table.
    (let loop ([taken 0])
      (let ([fns (reverse *table-fns*)])
        (when (< taken (length fns))
          (reach! (list-ref fns taken))
          (loop (+ taken 1)))))
    ;; Check dependencies before clients, including unused imports.
    ;; No code or storage from an unused body reaches the module.
    (let ([top (def-lib (cdar exposed))] [seen (make-eq-hashtable)])
      (define (visit lib)
        (unless (hashtable-contains? seen lib)
          (hashtable-set! seen lib #t)
          (for-each (lambda (e) (visit (cdr e)))
                    (hashtable-ref *imports* lib '()))
          (for-each
           (lambda (f)
             (unless (or (hashtable-ref reached f #f) (not (fn-body f)))
               (probe (lambda ()
                        (fluid-let ([*observed* #f]) (expand-fn! f))))))
           (sort (lambda (a b) (< (fn-seq a) (fn-seq b)))
                 (filter fn? (vector->list
                              (hashtable-values (lib-defs lib))))))
          (effect-check! lib #f #f)))
      (when (and top (lib-checked? top)) (visit top)))
    (let ([tested (has-tests?)])
      (set! *exports*
            (remp (lambda (e)
                    (and (for-tests? e)
                         (not (and tested
                                   (hashtable-ref reached (cdr e) #f)))))
                  *exports*)))
    (assign-ids! defs)
    (let* ([by-seq (lambda (seq) (lambda (a b) (< (seq a) (seq b))))]
           ;; the globals that the host gives come first, as their
           ;; numbers do
           [gvars (let ([all (sort (by-seq gvar-seq) (filter gvar? defs))])
                    (append (filter gvar-import all)
                            (filter (lambda (g) (not (gvar-import g)))
                                    all)))])
      ;; a global's first value may wait for memory, which is placed now
      (for-each
       (lambda (g)
         (when (procedure? (gvar-init g))
           (gvar-init-set! g ((gvar-init g)))))
       gvars)
      (values (sort (by-seq fn-seq) (filter fn? defs))
              gvars
              (sort (by-seq tagdef-seq) (filter tagdef? defs))
              (append
               (sort (by-seq tabledef-seq) (filter tabledef? defs))
               (sort (by-seq aside-seq) (filter aside? defs))
               (sort (by-seq memdef-seq) (filter memdef? defs))
               (sort (by-seq elemdef-seq) (filter elemdef? defs))
               (sort (lambda (a b)
                       (define (seq d)
                         (if (structdef? d)
                             (structdef-seq d)
                             (arraydef-seq d)))
                       (< (seq a) (seq b)))
                     (filter gc-type? defs))
               (filter sigref? defs))))))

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
        [(tagdef? x) (symbol->string (tagdef-id x))]
        [(tabledef? x) (symbol->string (tabledef-id x))]
        [(aside? x) (symbol->string (aside-id x))]
        [(memdef? x) (symbol->string (memdef-id x))]
        [(structdef? x) (symbol->string (structdef-id x))]
        [(arraydef? x) (symbol->string (arraydef-id x))]
        [(elemdef? x) (symbol->string (elemdef-id x))]
        [(sigref? x) (symbol->string (sigref-id x))]
        [(string? x) (wat-string (string->utf8 x))]
        [(bytevector? x) (wat-string x)]
        [(number? x) (wat-number x)]
        [else (schwa-error "~s can't be written as WAT" x)]))

;; Try a single line in one buffer. Stop as soon as the line is full.
;; Flattening each subtree first made a long chain of additions from
;; unroll take cubic time to print.
(define (wat-line x room)
  (let ([out (open-output-string)])
    (define (put x)
      (cond
        [(and room (>= (port-position out) room)) #f]
        [(pair? x)
         ;; A lanes type is written as the v128 that it is to WebAssembly.
         (let ([types? (memq (car x) '(result param local mut))])
           (write-char #\( out)
           (let loop ([xs x])
             (and (put (if types? (wasm-type (car xs)) (car xs)))
                  (if (null? (cdr xs))
                      (begin (write-char #\) out) #t)
                      (begin (write-char #\space out) (loop (cdr xs)))))))]
        [else (display (wat-atom x) out) #t]))
    (and (put x) (or (not room) (<= (port-position out) room))
         (get-output-string out))))

(define (wat-flat x)
  (if (pair? x) (wat-line x #f) (wat-atom x)))

(define wat-width 78)

;; Writes a form at indent: on one line if it fits, or else its head and
;; what belongs to the head, then each of its other parts on a line of
;; its own. `closing` is how many ) of the forms around it follow it on
;; its last line.
(define (wat-write x indent closing port)
  ;; Past the margin, more padding only makes output grow quadratically.
  (let ([pad (min wat-width (+ indent 2))]
        [flat (if (pair? x)
                  (wat-line x (- wat-width indent closing))
                  (wat-atom x))])
    (if flat
        (display flat port)
        (begin
          (write-char #\( port)
          (let loop ([xs x] [first? #t] [column (+ indent 1)])
            (cond
              [(null? xs) (void)]
              ;; the head's own: atoms, a block's result, and the
              ;; types of a call through a value, on the head's line
              ;; for as long as they fit it
              [(or (not (pair? (car xs))) (memq (caar xs) '(result param)))
               (let* ([flat (wat-flat (car xs))]
                      [end (+ column 1 (string-length flat))])
                 (cond
                   [first? (display flat port) (loop (cdr xs) #f (- end 1))]
                   [(<= end wat-width)
                    (write-char #\space port)
                    (display flat port)
                    (loop (cdr xs) #f end)]
                   [else
                    (newline port)
                    (display (make-string pad #\space) port)
                    (display flat port)
                    (loop (cdr xs) #f
                          (+ indent 2 (string-length flat)))]))]
              [else
               (let part ([xs xs])
                 (newline port)
                 (display (make-string pad #\space) port)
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
   (if (valued? (fn-result f))
       `((result ,@(result-types (fn-result f))))
       '())))

;; The memory's size in pages as the module starts: what was laid out.
;; A heap grows it as the module runs.
(define (memory-pages)
  (quotient (+ *static-top* 65535) 65536))

;; Returns the WAT that defines one of the collector's types. `types` is
;; all that the module has: a struct that is a kind of another says so,
;; and one that others there are kinds of says that they may be.
(define (type-def-wat d types)
  (cond
    [(structdef? d)
     (let ([body `(struct
                   ,@(map (lambda (f)
                            `(field ,($ (car f))
                                    ,(storage-wat (cadr f) (list-ref f 4))))
                          (struct-fields d)))])
       `(type ,d
              ,(cond
                 [(structdef-parent d) `(sub ,(structdef-parent d) ,body)]
                 [(exists (lambda (other)
                            (and (structdef? other)
                                 (eq? (structdef-parent other) d)))
                          types)
                  `(sub ,body)]
                 [else body])))]
    [(arraydef? d)
     (let ([elem (array-elem d)])
       `(type ,d (array ,(storage-wat (car elem) (cadddr elem)))))]
    ;; a signature that a reference is to
    [else
     `(type ,d
            (func ,@(if (null? (sigref-params d))
                        '()
                        `((param ,@(sigref-params d))))
                  ,@(if (valued? (sigref-result d))
                        `((result ,@(result-types (sigref-result d))))
                        '())))]))

;; Returns the collector's types in groups: a group is the types that
;; refer to one another, around and back, and it comes after the groups
;; that it refers to. To the engine a type is its group, so two modules
;; that have a type agree on it only if each has just what the type
;; needs with it: a group of everything a module has would be another
;; type in every module (Tarjan's strongly connected components).
(define (type-groups types)
  (let ([number (make-eq-hashtable)] [low (make-eq-hashtable)]
        [on (make-eq-hashtable)] [stack '()] [next 0] [groups '()])
    (define (place d)
      (let loop ([ts types] [i 0])
        (if (eq? (car ts) d) i (loop (cdr ts) (+ i 1)))))
    (define (refers-to d)
      (filter (lambda (t) (memq t types))
              (map (lambda (t) (if (nonnull? t) (nonnull-base t) t))
                   (def-types d))))
    (define (visit! d)
      (hashtable-set! number d next)
      (hashtable-set! low d next)
      (set! next (+ next 1))
      (set! stack (cons d stack))
      (hashtable-set! on d #t)
      (for-each
       (lambda (e)
         (cond
           [(not (hashtable-ref number e #f))
            (visit! e)
            (hashtable-set! low d (min (hashtable-ref low d #f)
                                       (hashtable-ref low e #f)))]
           [(hashtable-ref on e #f)
            (hashtable-set! low d (min (hashtable-ref low d #f)
                                       (hashtable-ref number e #f)))]))
       (refers-to d))
      (when (= (hashtable-ref low d #f) (hashtable-ref number d #f))
        (let pop ([group '()])
          (let ([top (car stack)])
            (set! stack (cdr stack))
            (hashtable-set! on top #f)
            (if (eq? top d)
                (set! groups
                      (cons (sort (lambda (a b) (< (place a) (place b)))
                                  (cons top group))
                            groups))
                (pop (cons top group)))))))
    (for-each (lambda (d) (unless (hashtable-ref number d #f) (visit! d)))
              types)
    (reverse groups)))

;; Writes the collector's types of a module, a group at a time.
(define (print-type-defs port types)
  (for-each
   (lambda (group)
     (display "  (rec\n" port)
     (for-each
      (lambda (d)
        (display "    " port)
        (wat-write (type-def-wat d types) 4 0 port)
        (newline port))
      group)
     (display "  )\n" port))
   (type-groups types)))

;; What follows a tag's name in the WAT: what it carries.
(define (tag-params-wat t)
  (if (null? (tagdef-params t))
      '()
      `((param ,@(map cdr (tagdef-params t))))))

;; Returns the WAT of a global that the module makes.
(define (global-wat g)
  `(global ,g
           ,(if (gvar-mutable? g) `(mut ,(gvar-type g)) (gvar-type g))
           ,(cond
              [(eq? (gvar-init g) 'null) `(ref.null ,(ref-kind (gvar-type g)))]
              [(pair? (gvar-init g)) (gvar-init g)]
              ;; a place is the address that it was held to being
              [else
               (let ([t (gvar-type g)])
                 (lit->wat (gvar-init g)
                           (if (place? t) (place-word t) t)))])))

;; Writes a function that the module makes: its head, as much to a line
;; as fits; its variables; and its body, whose last form its own )
;; follows.
(define (print-fn port f)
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
  (let-values ([(locals forms) (trim f)])
    (for-each (lambda (l)
                (newline port)
                (display "    " port)
                (display (wat-flat `(local ,(car l) ,(cdr l))) port))
              (locals-by-type locals))
    (let body ([forms forms])
      (unless (null? forms)
        (newline port)
        (display "    " port)
        (wat-write (car forms) 4 (if (null? (cdr forms)) 1 0) port)
        (body (cdr forms)))))
  (display ")\n" port))

;; Writes the module that the exports reach, as WAT.
(define (print-module port)
  (let-values ([(fns gvars tags others) (link!)])
    (define (line . parts)
      (for-each (lambda (p) (display p port)) parts)
      (newline port))
    (define (field x)
      (display "  " port)
      (wat-write x 2 0 port)
      (newline port))
    (define tag-params tag-params-wat)
    (line "(module")
    (print-type-defs port (filter type-def? others))
    (for-each
     (lambda (f)
       (when (fn-import f)
         (field `(import ,(car (fn-import f)) ,(cdr (fn-import f))
                         (func ,f ,@(fn-signature f #f))))))
     fns)
    (for-each
     (lambda (t)
       (when (tagdef-import t)
         (field `(import ,(car (tagdef-import t)) ,(cdr (tagdef-import t))
                         (tag ,t ,@(tag-params t))))))
     tags)
    (for-each
     (lambda (g)
       (when (gvar-import g)
         (field `(import ,(car (gvar-import g)) ,(cdr (gvar-import g))
                         (global ,g
                                 ,(if (gvar-mutable? g)
                                      `(mut ,(gvar-type g))
                                      (wasm-type (gvar-type g))))))))
     gvars)
    ;; the tables: the ones that the host gives, as they come first by
    ;; number, then the table of the functions that are values
    (let ([table (lambda (t)
                   `(table ,t ,@(if (tabledef-wide? t) '(i64) '())
                           ,(tabledef-size t)
                           ,@(if (tabledef-most t)
                                 (list (tabledef-most t))
                                 '())
                           ,(wasm-type (tabledef-type t))))])
      (for-each
       (lambda (t)
         (when (and (tabledef? t) (tabledef-import t))
           (field `(import ,(car (tabledef-import t))
                           ,(cdr (tabledef-import t))
                           ,(table t)))))
       others)
      (when (or *table-used?* (pair? *table-fns*))
        (field `(table ,fn-table ,(+ 1 (length *table-fns*)) funcref)))
      (for-each
       (lambda (t)
         (when (and (tabledef? t) (not (tabledef-import t)))
           (field (table t))))
       others))
    (let ([memory (lambda (m)
                    `(memory ,m ,@(if (memdef-wide? m) '(i64) '())
                             ,(memdef-pages m)
                             ,@(if (memdef-most m)
                                   (list (memdef-most m))
                                   '())))]
          [given? (lambda (m) (and (memdef? m) (memdef-import m)))])
      (cond
        [*shared-memory*
         (when (> (memory-pages) *shared-memory*)
           (schwa-error "the module lays out ~a pages of memory, and its \
                         shared memory is ~a at most"
                        (memory-pages) *shared-memory*))
         ;; the host makes the memory, of the size that the module says
         ;; in a section of its own, and gives it to every thread's
         ;; instance
         (field `(import "host" "memory"
                         (memory ,(memory-pages) ,*shared-memory* shared)))
         (field `(export "memory" (memory 0)))
         (field `(@custom "memory"
                          ,(format "~a ~a" (memory-pages) *shared-memory*)))]
        ;; a memory that the host gives, and makes of the size that the
        ;; section says; it is the first, as the module's own must be,
        ;; only if it too is given
        [(or *host-memory* (exists given? others))
         (field `(import "host" "memory" (memory ,(memory-pages))))
         (field `(export "memory" (memory 0)))
         (field `(@custom "memory" ,(format "~a" (memory-pages))))]
        [else (field `(memory (export "memory") ,(memory-pages)))])
      ;; the other memories, after the module's own: the host's first
      (for-each
       (lambda (m)
         (when (given? m)
           (field `(import ,(car (memdef-import m)) ,(cdr (memdef-import m))
                           ,(memory m)))))
       others)
      (for-each
       (lambda (m)
         (when (and (memdef? m) (not (memdef-import m)))
           (field (memory m))))
       others))
    (for-each
     (lambda (g)
       (unless (gvar-import g)
         (field (global-wat g))))
     gvars)
    (for-each
     (lambda (t)
       (unless (tagdef-import t)
         (field `(tag ,t ,@(tag-params t)))))
     tags)
    (let ([lib #f])
      (for-each
       (lambda (f)
         (unless (fn-import f)
           (unless (eq? lib (fn-body-lib f))
             (set! lib (fn-body-lib f))
             (line)
             (line "  ;; " (lib-label lib)))
           (print-fn port f)))
       fns))
    (line)
    (for-each
     (lambda (e)
       (field `(export ,(car e)
                       (,(cond [(fn? (cdr e)) 'func]
                               [(tagdef? (cdr e)) 'tag]
                               [(gvar? (cdr e)) 'global]
                               [(tabledef? (cdr e)) 'table]
                               [else 'memory])
                        ,(cdr e)))))
     (reverse *exports*))
    ;; the functions that a reference is taken of, of those that the
    ;; module holds: a global that nothing reaches may have named one
    (let ([held (filter (lambda (f) (memq f fns)) (reverse *ref-fns*))])
      (when (pair? held)
        (field `(elem declare func ,@held))))
    ;; elements kept aside
    (for-each
     (lambda (e)
       (when (elemdef? e)
         (field `(elem ,e func ,@(elemdef-fns e)))))
     others)
    ;; what is in a table as the module starts
    (for-each
     (lambda (t)
       (when (tabledef? t)
         (for-each
          (lambda (p)
            (field `(elem (table ,t)
                          (,(if (tabledef-wide? t) 'i64.const 'i32.const)
                           ,(car p))
                          func ,@(cdr p))))
          (reverse (tabledef-placed t)))))
     others)
    ;; what runs as an instance is made; where the memory is shared, the
    ;; start that fills it calls this one after
    (when (and *start* (not *shared-memory*))
      (field `(start ,*start*)))
    ;; data kept aside
    (for-each
     (lambda (d)
       (when (aside? d)
         (line "  (data " (wat-atom d))
         (for-each (lambda (piece) (line "    " (wat-string piece)))
                   (data-pieces (aside-bytes d)))
         (line "  )")))
     others)
    ;; the table's functions, from place 1 on, a few to a line
    (when (pair? *table-fns*)
      (display (format "  (elem (table ~a) (i32.const 1) func" fn-table)
               port)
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
    (if *shared-memory*
        (print-shared-data port (joined-segments (reverse *segments*)))
        (for-each
         (lambda (s)
           (line "  (data (i32.const " (car s) ")")
           (for-each (lambda (piece) (line "    " (wat-string piece)))
                     (data-pieces (cdr s)))
           (line "  )"))
         (joined-segments (reverse *segments*))))
    (line ")")))

;; Where a shared memory says how far it is filled: 0 not yet, 1 being
;; filled, 2 filled. The memory below 16 is no definition's.
(define memory-filled 8)

;; Writes the data of a module whose memory is shared. The data is kept
;; aside, and not put in memory as an instance is made, which would
;; write over what the threads at work have changed: the module's start
;; puts it there, in the first instance only. An instance that finds
;; another filling the memory waits for it.
(define (print-shared-data port segments)
  (define (field x)
    (display "  " port)
    (wat-write x 2 0 port)
    (newline port))
  (let ([names (map (lambda (i) (sym "$data." i))
                    (iota (length segments)))]
        [flag `(i32.const ,memory-filled)])
    (newline port)
    (display "  ;; the memory, filled once\n" port)
    (field
     `(func $memory:fill
        (if (i32.atomic.rmw.cmpxchg ,flag (i32.const 0) (i32.const 1))
            (then
             (loop $filling
               (if (i32.ne (i32.atomic.load ,flag) (i32.const 2))
                   (then
                    (drop (memory.atomic.wait32 ,flag (i32.const 1)
                                                (i64.const -1)))
                    (br $filling)))))
            (else
             ,@(map (lambda (name s)
                      `(memory.init ,name (i32.const ,(car s)) (i32.const 0)
                                    (i32.const ,(bytevector-length (cdr s)))))
                    names segments)
             (i32.atomic.store ,flag (i32.const 2))
             (drop (memory.atomic.notify ,flag (i32.const -1)))))
        ,@(map (lambda (name) `(data.drop ,name)) names)
        ,@(if *start* `((call ,*start*)) '())))
    (field '(start $memory:fill))
    (for-each
     (lambda (name s)
       (display (format "  (data ~a\n" name) port)
       (for-each (lambda (piece)
                   (display "    " port)
                   (display (wat-string piece) port)
                   (newline port))
                 (data-pieces (cdr s)))
       (display "  )\n" port))
     names segments)))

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
