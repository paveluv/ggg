;;; meta/piece.ss — a piece: a few definitions as a module of their own.
;;;
;;; A module can't be added to once it runs, so a session that is built a
;;; form at a time (repl.ss) is built of pieces: each library is one, and
;;; so is each statement of the session's own. The pieces share a memory
;;; and a table of functions, which the host makes and gives to each, and
;;; a piece imports from the ones before it what its code names: their
;;; functions, globals, tags, tables and memories. Memory is laid out by
;;; the one compiler that makes them all, so an address means the same in
;;; every piece, and a piece carries the data that was placed since the
;;; last one.
;;;
;;; A function is called in one of two ways. A library's is called
;;; directly: a library is as its file is, until the file is read again.
;;; A session's own, and a hook, is called through its place in the
;;; table: when it is defined again, the new one takes the place, and
;;; whoever calls it, in whatever piece, calls the new one from then on.

;; The library whose piece each definition is in, by its label: what
;; another piece imports it from.
(define *home* (make-eq-hashtable))

;; The functions that are called through their place in the table: the
;; session's own, and the hooks, which the compiler notes as each is
;; declared.
(define *late* (make-eq-hashtable))
(define *hooks* *declared-hooks*)

(define (late? f)
  (or (hashtable-ref *late* f #f) (hashtable-ref *hooks* f #f)))

;; The functions whose place in the table has the function in it.
(define *placed* (make-eq-hashtable))

;; How many of the pieces of data that were placed have gone out.
(define *segments-sent* 0)

;; How many pages the session's memory has for what the compiler lays
;; out; the heap's pages come after them.
(define session-pages 256)

;; Refuses what was laid out, if it is more than a session has room for.
(define (within-pages!)
  (when (> (memory-pages) session-pages)
    (schwa-error "the session lays out ~a pages of memory, and has ~a \
                  for that"
                 (memory-pages) session-pages)))

;; Whether a definition is something that a module holds as it runs,
;; and so is in a piece: the rest are the compiler's alone.
(define (runs? d)
  (or (fn? d) (gvar? d) (tagdef? d) (tabledef? d) (memdef? d)))

;; Returns the name that a piece exports a definition by.
(define (piece-name d)
  (symbol->string (def-name d)))

;; Returns a function's code with its calls of late functions made
;; calls through the table, all but its calls of itself.
(define (bind-late f)
  (define (through w)
    (let ([g (cadr w)])
      `(,(if (eq? (car w) 'call) 'call_indirect 'return_call_indirect)
        ,fn-table
        ,@(if (null? (fn-params g)) '() `((param ,@(map cdr (fn-params g)))))
        ,@(if (valued? (fn-result g))
              `((result ,@(result-types (fn-result g))))
              '())
        ,@(map bind (cddr w))
        (i32.const ,(fn-slot! g)))))
  (define (bind w)
    (cond
      [(and (pair? w) (memq (car w) '(call return_call))
            (pair? (cdr w)) (fn? (cadr w))
            (late? (cadr w)) (not (eq? (cadr w) f)))
       (through w)]
      [(pair? w) (cons (bind (car w)) (bind (cdr w)))]
      [else w]))
  (map bind (fn-wat f)))

;; Returns what a piece's own definitions name of the others, and the
;; types and what is kept aside that it holds copies of: everything that
;; its code, as it will be written, has in it.
(define (piece-names own)
  (let ([seen (make-eq-hashtable)] [found '()])
    (define (note! d)
      (unless (hashtable-ref seen d #f)
        (hashtable-set! seen d #t)
        (set! found (cons d found))
        (for-each look! (def-types d))
        (when (elemdef? d) (for-each note! (elemdef-fns d)))))
    (define (look! x)
      (cond
        [(pair? x) (look! (car x)) (look! (cdr x))]
        [(nonnull? x) (look! (nonnull-base x))]
        [(or (runs? x) (type-def? x) (aside? x) (elemdef? x)) (note! x)]))
    (for-each
     (lambda (d)
       (note! d)
       (when (and (fn? d) (not (fn-import d)))
         (look! (fn-wat d))
         (look! (map cdr (fn-locals d))))
       (when (and (gvar? d) (pair? (gvar-init d)))
         (look! (gvar-init d)))
       (when (tabledef? d)
         (for-each (lambda (p) (for-each note! (cdr p))) (tabledef-placed d))))
     own)
    (reverse found)))

;; Returns where a piece takes a definition of another's from, as the
;; two names it is imported by: the host's, or a piece's and its own.
(define (origin d)
  (cond
    [(and (fn? d) (fn-import d)) (fn-import d)]
    [(and (gvar? d) (gvar-import d)) (gvar-import d)]
    [(and (tagdef? d) (tagdef-import d)) (tagdef-import d)]
    [(and (tabledef? d) (tabledef-import d)) (tabledef-import d)]
    [(and (memdef? d) (memdef-import d)) (memdef-import d)]
    [(hashtable-ref *home* d #f)
     => (lambda (home) (cons home (piece-name d)))]
    [else
     (schwa-error "~s is in no piece that this one can take it from"
                  (def-name d))]))

;; Writes the piece of the library called `label` that defines `own`,
;; whose functions are expanded, as WAT. Each definition of `own` is
;; exported by its name.
(define (print-piece port label own)
  (define (line . parts)
    (for-each (lambda (p) (display p port)) parts)
    (newline port))
  (define (field x)
    (display "  " port)
    (wat-write x 2 0 port)
    (newline port))
  (define (own? d) (memq d own))
  ;; the late functions of this piece have their places now, so that
  ;; whoever calls them finds them there
  (for-each
   (lambda (d)
     (when (and (fn? d) (late? d)) (fn-slot! d))
     (when (fn? d) (fn-wat-set! d (bind-late d)))
     ;; a global's first value may wait for memory, which is placed now
     (when (and (gvar? d) (procedure? (gvar-init d)))
       (gvar-init-set! d ((gvar-init d)))))
   own)
  (let* (;; so the session's table is to be as long as the places given
         ;; out: the piece fills and calls none past them
         [slots (+ 1 (length *table-fns*))]
         [named (piece-names own)]
         [others (filter (lambda (d) (and (runs? d) (not (own? d)))) named)]
         ;; a function of another piece that has a place in the table
         ;; and isn't in it yet is put there by this one
         [to-place
          (filter (lambda (f)
                    (and (fn-slot f) (not (hashtable-ref *placed* f #f))
                         (or (own? f) (hashtable-ref *home* f #f))))
                  (reverse *table-fns*))]
         [others (append others
                         (filter (lambda (f)
                                   (not (or (own? f) (memq f others))))
                                 to-place))]
         [types (filter type-def? named)]
         [asides (filter aside? named)]
         [elems (filter elemdef? named)]
         [new-segments (list-head *segments*
                                  (- (length *segments*) *segments-sent*))])
    (within-pages!)
    (assign-ids! (append own others types asides elems))
    (line "(module")
    (print-type-defs port types)
    ;; what the host gives, and what the pieces before this one do
    (for-each
     (lambda (d)
       (let ([from (origin d)])
         (field
          `(import
            ,(car from) ,(cdr from)
            ,(cond
               [(fn? d) `(func ,d ,@(fn-signature d #f))]
               [(gvar? d)
                `(global ,d ,(if (or (gvar-mutable? d) (not (gvar-import d)))
                                 `(mut ,(gvar-type d))
                                 (wasm-type (gvar-type d))))]
               [(tagdef? d) `(tag ,d ,@(tag-params-wat d))]
               [else
                `(table ,d ,@(if (tabledef-wide? d) '(i64) '())
                        ,(tabledef-size d)
                        ,@(if (tabledef-most d) (list (tabledef-most d)) '())
                        ,(wasm-type (tabledef-type d)))])))))
     (filter (lambda (d) (not (memdef? d))) others))
    (field `(import "session" "table" (table ,fn-table ,slots funcref)))
    ;; and says so in a section, for a host that can't read the import's
    ;; least, as a browser can't: it makes the table longer first
    (field `(@custom "table" ,(format "~a" slots)))
    ;; the session's memory is the first, as a module's own is
    (field `(import "host" "memory" (memory 1)))
    (for-each
     (lambda (d)
       (let ([from (origin d)])
         (field `(import ,(car from) ,(cdr from)
                         (memory ,d ,@(if (memdef-wide? d) '(i64) '())
                                 ,(memdef-pages d)
                                 ,@(if (memdef-most d)
                                       (list (memdef-most d))
                                       '()))))))
     (filter memdef? others))
    ;; what the piece makes
    (for-each
     (lambda (d)
       (cond
         [(tabledef? d)
          (field `(table ,d ,@(if (tabledef-wide? d) '(i64) '())
                         ,(tabledef-size d)
                         ,@(if (tabledef-most d) (list (tabledef-most d)) '())
                         ,(wasm-type (tabledef-type d))))]
         [(memdef? d)
          (field `(memory ,d ,@(if (memdef-wide? d) '(i64) '())
                          ,(memdef-pages d)
                          ,@(if (memdef-most d) (list (memdef-most d)) '())))]
         [(gvar? d) (field (global-wat d))]
         [(tagdef? d) (field `(tag ,d ,@(tag-params-wat d)))]))
     own)
    (for-each (lambda (d) (when (fn? d) (print-fn port d))) own)
    (line)
    (for-each
     (lambda (d)
       (field `(export ,(piece-name d)
                       (,(cond [(fn? d) 'func]
                               [(gvar? d) 'global]
                               [(tagdef? d) 'tag]
                               [(tabledef? d) 'table]
                               [else 'memory])
                        ,d))))
     own)
    ;; the functions that a reference is taken of, here or before
    (let ([refs (filter (lambda (f) (or (own? f) (memq f others)))
                        *ref-fns*)])
      (when (pair? refs)
        (field `(elem declare func ,@(reverse refs)))))
    (for-each (lambda (e) (field `(elem ,e func ,@(elemdef-fns e)))) elems)
    (for-each
     (lambda (d)
       (when (tabledef? d)
         (for-each
          (lambda (p)
            (field `(elem (table ,d)
                          (,(if (tabledef-wide? d) 'i64.const 'i32.const)
                           ,(car p))
                          func ,@(cdr p))))
          (reverse (tabledef-placed d)))))
     own)
    ;; the functions that take their places in the session's table
    (for-each
     (lambda (f)
       (field `(elem (table ,fn-table) (i32.const ,(fn-slot f)) func ,f)))
     to-place)
    (when (and *start* (own? *start*))
      (field `(start ,*start*)))
    (for-each
     (lambda (d)
       (line "  (data " (wat-atom d))
       (for-each (lambda (piece) (line "    " (wat-string piece)))
                 (data-pieces (aside-bytes d)))
       (line "  )"))
     asides)
    (for-each
     (lambda (s)
       (line "  (data (i32.const " (car s) ")")
       (for-each (lambda (piece) (line "    " (wat-string piece)))
                 (data-pieces (cdr s)))
       (line "  )"))
     (joined-segments (reverse new-segments)))
    (line ")")
    ;; it is made: its definitions are at home, its functions in their
    ;; places, and its data gone out
    (for-each (lambda (d) (hashtable-set! *home* d label)) own)
    (for-each (lambda (f) (hashtable-set! *placed* f #t)) to-place)
    (set! *segments-sent* (length *segments*))
    (memory-keep!)))

;; Returns the bytes of the piece: the module that print-piece writes.
(define (piece-bytes label own)
  (wat-assemble
   (wat-parse
    (call-with-string-output-port
     (lambda (port) (print-piece port label own))))))
