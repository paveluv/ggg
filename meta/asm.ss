;;; meta/asm.ss — assembles WAT text into a wasm binary.
;;;
;;; It reads the text itself, by WAT's own rules, so that the .wat file
;;; the meta layer prints is the module's source of truth: what is
;;; assembled is what a person reads there, and what any other assembler
;;; would be given. It knows the WAT that schwa.ss prints, which is a
;;; subset: one module; functions, imports of functions, of tags and of
;;; a memory, memories, which may be shared or of 64-bit addresses,
;;; tables of references and
;;; a table's elements, globals, tags, exports, a start, data in memory
;;; or kept aside, and sections of the module's own; and instructions in
;;; folded form. The types that the collector keeps, structs and arrays,
;;; are read from one (rec ...) of (type ...)s, and come before the
;;; functions' types.

(define (asm-error fmt . args)
  (errorf 'asm "~a" (apply format fmt args)))

;;; ---------------------------------------------------------------- reading
;;; Returns the text as data: a list for each parenthesized form, a symbol
;;; for each atom, and a bytevector for each string.

(define (wat-parse str)
  (let ([n (string-length str)] [i 0])
    (define (peek) (and (< i n) (string-ref str i)))
    (define (next!) (set! i (+ i 1)))
    (define (skip-line!)
      (when (and (peek) (not (char=? (peek) #\newline)))
        (next!)
        (skip-line!)))
    ;; a block comment, which may hold others
    (define (skip-block!)
      (cond
        [(>= (+ i 1) n) (asm-error "a comment doesn't end")]
        [(and (char=? (peek) #\;) (char=? (string-ref str (+ i 1)) #\)))
         (next!) (next!)]
        [(and (char=? (peek) #\() (char=? (string-ref str (+ i 1)) #\;))
         (next!) (next!) (skip-block!) (skip-block!)]
        [else (next!) (skip-block!)]))
    (define (skip-space!)
      (let ([c (peek)])
        (cond
          [(not c) (void)]
          [(char-whitespace? c) (next!) (skip-space!)]
          [(and (char=? c #\;) (< (+ i 1) n)
                (char=? (string-ref str (+ i 1)) #\;))
           (skip-line!) (skip-space!)]
          [(and (char=? c #\() (< (+ i 1) n)
                (char=? (string-ref str (+ i 1)) #\;))
           (next!) (next!) (skip-block!) (skip-space!)]
          [else (void)])))
    (define (hex-digit c)
      (or (string->number (string c) 16)
          (asm-error "~s is not a hex digit" c)))
    (define (read-string)
      (let-values ([(out get) (open-bytevector-output-port)])
        (next!)
        (let loop ()
          (let ([c (peek)])
            (cond
              [(not c) (asm-error "a string doesn't end")]
              [(char=? c #\") (next!) (get)]
              [(char=? c #\\)
               (next!)
               (let ([e (peek)])
                 (next!)
                 (case e
                   [(#\n) (put-u8 out 10)]
                   [(#\t) (put-u8 out 9)]
                   [(#\r) (put-u8 out 13)]
                   [(#\" #\' #\\) (put-u8 out (char->integer e))]
                   [else
                    (let ([lo (peek)])
                      (next!)
                      (put-u8 out (+ (* 16 (hex-digit e))
                                     (hex-digit lo))))]))
               (loop)]
              [else
               (put-bytevector out (string->utf8 (string c)))
               (next!)
               (loop)])))))
    (define (read-atom)
      (let ([from i])
        (let loop ()
          (let ([c (peek)])
            (when (and c (not (char-whitespace? c))
                       (not (memv c '(#\( #\) #\" #\;))))
              (next!)
              (loop))))
        (string->symbol (substring str from i))))
    (define (read-list)
      (let loop ([items '()])
        (skip-space!)
        (let ([c (peek)])
          (cond
            [(not c) (asm-error "a form doesn't end")]
            [(char=? c #\)) (next!) (reverse items)]
            [else (loop (cons (read-form) items))]))))
    (define (read-form)
      (skip-space!)
      (let ([c (peek)])
        (cond
          [(not c) (asm-error "the text ends early")]
          [(char=? c #\() (next!) (read-list)]
          [(char=? c #\)) (asm-error "a ) without its (")]
          [(char=? c #\") (read-string)]
          [else (read-atom)])))
    (read-form)))

;;; ---------------------------------------------------------------- numbers

(define (atom-string x)
  (list->string (remv #\_ (string->list (symbol->string x)))))

(define (string-prefix? p s)
  (and (>= (string-length s) (string-length p))
       (string=? (substring s 0 (string-length p)) p)))

(define (parse-int x)
  (let* ([s (atom-string x)]
         [negative? (string-prefix? "-" s)]
         [s (if (or negative? (string-prefix? "+" s))
                (substring s 1 (string-length s))
                s)]
         [v (if (string-prefix? "0x" s)
                (string->number (substring s 2 (string-length s)) 16)
                (string->number s 10))])
    (unless (and v (exact? v) (integer? v))
      (asm-error "~s is not a whole number" x))
    (if negative? (- v) v)))

(define (parse-float x)
  (let ([s (atom-string x)])
    (cond
      [(member s '("inf" "+inf")) +inf.0]
      [(string=? s "-inf") -inf.0]
      [(member s '("nan" "+nan" "-nan")) +nan.0]
      [(or (string-prefix? "0x" s) (string-prefix? "-0x" s))
       (inexact (parse-int x))]
      [(string->number s 10) => inexact]
      [else (asm-error "~s is not a number" x)])))

;; Returns v as the signed number that its low `bits` bits are.
(define (wrap-signed v bits)
  (unless (and (>= v (- (expt 2 (- bits 1)))) (< v (expt 2 bits)))
    (asm-error "~s doesn't fit ~a bits" v bits))
  (if (>= v (expt 2 (- bits 1))) (- v (expt 2 bits)) v))

;;; ---------------------------------------------------------------- bytes

(define (put-uleb out n)
  (let ([b (bitwise-and n #x7f)] [rest (bitwise-arithmetic-shift-right n 7)])
    (if (zero? rest)
        (put-u8 out b)
        (begin (put-u8 out (bitwise-ior b #x80))
               (put-uleb out rest)))))

(define (put-sleb out n)
  (let ([b (bitwise-and n #x7f)] [rest (bitwise-arithmetic-shift-right n 7)])
    (if (or (and (= rest 0) (zero? (bitwise-and b #x40)))
            (and (= rest -1) (not (zero? (bitwise-and b #x40)))))
        (put-u8 out b)
        (begin (put-u8 out (bitwise-ior b #x80))
               (put-sleb out rest)))))

(define (put-bytes out bv)
  (put-uleb out (bytevector-length bv))
  (put-bytevector out bv))

(define (put-name out s) (put-bytes out (string->utf8 s)))

;; Returns the bytes that proc writes.
(define (bytes-of proc)
  (let-values ([(out get) (open-bytevector-output-port)])
    (proc out)
    (get)))

(define (put-section out id count proc)
  (unless (zero? count)
    (put-u8 out id)
    (put-bytes out (bytes-of (lambda (out) (put-uleb out count) (proc out))))))

(define (type-code t)
  (cond [(assq t type-codes) => cdr]
        [else (asm-error "~s is not a type" t)]))

;;; ---------------------------------------------------------------- the module

(define (wat-id? x)
  (and (symbol? x) (char=? (string-ref (symbol->string x) 0) #\$)))

(define (wat-id-name x)
  (let ([s (symbol->string x)])
    (substring s 1 (string-length s))))

;; A function as read: an import has the names it is imported by, and no
;; body.
(define-record-type afunc
  (fields name import exports params results locals body))

;; Returns the declarations in (param ...) or (local ...) as
;; ((name . type) ...), a name being #f where none is given.
(define (parse-decls xs)
  (if (and (pair? xs) (wat-id? (car xs)))
      (list (cons (car xs) (cadr xs)))
      (map (lambda (t) (cons #f t)) xs)))

(define (parse-func form import)
  (let* ([rest (cdr form)]
         [name (and (pair? rest) (wat-id? (car rest)) (car rest))])
    (let loop ([rest (if name (cdr rest) rest)]
               [exports '()] [params '()] [results '()] [locals '()])
      (let ([kind (and (pair? rest) (pair? (car rest)) (caar rest))])
        (case kind
          [(export)
           (loop (cdr rest) (cons (utf8->string (cadar rest)) exports)
                 params results locals)]
          [(param)
           (loop (cdr rest) exports
                 (append params (parse-decls (cdar rest))) results locals)]
          [(result)
           (loop (cdr rest) exports params (append results (cdar rest))
                 locals)]
          [(local)
           (loop (cdr rest) exports params results
                 (append locals (parse-decls (cdar rest))))]
          [else
           (make-afunc name import exports params results locals rest)])))))

;; What a try_table catches, and the byte that says each kind.
(define catch-codes
  '((catch . 0) (catch_ref . 1) (catch_all . 2) (catch_all_ref . 3)))

;; Returns where x is in the list, by eq?, or #f.
(define (index-of x xs)
  (let loop ([xs xs] [i 0])
    (cond [(null? xs) #f]
          [(eq? (car xs) x) i]
          [else (loop (cdr xs) (+ i 1))])))

;; Returns the wasm binary of a module read by wat-parse.
(define (wat-assemble module)
  (unless (and (pair? module) (eq? (car module) 'module))
    (asm-error "the text is not a module"))
  (let* ([fields (cdr module)]
         [of (lambda (kind)
               (filter (lambda (f) (and (pair? f) (eq? (car f) kind)))
                       fields))]
         [importing (lambda (kind)
                      (filter (lambda (f) (eq? (car (cadddr f)) kind))
                              (of 'import)))]
         [imported
          (map (lambda (f)
                 (parse-func (cadddr f)
                             (cons (utf8->string (cadr f))
                                   (utf8->string (caddr f)))))
               (importing 'func))]
         [memory-imports (importing 'memory)]
         [tag-imports (map cadddr (importing 'tag))]
         [tables (of 'table)]
         ;; a table that is imported comes first
         [table-imports (importing 'table)]
         [table-names (map (lambda (t)
                             (and (pair? (cdr t)) (wat-id? (cadr t))
                                  (cadr t)))
                           (append (map cadddr table-imports) tables))]
         ;; data that is kept aside has a name, or nothing, where data
         ;; in memory has its address
         [datas (of 'data)]
         [data-names (map (lambda (d)
                            (and (pair? (cdr d)) (wat-id? (cadr d)) (cadr d)))
                          datas)]
         [defined (map (lambda (f) (parse-func f #f)) (of 'func))]
         [funcs (append imported defined)]
         [func-names (map afunc-name funcs)]
         [globals (of 'global)]
         ;; the globals that are imported come first
         [global-imports (importing 'global)]
         [global-names (map (lambda (g) (and (wat-id? (cadr g)) (cadr g)))
                            (append (map cadddr global-imports) globals))]
         ;; elements, by where they are written: a name is of ones kept
         ;; aside
         [elems (of 'elem)]
         [elem-names (map (lambda (e)
                            (and (pair? (cdr e)) (wat-id? (cadr e)) (cadr e)))
                          elems)]
         [memories (of 'memory)]
         ;; a memory that is imported comes first; the module's own has
         ;; no name
         [memory-names (map (lambda (m)
                              (and (pair? (cdr m)) (wat-id? (cadr m))
                                   (cadr m)))
                            (append (map cadddr memory-imports) memories))]
         ;; the tags that are imported come first
         [tags (append tag-imports (of 'tag))]
         [tag-names (map (lambda (t) (and (wat-id? (cadr t)) (cadr t))) tags)]
         ;; the collector's types, as (name . what it is): the ones in
         ;; (rec ...), and any written by themselves
         [gc-types (map (lambda (t) (list (cadr t) (caddr t)))
                        (append (apply append (map cdr (of 'rec)))
                                (of 'type)))]
         ;; how many types each group of them has, a type that is
         ;; written by itself being a group of one: a type is its
         ;; group, to the engine
         [gc-groups (append (map (lambda (r) (length (cdr r))) (of 'rec))
                            (map (lambda (t) 1) (of 'type)))]
         [types '()])
    ;; the index of a type, (parameter-types . result-types), added to
    ;; the types if it is new
    (define (sig-index! sig)
      (or
       ;; a type that is named and is this very signature: a reference
       ;; to a function of it is then to the functions that have it
       (let loop ([ts gc-types] [i 0])
         (cond
           [(null? ts) #f]
           [(and (eq? (car (cadar ts)) 'func)
                 (equal? (func-type-sig (cadar ts)) sig))
            i]
           [else (loop (cdr ts) (+ i 1))]))
       (let loop ([ts types] [i (length gc-types)])
         (cond
           [(null? ts) (set! types (append types (list sig))) i]
           [(equal? (car ts) sig) i]
           [else (loop (cdr ts) (+ i 1))]))))
    ;; (func (param ...) (result ...)) as (parameter-types . result-types)
    (define (func-type-sig what)
      (define (of kind)
        (apply append
               (map cdr (filter (lambda (x) (and (pair? x) (eq? (car x) kind)))
                                (cdr what)))))
      (cons (of 'param) (of 'result)))
    ;; the number of one of the collector's types
    (define (gc-index x)
      (if (wat-id? x)
          (let loop ([ts gc-types] [i 0])
            (cond [(null? ts) (asm-error "the type ~s is not defined" x)]
                  [(eq? (caar ts) x) i]
                  [else (loop (cdr ts) (+ i 1))]))
          (parse-int x)))
    ;; what a reference is to, written: a type by its number, or a kind
    (define (put-heap out x)
      (if (wat-id? x)
          (put-sleb out (gc-index x))
          (put-u8 out (case x
                        [(func) #x70]
                        [(extern) #x6f]
                        [(exn) #x69]
                        [(any) #x6e]
                        [(eq) #x6d]
                        [(i31) #x6c]
                        [(struct) #x6b]
                        [(array) #x6a]
                        [(none) #x71]
                        [(noextern) #x72]
                        [(nofunc) #x73]
                        [else
                         (asm-error "~s is not a kind of reference" x)]))))
    ;; a value's type, written: a type's name, or (ref null x), or (ref x)
    (define (put-valtype out t)
      (cond
        [(symbol? t) (put-u8 out (type-code t))]
        [(and (pair? t) (eq? (car t) 'ref))
         (cond
           [(eq? (cadr t) 'null) (put-u8 out #x63) (put-heap out (caddr t))]
           [else (put-u8 out #x64) (put-heap out (cadr t))])]
        [else (asm-error "~s is not a type" t)]))
    ;; a field's or an element's type, written, and that it can be set:
    ;; (mut type), where the type may be an i8 or an i16
    (define (put-field out f)
      (let* ([mut? (and (pair? f) (eq? (car f) 'mut))]
             [t (if mut? (cadr f) f)])
        (case t
          [(i8) (put-u8 out #x78)]
          [(i16) (put-u8 out #x77)]
          [else (put-valtype out t)])
        (put-u8 out (if mut? 1 0))))
    (define (type-index! f)
      (sig-index! (cons (map cdr (afunc-params f)) (afunc-results f))))
    (define (index who x names)
      (cond [(wat-id? x) (or (index-of x names)
                         (asm-error "~a ~s is not defined" who x))]
            [else (parse-int x)]))
    (define (func-index x) (index "the function" x func-names))
    (define (global-index x) (index "the global" x global-names))
    (define (tag-index x) (index "the tag" x tag-names))
    (define (data-index x) (index "the data" x data-names))
    (define (table-index x) (index "the table" x table-names))
    (define (memory-index x) (index "the memory" x memory-names))
    (define (elem-index x) (index "the elements" x elem-names))
    ;; what a reference is to, as ref.null says it
    ;; writes a memory's limits: its pages, its most if it says, whether
    ;; it is shared, and whether its addresses are i64
    (define (put-limits out parts)
      (let* ([atoms (filter (lambda (x) (and (symbol? x) (not (wat-id? x))))
                            parts)]
             [shared? (and (memq 'shared atoms) #t)]
             [wide? (and (memq 'i64 atoms) #t)]
             [pages (map parse-int (remq 'i64 (remq 'shared atoms)))])
        (when (and shared? (null? (cdr pages)))
          (asm-error "a shared memory says its most pages"))
        (put-u8 out (+ (if (null? (cdr pages)) 0 1)
                       (if shared? 2 0)
                       (if wide? 4 0)))
        (for-each (lambda (n) (put-uleb out n)) pages)))

    ;; writes a table's type, from (table $name size most type): the
    ;; name and the most being left out or not
    (define (put-table out t)
      (let* ([parts (filter (lambda (x) (not (wat-id? x))) (cdr t))]
             [wide? (eq? (car parts) 'i64)]
             [parts (if wide? (cdr parts) parts)]
             [sizes (map parse-int
                         (list-head parts (- (length parts) 1)))])
        (put-valtype out (car (last-pair parts)))
        (put-u8 out (+ (if (null? (cdr sizes)) 0 1)
                       (if wide? 4 0)))
        (for-each (lambda (n) (put-uleb out n)) sizes)))

    ;; -- instructions
    (define (put-instr out x locals labels)
      (define (put-all forms labels)
        (for-each (lambda (f) (put-instr out f locals labels)) forms))
      ;; splits what follows a block's head: its label, its results'
      ;; types and its body
      (define (block-parts rest)
        (let* ([label (and (pair? rest) (wat-id? (car rest)) (car rest))]
               [rest (if label (cdr rest) rest)]
               [results (and (pair? rest) (pair? (car rest))
                             (eq? (caar rest) 'result)
                             (cdar rest))])
          (values label (or results '()) (if results (cdr rest) rest))))
      ;; a block of no result or one says so itself; one of several names
      ;; the type of a function that returns them
      (define (put-block-type results)
        (cond
          [(null? results) (put-u8 out #x40)]
          [(null? (cdr results)) (put-valtype out (car results))]
          [else (put-sleb out (sig-index! (cons '() results)))]))
      (cond
        [(symbol? x) (put-op out x '() locals labels)]
        [(not (pair? x)) (asm-error "~s is not an instruction" x)]
        [(memq (car x) '(block loop))
         (let-values ([(label result body) (block-parts (cdr x))])
           (put-u8 out (cdr (assq (car x) plain-opcodes)))
           (put-block-type result)
           (put-all body (cons label labels))
           (put-u8 out #x0b))]
        ;; a select that says its type: (select (result t) a b test)
        [(and (eq? (car x) 'select) (pair? (cdr x)) (pair? (cadr x))
              (eq? (caadr x) 'result))
         (put-all (cddr x) labels)
         (put-u8 out #x1c)
         (put-uleb out (length (cdadr x)))
         (for-each (lambda (t) (put-valtype out t)) (cdadr x))]
        ;; a test or a cast says the type of reference it is for:
        ;; (ref.test (ref x) r), (ref.cast (ref null x) r)
        ;; a jump on a cast says both types, the reference's and the
        ;; one it is cast to: (br_on_cast $l (ref null x) (ref y) r)
        [(memq (car x) '(br_on_cast br_on_cast_fail))
         (let* ([from (caddr x)]
                [to (cadddr x)]
                [null? (lambda (t) (eq? (cadr t) 'null))]
                [heap (lambda (t) (car (last-pair t)))])
           (put-all (cddddr x) labels)
           (put-u8 out #xfb)
           (put-u8 out (if (eq? (car x) 'br_on_cast) #x18 #x19))
           (put-u8 out (+ (if (null? from) 1 0) (if (null? to) 2 0)))
           (put-uleb out (or (index-of (cadr x) labels)
                             (asm-error "no label ~s here" (cadr x))))
           (put-heap out (heap from))
           (put-heap out (heap to)))]
        [(memq (car x) '(ref.test ref.cast))
         (let* ([type (cadr x)]
                [null? (eq? (cadr type) 'null)])
           (put-all (cddr x) labels)
           (put-u8 out #xfb)
           (put-u8 out (+ (if (eq? (car x) 'ref.test) #x14 #x16)
                          (if null? 1 0)))
           (put-heap out (if null? (caddr type) (cadr type))))]
        [(eq? (car x) 'try_table)
         ;; after its head, what it catches: each a kind, a tag unless
         ;; it catches all, and a label of a block around the try_table
         (let-values ([(label result rest) (block-parts (cdr x))])
           (let loop ([rest rest] [catches '()])
             (cond
               [(and (pair? rest) (pair? (car rest))
                     (assq (caar rest) catch-codes))
                (loop (cdr rest) (cons (car rest) catches))]
               [else
                (put-u8 out (cdr (assq 'try_table plain-opcodes)))
                (put-block-type result)
                (put-uleb out (length catches))
                (for-each
                 (lambda (c)
                   (put-u8 out (cdr (assq (car c) catch-codes)))
                   (when (memq (car c) '(catch catch_ref))
                     (put-uleb out (tag-index (cadr c))))
                   (let ([l (car (last-pair c))])
                     (put-uleb out
                               (or (index-of l labels)
                                   (asm-error "no label ~s here" l)))))
                 (reverse catches))
                (put-all rest (cons label labels))
                (put-u8 out #x0b)])))]
        [(eq? (car x) 'if)
         (let-values ([(label result rest) (block-parts (cdr x))])
           (let loop ([rest rest])
             (cond
               [(null? rest) (asm-error "an if has no then: ~s" x)]
               [(and (pair? (car rest)) (eq? (caar rest) 'then))
                (put-u8 out #x04)
                (put-block-type result)
                (put-all (cdar rest) (cons label labels))
                (when (pair? (cdr rest))
                  (unless (eq? (caadr rest) 'else)
                    (asm-error "after a then comes an else: ~s" x))
                  (put-u8 out #x05)
                  (put-all (cdadr rest) (cons label labels)))
                (put-u8 out #x0b)]
               [else (put-instr out (car rest) locals labels)
                     (loop (cdr rest))])))]
        [(memq (car x) '(call_indirect return_call_indirect))
         ;; its type is written out, (param ...) (result ...); then come
         ;; its operands, the function's place in the table last
         ;; a table's name may come first: the first table if none does
         (let loop ([rest (if (and (pair? (cdr x)) (wat-id? (cadr x)))
                              (cddr x)
                              (cdr x))]
                    [params '()] [results '()])
           (cond
             [(and (pair? rest) (pair? (car rest))
                   (eq? (caar rest) 'param))
              (loop (cdr rest) (append params (cdar rest)) results)]
             [(and (pair? rest) (pair? (car rest))
                   (eq? (caar rest) 'result))
              (loop (cdr rest) params (append results (cdar rest)))]
             [else
              (put-all rest labels)
              (put-u8 out (cdr (assq (car x) plain-opcodes)))
              (put-uleb out (sig-index! (cons params results)))
              (put-uleb out (if (and (pair? (cdr x)) (wat-id? (cadr x)))
                                (table-index (cadr x))
                                0))]))]
        [else
         ;; folded: the atoms after the head are its immediates, and the
         ;; forms after those its operands, which come first
         (let loop ([rest (cdr x)] [immediates '()])
           (if (and (pair? rest) (not (pair? (car rest))))
               (loop (cdr rest) (cons (car rest) immediates))
               (begin
                 (put-all rest labels)
                 (put-op out (car x) (reverse immediates) locals
                         labels))))]))

    (define (put-op out name immediates locals labels)
      (define (one)
        (unless (and (pair? immediates) (null? (cdr immediates)))
          (asm-error "~s takes one immediate, not ~s" name immediates))
        (car immediates))
      (define (label-index x)
        (if (wat-id? x)
            (or (index-of x labels) (asm-error "no label ~s here" x))
            (parse-int x)))
      (define (put-opcode code)
        (if (pair? code)
            (for-each (lambda (b) (put-u8 out b)) code)
            (put-u8 out code)))
      (define (plain) (put-u8 out (cdr (assq name plain-opcodes))))
      ;; splits immediates into a memarg's alignment (its log2, the
      ;; instruction's own unless align= says) and offset, and the rest
      ;; a memarg's alignment and offset written, with the memory that
      ;; is meant if it is another than the first: a bit in the
      ;; alignment says that the memory's number follows
      (define (put-memarg align offset memory)
        (put-uleb out (if memory (+ align 64) align))
        (when memory (put-uleb out memory))
        (put-uleb out offset))
      ;; the memory that immediates begin with, if they name one, as its
      ;; number, and the rest of them
      (define (memory-first xs)
        (if (and (pair? xs) (wat-id? (car xs)))
            (values (memory-index (car xs)) (cdr xs))
            (values #f xs)))
      (define (memarg xs natural)
        (let loop ([xs xs] [align natural] [offset 0])
          (let ([s (and (pair? xs) (symbol->string (car xs)))])
            (define (value p)
              (parse-int
               (string->symbol
                (substring s (string-length p) (string-length s)))))
            (cond
              [(and s (string-prefix? "offset=" s))
               (loop (cdr xs) align (value "offset="))]
              [(and s (string-prefix? "align=" s))
               (loop (cdr xs) (- (integer-length (value "align=")) 1)
                     offset)]
              [else (values align offset xs)]))))
      (cond
        ;; of another memory than the first, which is named
        [(and (pair? immediates)
              (memq name '(memory.size memory.grow memory.fill memory.copy)))
         (case name
           [(memory.size) (put-u8 out #x3f)]
           [(memory.grow) (put-u8 out #x40)]
           [(memory.fill) (put-opcode '(#xfc 11))]
           [else (put-opcode '(#xfc 10))])
         (unless (= (length immediates) (if (eq? name 'memory.copy) 2 1))
           (asm-error "~s names ~s" name immediates))
         (for-each (lambda (m) (put-uleb out (memory-index m))) immediates)]
        [(hashtable-ref *instrs* name #f)
         => (lambda (row)
              (unless (null? immediates)
                (asm-error "~s takes no immediates, not ~s" name
                           immediates))
              (put-opcode (vector-ref row 0)))]
        [(hashtable-ref *memory-instrs* name #f)
         => (lambda (row)
              (let*-values ([(memory immediates) (memory-first immediates)]
                            [(align offset rest)
                             (memarg immediates (vector-ref row 2))])
                (unless (null? rest)
                  (asm-error "~s is not a memarg" (car rest)))
                (put-opcode (vector-ref row 0))
                (put-memarg align offset memory)))]
        [(hashtable-ref *atomic-instrs* name #f)
         => (lambda (row)
              (let*-values ([(memory immediates) (memory-first immediates)]
                            [(align offset rest)
                             (memarg immediates (vector-ref row 3))])
                (unless (null? rest)
                  (asm-error "~s is not a memarg" (car rest)))
                (put-opcode (vector-ref row 0))
                (put-memarg align offset memory)))]
        ;; one lane of a vector: after a memarg, if it goes to memory
        [(hashtable-ref *lane-instrs* name #f)
         => (lambda (row)
              (let*-values ([(memory immediates)
                             (if (vector-ref row 4)
                                 (memory-first immediates)
                                 (values #f immediates))]
                            [(align offset rest)
                             (memarg immediates (or (vector-ref row 4) 0))])
                (unless (and (pair? rest) (null? (cdr rest)))
                  (asm-error "~s takes a lane, not ~s" name rest))
                (put-opcode (vector-ref row 0))
                (when (vector-ref row 4)
                  (put-memarg align offset memory))
                (put-u8 out (parse-int (car rest)))))]
        [else
         (case name
           [(i32.const) (plain) (put-sleb out (wrap-signed (parse-int (one))
                                                           32))]
           [(i64.const) (plain) (put-sleb out (wrap-signed (parse-int (one))
                                                           64))]
           [(f32.const)
            (plain)
            (let ([bv (make-bytevector 4)])
              (bytevector-ieee-single-set! bv 0 (parse-float (one)) 'little)
              (put-bytevector out bv))]
           [(f64.const)
            (plain)
            (let ([bv (make-bytevector 8)])
              (bytevector-ieee-double-set! bv 0 (parse-float (one)) 'little)
              (put-bytevector out bv))]
           [(local.get local.set local.tee)
            (plain)
            (put-uleb out (index "the local" (one) locals))]
           [(global.get global.set) (plain)
                                    (put-uleb out (global-index (one)))]
           [(call return_call) (plain) (put-uleb out (func-index (one)))]
           [(throw) (plain) (put-uleb out (tag-index (one)))]
           [(ref.null) (put-u8 out #xd0) (put-heap out (one))]
           [(ref.as_non_null)
            (unless (null? immediates)
              (asm-error "ref.as_non_null takes no immediates"))
            (put-u8 out #xd4)]
           [(br_on_null) (put-u8 out #xd5) (put-uleb out (label-index (one)))]
           [(br_on_non_null)
            (put-u8 out #xd6)
            (put-uleb out (label-index (one)))]
           ;; a call through a reference that says its signature
           [(call_ref) (put-u8 out #x14) (put-uleb out (gc-index (one)))]
           [(return_call_ref)
            (put-u8 out #x15)
            (put-uleb out (gc-index (one)))]
           ;; the instructions that name one of the collector's types
           [(struct.new struct.new_default array.new array.new_default
             array.get array.get_s array.get_u array.set array.fill)
            (put-u8 out #xfb)
            (put-u8 out (cdr (assq name
                                   '((struct.new . #x00)
                                     (struct.new_default . #x01)
                                     (array.new . #x06)
                                     (array.new_default . #x07)
                                     (array.get . #x0b)
                                     (array.get_s . #x0c)
                                     (array.get_u . #x0d)
                                     (array.set . #x0e)
                                     (array.fill . #x10)))))
            (put-uleb out (gc-index (one)))]
           ;; and a field of one by its number, the elements that are
           ;; given, or a second type
           [(struct.get struct.get_s struct.get_u struct.set array.new_fixed
             array.copy array.new_data array.new_elem array.init_data
             array.init_elem)
            (unless (= (length immediates) 2)
              (asm-error "~s takes two immediates, not ~s" name immediates))
            (put-u8 out #xfb)
            (put-u8 out (cdr (assq name
                                   '((struct.get . #x02)
                                     (struct.get_s . #x03)
                                     (struct.get_u . #x04)
                                     (struct.set . #x05)
                                     (array.new_fixed . #x08)
                                     (array.new_data . #x09)
                                     (array.new_elem . #x0a)
                                     (array.copy . #x11)
                                     (array.init_data . #x12)
                                     (array.init_elem . #x13)))))
            (put-uleb out (gc-index (car immediates)))
            (put-uleb out
                      (case name
                        [(array.copy) (gc-index (cadr immediates))]
                        [(array.new_data array.init_data)
                         (data-index (cadr immediates))]
                        [(array.new_elem array.init_elem)
                         (elem-index (cadr immediates))]
                        [else (parse-int (cadr immediates))]))]
           [(ref.is_null)
            (unless (null? immediates)
              (asm-error "ref.is_null takes no immediates"))
            (put-u8 out #xd1)]
           [(ref.func) (put-u8 out #xd2) (put-uleb out (func-index (one)))]
           [(table.get) (put-u8 out #x25) (put-uleb out (table-index (one)))]
           [(table.set) (put-u8 out #x26) (put-uleb out (table-index (one)))]
           [(table.grow)
            (put-opcode '(#xfc 15))
            (put-uleb out (table-index (one)))]
           [(table.size)
            (put-opcode '(#xfc 16))
            (put-uleb out (table-index (one)))]
           [(table.fill)
            (put-opcode '(#xfc 17))
            (put-uleb out (table-index (one)))]
           [(table.copy)
            (unless (= (length immediates) 2)
              (asm-error "table.copy names two tables, not ~s" immediates))
            (put-opcode '(#xfc 14))
            (for-each (lambda (t) (put-uleb out (table-index t)))
                      immediates)]
           ;; elements kept aside, put in a table, and let go
           [(table.init)
            (unless (= (length immediates) 2)
              (asm-error "table.init names a table and elements, not ~s"
                         immediates))
            (put-opcode '(#xfc 12))
            (put-uleb out (elem-index (cadr immediates)))
            (put-uleb out (table-index (car immediates)))]
           [(elem.drop)
            (put-opcode '(#xfc 13))
            (put-uleb out (elem-index (one)))]
           ;; data that is kept aside, put in memory, and let go
           ;; (memory.init $data ...), or (memory.init $memory $data ...)
           [(memory.init)
            (put-opcode '(#xfc 8))
            (put-uleb out (data-index (car (last-pair immediates))))
            (put-uleb out (if (null? (cdr immediates))
                              0
                              (memory-index (car immediates))))]
           [(data.drop)
            (put-opcode '(#xfc 9))
            (put-uleb out (data-index (one)))]
           [(v128.const)
            ;; a shape, and a number for each of its lanes
            (let ([shape (and (pair? immediates)
                              (assq (car immediates) simd-shapes))]
                  [bv (make-bytevector 16 0)])
              (unless (and shape
                           (= (length (cdr immediates)) (cadr shape)))
                (asm-error "v128.const takes a shape and its lanes, not ~s"
                           immediates))
              (let ([size (caddr shape)] [float? (cadddr shape)])
                (let loop ([xs (cdr immediates)] [at 0])
                  (unless (null? xs)
                    (cond
                      [(and float? (= size 4))
                       (bytevector-ieee-single-set!
                        bv at (parse-float (car xs)) 'little)]
                      [float?
                       (bytevector-ieee-double-set!
                        bv at (parse-float (car xs)) 'little)]
                      [else
                       (bytevector-sint-set!
                        bv at (wrap-signed (parse-int (car xs)) (* 8 size))
                        'little size)])
                    (loop (cdr xs) (+ at size)))))
              (put-opcode (simd-code (cdr (assq name simd-specials))))
              (put-bytevector out bv))]
           [(i8x16.shuffle)
            (unless (= (length immediates) 16)
              (asm-error "i8x16.shuffle takes sixteen lanes, not ~s"
                         immediates))
            (put-opcode (simd-code (cdr (assq name simd-specials))))
            (for-each (lambda (l) (put-u8 out (parse-int l))) immediates)]
           [(br br_if) (plain) (put-uleb out (label-index (one)))]
           [(br_table)
            (plain)
            (put-uleb out (- (length immediates) 1))
            (for-each (lambda (l) (put-uleb out (label-index l)))
                      immediates)]
           [(return drop select throw_ref)
            (unless (null? immediates)
              (asm-error "~s takes no immediates" name))
            (plain)]
           [else (asm-error "~s is not an instruction this assembler knows"
                            name)])]))

    ;; -- a function's code: its locals in runs of one type, then its body
    (define (put-code out f)
      (let ([locals (map car (append (afunc-params f) (afunc-locals f)))])
        (let loop ([ls (map cdr (afunc-locals f))] [runs '()])
          (cond
            [(null? ls)
             (put-uleb out (length runs))
             (for-each (lambda (r)
                         (put-uleb out (cdr r))
                         (put-valtype out (car r)))
                       (reverse runs))]
            [(and (pair? runs) (equal? (caar runs) (car ls)))
             (loop (cdr ls) (cons (cons (car ls) (+ 1 (cdar runs)))
                                  (cdr runs)))]
            [else (loop (cdr ls) (cons (cons (car ls) 1) runs))]))
        (for-each (lambda (x) (put-instr out x locals '())) (afunc-body f))
        (put-u8 out #x0b)))

    (define (put-const-expr out x)
      (put-instr out x '() '())
      (put-u8 out #x0b))

    ;; the exports: (kind name index), from the functions' and the
    ;; memory's own (export ...) and the module's
    (define exports
      (append
       (let loop ([fs funcs] [i 0])
         (if (null? fs)
             '()
             (append (map (lambda (e) (list 0 e i))
                          (reverse (afunc-exports (car fs))))
                     (loop (cdr fs) (+ i 1)))))
       (apply append
              (map (lambda (m)
                     (map (lambda (e) (list 2 (utf8->string (cadr e)) 0))
                          (filter (lambda (x)
                                    (and (pair? x) (eq? (car x) 'export)))
                                  (cdr m))))
                   memories))
       (map (lambda (e)
              (let ([what (caddr e)] [name (utf8->string (cadr e))])
                (case (car what)
                  [(func) (list 0 name (func-index (cadr what)))]
                  [(memory) (list 2 name (memory-index (cadr what)))]
                  [(global) (list 3 name (global-index (cadr what)))]
                  [(tag) (list 4 name (tag-index (cadr what)))]
                  [(table) (list 1 name (table-index (cadr what)))]
                  [else (asm-error "~s can't be exported" what)])))
            (of 'export))))

    ;; the code is made before the types are written, since a call
    ;; through the table may bring a type that no function has
    (let* ([type-indexes (map type-index! funcs)]
           ;; a tag's type is a function's that takes what it carries
           [tag-types
            (map (lambda (t)
                   (sig-index!
                    (cons (apply append
                                 (map (lambda (x)
                                        (if (and (pair? x)
                                                 (eq? (car x) 'param))
                                            (cdr x)
                                            '()))
                                      (cdr t)))
                          '())))
                 tags)]
           [codes (map (lambda (f)
                         (bytes-of (lambda (out) (put-code out f))))
                       defined)]
           ;; where each group of the collector's types begins among
           ;; them, with how many it has
           [group-starts (let loop ([groups gc-groups] [i 0])
                           (if (null? groups)
                               '()
                               (cons (cons i (car groups))
                                     (loop (cdr groups) (+ i (car groups))))))]
           [type-at 0])
      (bytes-of
       (lambda (out)
         (put-bytevector out #vu8(0 #x61 #x73 #x6d 1 0 0 0))
         ;; types: the collector's, in the groups they are written in,
         ;; each of types that refer to one another, and then the
         ;; functions'
         (put-section
          out 1 (+ (length gc-groups) (length types))
          (lambda (out)
            (unless (null? gc-types)
              (for-each
               (lambda (t)
                 ;; the type that begins a group says how many it has
                 (let ([group (assv type-at group-starts)])
                   (when group
                     (put-u8 out #x4e)
                     (put-uleb out (cdr group))))
                 (set! type-at (+ type-at 1))
                 (let comp ([what (cadr t)])
                   (case (car what)
                     ;; (sub $other what) is a kind of another, and
                     ;; (sub what) one that others may be kinds of
                     [(sub)
                      (put-u8 out #x50)
                      (cond
                        [(wat-id? (cadr what))
                         (put-uleb out 1)
                         (put-uleb out (gc-index (cadr what)))
                         (comp (caddr what))]
                        [else (put-uleb out 0)
                              (comp (cadr what))])]
                     [(struct)
                      (put-u8 out #x5f)
                      (put-uleb out (length (cdr what)))
                      (for-each
                       (lambda (f) (put-field out (car (last-pair f))))
                       (cdr what))]
                     [(array)
                      (put-u8 out #x5e)
                      (put-field out (cadr what))]
                     [(func)
                      (let ([sig (func-type-sig what)])
                        (put-u8 out #x60)
                        (put-uleb out (length (car sig)))
                        (for-each (lambda (t) (put-valtype out t)) (car sig))
                        (put-uleb out (length (cdr sig)))
                        (for-each (lambda (t) (put-valtype out t))
                                  (cdr sig)))]
                     [else (asm-error "~s is not a type" what)])))
               gc-types))
            (for-each
             (lambda (sig)
               (put-u8 out #x60)
               (put-uleb out (length (car sig)))
               (for-each (lambda (t) (put-valtype out t)) (car sig))
               (put-uleb out (length (cdr sig)))
               (for-each (lambda (t) (put-valtype out t)) (cdr sig)))
             types)))
         ;; imports
         (put-section
          out 2 (+ (length imported) (length table-imports)
                   (length memory-imports) (length tag-imports)
                   (length global-imports))
          (lambda (out)
            (for-each
             (lambda (f ti)
               (put-name out (car (afunc-import f)))
               (put-name out (cdr (afunc-import f)))
               (put-u8 out 0)
               (put-uleb out ti))
             imported (list-head type-indexes (length imported)))
            (for-each
             (lambda (t)
               (put-name out (utf8->string (cadr t)))
               (put-name out (utf8->string (caddr t)))
               (put-u8 out 1)
               (put-table out (cadddr t)))
             table-imports)
            (for-each
             (lambda (m)
               (put-name out (utf8->string (cadr m)))
               (put-name out (utf8->string (caddr m)))
               (put-u8 out 2)
               (put-limits out (cdr (cadddr m))))
             memory-imports)
            (for-each
             (lambda (t ti)
               (put-name out (utf8->string (cadr t)))
               (put-name out (utf8->string (caddr t)))
               (put-u8 out 4)
               (put-u8 out 0)
               (put-uleb out ti))
             (importing 'tag)
             (list-head tag-types (length tag-imports)))
            (for-each
             (lambda (g)
               (let* ([type (caddr (cadddr g))]
                      [mut? (and (pair? type) (eq? (car type) 'mut))])
                 (put-name out (utf8->string (cadr g)))
                 (put-name out (utf8->string (caddr g)))
                 (put-u8 out 3)
                 (put-valtype out (if mut? (cadr type) type))
                 (put-u8 out (if mut? 1 0))))
             global-imports)))
         ;; functions
         (put-section
          out 3 (length defined)
          (lambda (out)
            (for-each (lambda (ti) (put-uleb out ti))
                      (list-tail type-indexes (length imported)))))
         ;; the tables that the module makes
         (put-section
          out 4 (length tables)
          (lambda (out)
            (for-each (lambda (t) (put-table out t)) tables)))
         ;; memory
         (put-section
          out 5 (length memories)
          (lambda (out)
            (for-each (lambda (m) (put-limits out (cdr m))) memories)))
         ;; tags
         (put-section
          out 13 (- (length tags) (length tag-imports))
          (lambda (out)
            (for-each (lambda (ti) (put-u8 out 0) (put-uleb out ti))
                      (list-tail tag-types (length tag-imports)))))
         ;; globals
         (put-section
          out 6 (length globals)
          (lambda (out)
            (for-each
             (lambda (g)
               (let* ([rest (if (wat-id? (cadr g)) (cddr g) (cdr g))]
                      [type (car rest)]
                      [mut? (and (pair? type) (eq? (car type) 'mut))])
                 (put-valtype out (if mut? (cadr type) type))
                 (put-u8 out (if mut? 1 0))
                 (put-const-expr out (cadr rest))))
             globals)))
         ;; exports
         (put-section
          out 7 (length exports)
          (lambda (out)
            (for-each
             (lambda (e)
               (put-name out (cadr e))
               (put-u8 out (car e))
               (put-uleb out (caddr e)))
             exports)))
         ;; the function that runs as an instance is made
         (for-each
          (lambda (start)
            (put-u8 out 8)
            (put-bytes out
                       (bytes-of
                        (lambda (out)
                          (put-uleb out (func-index (cadr start)))))))
          (of 'start))
         ;; a table's elements: (elem (i32.const at) func $f ...), in
         ;; the first table, or (elem (table $t) (i32.const at) func $f
         ;; ...), in the one named
         (put-section
          out 9 (length elems)
          (lambda (out)
            (for-each
             (lambda (e name)
               (let* ([table (and (pair? (cadr e)) (eq? (caadr e) 'table)
                                  (table-index (cadadr e)))]
                      [rest (if table (cddr e) (cdr e))]
                      [fs (filter (lambda (x) (not (eq? x 'func)))
                                  (cdr rest))])
                 (cond
                   ;; (elem declare func $f ...) only says that the
                   ;; functions are ones a reference is taken of
                   [(eq? (cadr e) 'declare) (put-u8 out 3) (put-u8 out 0)]
                   ;; (elem $name func $f ...) keeps them aside
                   [name (put-u8 out 1) (put-u8 out 0)]
                   ;; a table that is not the first is said, and then
                   ;; that the elements are functions
                   [(and table (> table 0))
                    (put-u8 out 2)
                    (put-uleb out table)
                    (put-const-expr out (car rest))
                    (put-u8 out 0)]
                   [else (put-u8 out 0)
                         (put-const-expr out (car rest))])
                 (put-uleb out (length fs))
                 (for-each (lambda (f) (put-uleb out (func-index f))) fs)))
             elems elem-names)))
         ;; how many pieces of data there are, said ahead of the code
         ;; that names them
         (when (exists values data-names)
           (put-u8 out 12)
           (put-bytes out
                      (bytes-of
                       (lambda (out) (put-uleb out (length datas))))))
         ;; code
         (put-section
          out 10 (length defined)
          (lambda (out)
            (for-each (lambda (code) (put-bytes out code)) codes)))
         ;; data: each piece's strings, one after another, in memory at
         ;; its address or kept aside
         (put-section
          out 11 (length datas)
          (lambda (out)
            (for-each
             (lambda (d name)
               (let* ([rest (if name (cddr d) (cdr d))]
                      [aside? (not (and (pair? rest) (pair? (car rest))))])
                 (cond
                   [aside? (put-u8 out 1)]
                   [else (put-u8 out 0)
                         (put-const-expr out (car rest))])
                 (put-bytes out
                            (bytes-of
                             (lambda (out)
                               (for-each (lambda (s) (put-bytevector out s))
                                         (if aside? rest (cdr rest))))))))
             datas data-names)))
         ;; the module's own sections: (@custom "name" "bytes")
         (for-each
          (lambda (c)
            (put-u8 out 0)
            (put-bytes out
                       (bytes-of
                        (lambda (out)
                          (put-name out (utf8->string (cadr c)))
                          (for-each (lambda (s) (put-bytevector out s))
                                    (cddr c))))))
          (of '@custom))
         ;; the functions' names, and their locals' too, for a
         ;; debugger, where the build asked to keep those
         (put-u8 out 0)
         (put-bytes
          out
          (bytes-of
           (lambda (out)
             (define (put-names out names)
               (let ([named (filter cdr
                                    (let loop ([ns names] [i 0])
                                      (if (null? ns)
                                          '()
                                          (cons (cons i (car ns))
                                                (loop (cdr ns) (+ i 1))))))])
                 (put-uleb out (length named))
                 (for-each (lambda (n)
                             (put-uleb out (car n))
                             (put-name out (wat-id-name (cdr n))))
                           named)))
             (put-name out "name")
             (put-u8 out 1)
             (put-bytes out
                        (bytes-of (lambda (out)
                                    (put-names out func-names))))
             (when *variable-names*
               (put-u8 out 2)
               (put-bytes
                out
                (bytes-of
                 (lambda (out)
                   (put-uleb out (length defined))
                   (let loop ([fs defined] [i (length imported)])
                     (unless (null? fs)
                       (put-uleb out i)
                       (put-names out
                                  (map car
                                       (append (afunc-params (car fs))
                                               (afunc-locals (car fs)))))
                       (loop (cdr fs) (+ i 1))))))))))))))))

;; Whether a module is to say its variables' names, for a debugger. It
;; says its functions' always, which an error's trace is read by; the
;; variables' are most of what the names take, and nothing that runs
;; reads them. A build sets it (meta/build.ss).
(define *variable-names* #f)

(define (read-file path)
  (call-with-input-file path
    (lambda (port) (get-string-all port))))

;; Assembles the WAT file at wat into the wasm file at wasm.
(define (assemble-file wat wasm)
  (let ([bytes (wat-assemble (wat-parse (read-file wat)))])
    (when (file-exists? wasm) (delete-file wasm))
    (let ([out (open-file-output-port wasm)])
      (put-bytevector out bytes)
      (close-port out))
    (bytevector-length bytes)))
