;;; meta/repl.ss — a session: a module built a statement at a time, by
;;; the compiler that Chez runs, for a host that runs what is built
;;; (tools/repl.mjs).
;;;
;;;   scheme --script meta/repl.ss "(ggg base)" "(ggg math)" ...
;;;
;;; The session is a module's top file that is written as it is used: it
;;; imports the libraries named, and each statement it is sent is a
;;; definition of its own, or a form to run. A statement is built whole
;;; or not at all: after a mistake, the session is as it was. A text may
;;; hold several statements. They are built in turn, up to the first that
;;; has a mistake: those before it are answered as they would be alone,
;;; and stay; those after it are not built.
;;;
;;; What is built is pieces (piece.ss). A function of the session's own
;;; is called through its place in the session's table, so one that is
;;; defined again is the one that everything calls from then on. If what
;;; is defined again has changed in more than its body, a function's
;;; parameters or what a macro stands for, the session's functions are
;;; all built again with it, in the same statement, and so is whatever
;;; else names it, or names what does: a layout, a buffer, a constant;
;;; and if one of them no longer builds, the statement is refused.
;;;
;;; It reads statements from its input, each as a line with how many
;;; bytes of text follow, and then the text. It answers in lines, a tab
;;; between a line's parts:
;;;
;;;   piece  library  bytes    a module to make, in hex, which the host
;;;                            keeps by its library's name
;;;   run    type              call the last piece's "%run", whose
;;;                            result is of that type
;;;   say    text              something to tell whoever typed
;;;   error  text              the statement was refused, and why, after
;;;                            what the statements before it answered
;;;   done                     the statement is answered

(load "meta/load.ss")
(load "meta/piece.ss")

;;; ---------------------------------------------------------------- answers

(define *answers* '())                  ; the lines to send, last first

(define (answer! . parts)
  (set! *answers*
        (cons (apply string-append
                     (map (lambda (p) (if (string? p) p (format "~a" p)))
                          parts))
              *answers*)))

;; Returns text with no line ends or tabs in it: \n and \t in their
;; place, and \\ for a \.
(define (one-line text)
  (apply string-append
         (map (lambda (c)
                (case c
                  [(#\newline) "\\n"]
                  [(#\tab) "\\t"]
                  [(#\\) "\\\\"]
                  [else (string c)]))
              (string->list text))))

(define (hex bytes)
  (let* ([n (bytevector-length bytes)] [s (make-string (* 2 n))])
    (do ([i 0 (+ i 1)]) ((= i n) s)
      (let ([b (bytevector-u8-ref bytes i)])
        (string-set! s (* 2 i)
                     (string-ref "0123456789abcdef" (quotient b 16)))
        (string-set! s (+ (* 2 i) 1)
                     (string-ref "0123456789abcdef" (remainder b 16)))))))

(define (send-answers!)
  (for-each (lambda (line) (display line) (newline)) (reverse *answers*))
  (display "done\n")
  (flush-output-port)
  (set! *answers* '()))

(define (answer-piece! label own)
  (when (pair? own)
    (answer! "piece\t" label "\t" (hex (piece-bytes label own)))))

;;; ---------------------------------------------------------------- libraries

;; The libraries, in the order that they finished loading: each after
;; the ones it imports.
(define *loaded* '())                   ; last first

(let ([load-forms load-library-forms!])
  (set! load-library-forms!
        (lambda (name path forms)
          (let ([lib (load-forms name path forms)])
            (set! *loaded* (cons lib *loaded*))
            lib))))

;; Why a function can't be used in the session: it didn't build there,
;; or it calls one that didn't.
(define *unusable* (make-eq-hashtable))

;; Returns why a function didn't build: the first line of what was
;; said, after the function's name, which whoever asks knows.
(define (why c name)
  (let* ([text (condition-text c)]
         [n (string-length text)]
         [mark (format "~a: " name)]
         [m (string-length mark)]
         [from (let find ([i 0])
                 (cond [(> (+ i m) n) 0]
                       [(string=? (substring text i (+ i m)) mark) (+ i m)]
                       [else (find (+ i 1))]))])
    (let loop ([i from])
      (if (or (= i n) (char=? (string-ref text i) #\newline))
          (substring text from i)
          (loop (+ i 1))))))

;; Refuses a function that names one the session doesn't have.
(define (check-usable! f)
  (for-each
   (lambda (d)
     (when (and (fn? d) (hashtable-ref *unusable* d #f))
       (schwa-error "~s is not in this session: ~a" (fn-name d)
                    (hashtable-ref *unusable* d #f))))
   (fn-refs f)))

;; Returns every function whose code is a library's: its own, and the
;; hooks of others that it fills.
(define (library-fns lib)
  (let ([fns '()])
    (for-each
     (lambda (l)
       (vector-for-each
        (lambda (d)
          ;; but for one that is only written out where it is called,
          ;; which has no code of its own, and is in no piece
          (when (and (fn? d) (fn-body d) (not (fn-import d))
                     (eq? (fn-body-lib d) lib) (not (memq d fns))
                     (not (only-written-out? d)))
            (set! fns (cons d fns))))
        (hashtable-values (lib-defs l))))
     *loaded*)
    (sort (lambda (a b) (< (fn-seq a) (fn-seq b))) fns)))

;; Builds a library's piece: all of its functions that build in a
;; session, and what else of it runs. A function that doesn't build is
;; left out, with why, and so is one that calls it. One that doesn't has
;; nothing in memory, where there might have been no room for it.
(define (library-piece! lib)
  (let ([fns (library-fns lib)])
    ;; a hook of a library that has its piece may have its default in the
    ;; table: this library's body takes the place
    (for-each (lambda (f)
                (unless (eq? (fn-lib f) lib) (hashtable-delete! *placed* f)))
              fns)
    (for-each
     (lambda (f)
       (guard (c [(and (not (lib-checked? lib)) (not (expansion-stop? c)))
                  (memory-back!)
                  (hashtable-set! *unusable* f (why c (fn-name f)))])
         (expand-fn! f)
         (within-pages!)
         (memory-keep!)))
     fns)
    ;; Checked imports are complete contracts. Reject an invalid private
    ;; body too, before publishing the library or any caller of it.
    (when (lib-checked? lib) (effect-check! lib #f #f))
    (let again ()
      (let ([more #f])
        (for-each
         (lambda (f)
           (unless (hashtable-ref *unusable* f #f)
             (let ([bad (find (lambda (d)
                                (and (fn? d) (hashtable-ref *unusable* d #f)))
                              (fn-refs f))])
               (when bad
                 (hashtable-set! *unusable* f
                                 (format "it calls ~s"
                                         (as-read (fn-name bad))))
                 (set! more #t)))))
         fns)
        (when more (again))))
    (let ([others '()])
      (vector-for-each
       (lambda (d)
         (when (and (or (and (gvar? d) (not (gvar-import d)))
                        (and (tagdef? d) (not (tagdef-import d)))
                        (and (tabledef? d) (not (tabledef-import d)))
                        (and (memdef? d) (not (memdef-import d))))
                    (not (memq d others)))
           (set! others (cons d others))))
       (hashtable-values (lib-defs lib)))
      ;; what its globals begin as may have no room in memory: then it
      ;; has no piece, and none of its functions is in the session
      (guard (c [(and (not (lib-checked? lib)) (not (expansion-stop? c)))
                 (memory-back!)
                 (for-each
                  (lambda (f)
                    (unless (hashtable-ref *unusable* f #f)
                      (hashtable-set! *unusable* f (why c (fn-name f)))))
                  fns)
                 (answer! "say\t" (lib-label lib)
                          " is left out, because "
                          (one-line
                           (if (schwa-error? c)
                               (apply format (condition-message c)
                                      (condition-irritants c))
                               (condition-text c))))])
        ;; in the order they were defined in, and not the table's own
        (answer-piece! (lib-label lib)
                       (append (sort (lambda (a b) (< (def-seq a) (def-seq b)))
                                     others)
                               (filter (lambda (f)
                                         (not (hashtable-ref *unusable* f #f)))
                                       fns)))))))

;; Returns where a definition that runs is among the definitions.
(define (def-seq d)
  (cond [(fn? d) (fn-seq d)]
        [(gvar? d) (gvar-seq d)]
        [(tagdef? d) (tagdef-seq d)]
        [(tabledef? d) (tabledef-seq d)]
        [else (memdef-seq d)]))

;; The libraries that have their pieces.
(define *pieced* '())

(define (piece-libraries!)
  (for-each
   (lambda (lib)
     (unless (or (memq lib *pieced*) (eq? lib session))
       (set! *pieced* (cons lib *pieced*))
       (library-piece! lib)))
   (reverse *loaded*)))

;;; ---------------------------------------------------------------- the session

(define session #f)
(define session-label "(repl)")

;; The forms that defined what the session has, each after those that it
;; names, and each with the names it defined that are still its own: what
;; is made again when what it was made of changes.
(define *sources* '())                  ; ((form name ...) ...)

;; The hooks that a statement filled, each with what it was (hook-was).
(define *hooks-filled* '())

;; A function's signature: what a call of it must agree with.
(define (signature-of f)
  (cons (map cdr (or (fn-views f) (fn-params f))) (fn-result f)))

;; Whether a function that is defined again may have the place of the one
;; it replaces. It may not, if it is called otherwise and something took
;; the old one's value, which may be kept somewhere: that is the old
;; one's still. Those that call the old one by its name are built again.
(define (takes-place? new old)
  (or (not (hashtable-contains? *valued* old))
      (equal? (signature-of old) (signature-of new))))

;; Gives a function that is defined again the place of the one it
;; replaces, and what took the old one's value has this one's now.
(define (take-place! new old)
  (fn-slot-set! new (fn-slot old))
  (when (hashtable-contains? *valued* old) (hashtable-set! *valued* new #t))
  (set! *table-fns* (map (lambda (f) (if (eq? f old) new f)) *table-fns*)))

;; Returns a hook with what giving it a body changes, and puts that back.
(define (hook-was f)
  (list f (fn-params f) (fn-body f) (fn-body-lib f) (fn-where f)
        (fn-seq f) (fn-hook? f)))

(define (hook-back! h)
  (let ([f (car h)])
    (fn-params-set! f (list-ref h 1))
    (fn-body-set! f (list-ref h 2))
    (fn-body-lib-set! f (list-ref h 3))
    (fn-where-set! f (list-ref h 4))
    (fn-seq-set! f (list-ref h 5))
    (fn-hook?-set! f (list-ref h 6))))

;; If a form gives a body to a hook that had one, makes the hook one
;; again, and notes how it was.
(define (ready-hook! form)
  (when (and (pair? form) (eq? (car form) 'impl) (pair? (cdr form))
             (pair? (cadr form)) (symbol? (caadr form)))
    (let ([f (lookup (caadr form))])
      (when (and f (fn? f) (hashtable-ref *hooks* f #f)
                 (not (eq? (fn-lib f) session)))
        (set! *hooks-filled* (cons (hook-was f) *hooks-filled*))
        (fn-hook?-set! f #t)))))

;; What is read again of a form when the functions that it made are built
;; again. A sum-layout is said once of its family: only the function that
;; tells a place's kind is made anew.
(define (source-of form)
  (if (and (pair? form) (eq? (car form) 'sum-layout))
      (sum-teller form)
      form))

;; The definitions that a statement holds, one after another.
(define (parts-of form)
  (if (and (pair? form) (eq? (car form) 'begin))
      (apply append (map parts-of (cdr form)))
      (list form)))

(define (headed-by? form words)
  (and (pair? form) (memq (car form) words) #t))

;; Whether a form has one of some names in it.
(define (names-one? form names)
  (cond
    [(pair? form)
     (or (names-one? (car form) names) (names-one? (cdr form) names))]
    [else (and (symbol? form) (memq form names) #t)]))

;; What of a form names what it is made of: of a layout, its fields' types
;; and how many of each, and not the fields' own names, which may be the
;; names of other things; and so of what a signature takes.
(define (made-of form)
  (define (types ls) (map (lambda (x) (if (pair? x) (cdr x) x)) ls))
  (cond
    [(headed-by? form '(layout struct)) (types (cddr form))]
    [(headed-by? form '(signature)) (cons (types (cdadr form)) (cddr form))]
    [else (cdr form)]))

;; Keeps the form that defined some names, which are no other form's from
;; here on: but for a hook, whose body is another form's than itself.
(define (source! form names)
  (define (left s)
    (if (and (headed-by? form '(impl)) (not (headed-by? (car s) '(impl))))
        s
        (cons (car s)
              (filter (lambda (n) (and (not (memq n names))
                                       (hashtable-ref (lib-defs session)
                                                      n #f)))
                      (cdr s)))))
  (when (pair? names)
    (set! *sources*
          (append (filter (lambda (s) (pair? (cdr s))) (map left *sources*))
                  (list (cons form names))))))

;; Defines what a form defines, which `source` is kept for, and gives its
;; functions their places in the table. Returns the functions and the
;; rest of what it made that runs. The functions are still to be built.
(define (define-part! form source)
  (define (remove-old! name d)
    (when (eq? (hashtable-ref (lib-defs session) name #f) d)
      (hashtable-delete! (lib-defs session) name)
      (hashtable-delete! (lib-scope session) name)
      (set! *session-defs* (cons (list name d #f) *session-defs*))))
  (let ([before (length *session-defs*)]
        [hooks (length *hooks-filled*)])
    (ready-hook! form)
    (define-form! form)
    (let* ([made (list-head *session-defs*
                            (- (length *session-defs*) before))]
           [filled (map car (list-head *hooks-filled*
                                       (- (length *hooks-filled*) hooks)))]
           [fns (append
                 filled
                 ;; but for one that is only written out where it is
                 ;; called: it has no code, and no place
                 (filter (lambda (d)
                           (and (fn? d) (fn-body d) (not (fn-import d))
                                (not (only-written-out? d))))
                         (map caddr made)))])
      ;; Remove obsolete fields and helpers in the same transaction.
      ;; A rejected edit restores them together with the old layout.
      (for-each
       (lambda (e)
         (let ([old (cadr e)])
           (when (layout-def? old)
             (let ([f (release-helper (composite? old))])
               (when f (remove-old! (fn-name f) f)))
             (for-each (lambda (op) (remove-old! (op-name op) op))
                       (hashtable-ref *layout-ops* old '())))))
       made)
      ;; a function of the session's is called through its place, and
      ;; one that is defined again takes the place of the last
      (for-each
       (lambda (e)
         (let ([old (cadr e)] [new (caddr e)])
           (when (and (fn? new) (fn-body new) (not (fn-import new))
                      (not (only-written-out? new)))
             (hashtable-set! *late* new #t)
             ;; the old one has a place by now, if only for this: what
             ;; was built to call it calls there
             (cond
               [(and old (fn? old) (takes-place? new old))
                (fn-slot! old)
                (take-place! new old)]
               [else (fn-slot! new)]))))
       made)
      (for-each (lambda (f) (hashtable-delete! *placed* f)) filled)
      (source! source (reverse (map car made)))
      (append fns
              (filter (lambda (d) (and (runs? d) (not (fn? d))))
                      (map caddr made))))))

;; Leaves out of what was made what has been defined again since: a hook
;; that was given its body after it was made again itself.
(define (still-there made)
  (filter (lambda (d)
            (or (not (eq? (def-lib d) session))
                (eq? (hashtable-ref (lib-defs session) (def-name d) #f) d)))
          made))

;; Builds the functions of what was made.
(define (build-fns! made)
  (for-each (lambda (d) (when (fn? d) (expand-fn! d) (check-usable! d)))
            made))

;; Does what may find that a name no longer builds, and then says that
;; it is that one.
(define-syntax still-builds
  (syntax-rules ()
    [(_ name e)
     (guard (c [(expansion-stop? c) (raise c)]
               [else (schwa-error "then ~s no longer builds:~%~a" name
                                  (condition-text c))])
       e)]))

;; Defines again what is made of what a statement defined, `own` its
;; names and `changed` those that had a definition: the functions all,
;; and of the rest what names one of them, or names what does. Returns
;; what it made that runs.
(define (define-again! sources own changed)
  ;; a hook that has another body by now is made again only for what it
  ;; takes: the form that gave the body is what makes the function
  (define (bodies-elsewhere? s)
    (and (headed-by? (car s) '(hook))
         (exists (lambda (o) (and (headed-by? (car o) '(impl))
                                  (memq (cadr s) (cdr o))))
                 sources)))
  (define (function? s)
    ;; A private release function depends only on its layout.
    (and (not (headed-by? (car s) '(layout)))
         (not (bodies-elsewhere? s))
         (exists (lambda (n)
                   (let ([d (hashtable-ref (lib-defs session) n #f)])
                     (and d (fn? d) (fn-body d) #t)))
                 (cdr s))))
  (define (touched names)
    (let ([more (fold-left
                 (lambda (names s)
                   (if (and (not (memq (cadr s) names))
                            (names-one? (made-of (car s)) names))
                       (append (cdr s) names)
                       names))
                 names sources)])
      (if (eq? more names) names (touched more))))
  (let* ([names (touched changed)]
         ;; A tag edit changes every stored row that embeds a member
         ;; and the visibility of field offsets in constants.
         [retag? (and (lib-checked? session)
                      (exists (lambda (s)
                                (and (headed-by? (car s) '(sum-layout))
                                     (memq (cadr s) names)))
                              sources))])
    (fold-left
     (lambda (made s)
       (cond
         [(exists (lambda (n) (memq n own)) (cdr s)) made]
         [(or (names-one? (made-of (car s)) names)
              (and retag? (headed-by? (car s) '(data const))))
          (append made (still-builds (cadr s)
                                     (define-part! (car s) (car s))))]
         [(function? s)
          (append made (still-builds (cadr s)
                                     (define-part! (source-of (car s))
                                                   (car s))))]
         [else made]))
     '() sources)))

;; The names that a statement's form defined before, if it is written as
;; it was and nothing before it in the statement is in it: then nothing
;; changes, and what is kept in a buffer stays. Else #f. A function that
;; is given again is built again, and a variable begun again.
(define (as-it-was part before)
  (and (headed-by? part '(layout alias handle const signature macro buffer data
                                 struct array))
       (not (names-one? (made-of part) before))
       (let ([s (find (lambda (s) (equal? (car s) part)) *sources*)])
         (and s (cdr s)))))

;; Whether what a statement defined again differs in more than a
;; function's body, or in the body of a function that something has
;; written out: then what was built with the old is built again.
(define (interface-changed?)
  (exists
   (lambda (e)
     (let ([old (cadr e)] [new (caddr e)])
       (and old
            (not (and (fn? old) (fn? new) (not (inline? old))
                      (not (inline? new)) (not (written-out? old))
                      (equal? (fn-import old) (fn-import new))
                      (equal? (effects-of old) (effects-of new))
                      (equal? (signature-of old) (signature-of new)))))))
   *session-defs*))

;; Takes a function's place in the table back, if it was given one after
;; so many had theirs.
(define (place-back! f count)
  (when (and (fn-slot f) (> (fn-slot f) count))
    (fn-slot-set! f #f)
    (hashtable-delete! *placed* f)))

;; Puts the session back as it was before a statement that failed.
(define (undo! table-fns sources valued)
  (for-each
   (lambda (e)
     (let ([name (car e)] [old (cadr e)])
       (cond
         [old (hashtable-set! (lib-defs session) name old)
              (hashtable-set! (lib-scope session) name old)]
         [else (hashtable-delete! (lib-defs session) name)
               (hashtable-delete! (lib-scope session) name)])))
   *session-defs*)
  (for-each
   (lambda (h)
     (hook-back! h)
     (hashtable-set! *placed* (car h) #t))
   *hooks-filled*)
  ;; the functions that it gave places have none, a library's and one
  ;; that was to leave its own to another among them
  (let ([count (length table-fns)])
    (for-each (lambda (f) (place-back! f count)) *table-fns*)
    (for-each (lambda (e)
                (when (and (cadr e) (fn? (cadr e)))
                  (place-back! (cadr e) count)))
              *session-defs*))
  (set! *table-fns* table-fns)
  (set! *sources* sources)
  (set! *valued* valued))

;; A statement that defines.
(define (define-statement! form)
  (let ([table-fns *table-fns*] [sources *sources*] [unchanged '()]
        [valued (hashtable-copy *valued* #t)])
    (fluid-let ([*session-defs* '()] [*hooks-filled* '()]
                [*effect-defaults* '()])
      (guard (c [#t (undo! table-fns sources valued) (raise c)])
        (let* ([own (fold-left
                     (lambda (made part)
                       (let ([was (as-it-was part (map car *session-defs*))])
                         (cond
                           [was (set! unchanged (append unchanged was)) made]
                           [else (append (define-part! part part) made)])))
                     '() (parts-of form))]
               [own-defs *session-defs*]
               [own-hooks *hooks-filled*]
               ;; all is defined before a function is built, which may
               ;; call one that is defined after it
               [again (if (interface-changed?)
                          (define-again! sources (map car own-defs)
                                         (map car (filter cadr own-defs)))
                          '())]
               [own (still-there own)]
               [again (still-there again)])
          ;; A compound edit can add a subtype alongside its case.
          ;; It must be covered by the end of the same transaction.
          (when (lib-checked? session)
            (for-each
             (lambda (e)
               (let* ([l (caddr e)] [base (layout-base l)])
                 (when (and base (sealed-tag base)
                            (eq? (lookup (car e)) l)
                            (not (eq? base (family-of l))))
                   (schwa-error "S5003: invalid sealed family"))))
             *session-defs*))
          (build-fns! own)
          (for-each (lambda (d)
                      (when (fn? d) (still-builds (fn-name d)
                                                  (build-fns! (list d)))))
                    again)
          (when (lib-checked? session) (effect-check! session #t #f))
          (answer-piece! session-label (append own again))
          ;; the names that are new, and those that had a definition;
          ;; then the hooks that were given a body, which had none of
          ;; the session's, and those that had. A hook of the session's
          ;; own is among its names, and a library's among the hooks
          ;; that were readied.
          (let* ([body-of-hook?
                  (lambda (e)
                    (and (cadr e) (hook-declared? (cadr e))
                         (hook-declared? (caddr e))
                         (not (fn-hook? (caddr e)))))]
                 [names-that
                  (lambda (these?)
                    (filter values
                            (map (lambda (e) (and (these? e) (car e)))
                                 (reverse own-defs))))]
                 [hooks-that
                  (lambda (had?)
                    (filter values
                            (map (lambda (h)
                                   (and (eq? (not (list-ref h 6)) had?)
                                        (fn-name (car h))))
                                 (reverse own-hooks))))]
                 [said (lambda (word these)
                         (when (pair? these)
                           (answer! "say\t" word " "
                                    (one-line
                                     (format "~{~a~^, ~}" these)))))])
            (said "defined" (names-that (lambda (e) (not (cadr e)))))
            (said "redefined"
                  (names-that
                   (lambda (e) (and (cadr e) (caddr e)
                                    (not (body-of-hook? e))))))
            (said "unchanged:" unchanged)
            (said "implemented"
                  (append
                   (names-that
                    (lambda (e)
                      (and (body-of-hook? e) (fn-hook? (cadr e)))))
                   (hooks-that #f)))
            (said "reimplemented"
                  (append
                   (names-that
                    (lambda (e)
                      (and (body-of-hook? e) (not (fn-hook? (cadr e))))))
                   (hooks-that #t)))
            (said "recompiled:"
                  (map car (reverse
                            (list-head *session-defs*
                                       (- (length *session-defs*)
                                          (length own-defs))))))))))))

;; Returns the type of a form's value, in a function of the session's.
(define (form-type form)
  (let ([f (make-fn* '%run '() #f '() #f #f)])
    (fluid-let ([*cur-fn* f] [*cur-forms* '()] [*lazy-ok* #t] [*locals* '()]
                [*local-names* (make-eq-hashtable)] [*labels* '()]
                [*facts* '()] [*exits* '()]
                [*rethrow* #f] [*refs* '()] [*code-lib* #f]
                [*inlining* '()] [*inline-exit* #f])
      (let* ([form (if (lib-checked? session)
                       (car (checked-body (list form) '()))
                       form)]
             [n (ex form '() #f)] [t (node-type n)])
        (cond [(eq? t 'lit) (default-type (lit-value n))]
              [(eq? t 'str) 'i32]
              [else t])))))

;; How a result's type is said to the host: a word for each value.
(define (type-word t)
  (cond
    [(memq t '(i32 i64 f32 f64)) (symbol->string t)]
    [(or (eq? t 'v128) (lanes-type? t)) "vector"]
    [else "reference"]))

;; A statement that is run: a function of no name is made of it, built,
;; and called once.
(define (run-statement! form)
  (let* ([t (form-type form)]
         [result (cond [(memq t '(void never)) #f] [else t])]
         [f (make-fn* '%run '() result (list form) #f #f)])
    (raw-interface! '() result)
    (when (and (lib-checked? session) (place? result))
      (schwa-error "S4000: operation outside the checked subset"))
    (when (and result
               (exists (lambda (t) (string=? (type-word t) "vector"))
                       (if (pair? result) result (list result))))
      (schwa-error "a vector can't be handed to the host: take a lane of \
                    it, or keep it in memory"))
    (expand-fn! f)
    (when (lib-checked? session) (effect-check! session #t f))
    (check-usable! f)
    (answer-piece! session-label (list f))
    (answer! "run\t"
             (cond [(not result) ""]
                   [(pair? result)
                    (format "~{~a~^ ~}" (map type-word result))]
                   [else (type-word result)]))))

;; Whether a form defines: its word is a definer's, or a macro's whose
;; forms define.
(define (defines? form)
  (and (pair? form) (list? form) (id? (car form))
       (let ([head (id-name (car form))])
         (cond
           [(hashtable-ref *definers* head #f) #t]
           [(eq? head 'begin) (and (pair? (cdr form)) (defines? (cadr form)))]
           [else
            (let ([m (lookup head)])
              (and m (macro? m)
                   (in-macro m (defines? (macro-expand m form)))))]))))

;; A global that is defined again with the type it has keeps its place,
;; and is given its first value again.
(define (same-var? form)
  (and (eq? (car form) 'var) (= (length form) 4) (symbol? (cadr form))
       (let ([old (hashtable-ref (lib-defs session) (cadr form) #f)])
         (and old (gvar? old)
              (equal? (gvar-type old) (resolve-type (caddr form)))))))

;; Imports into the session all that a statement names, or none of it:
;; after a mistake, in the name of the second library or inside a file,
;; the session has no name of the first, and no file is loaded. What
;; loading changes besides is put back as it was (loads-back!,
;; schwa/defs.schwa).
(define (import-all! specs)
  (let ([scope (hashtable-copy (lib-scope session))]
        [imports (hashtable-ref *imports* session '())]
        [loaded *loaded*]
        [pieced *pieced*]
        [kept *kept*]
        [sent *segments-sent*]
        [table *table-fns*]
        [home (hashtable-copy *home* #t)]
        [placed (hashtable-copy *placed* #t)]
        [unusable (hashtable-copy *unusable* #t)]
        [valued (hashtable-copy *valued* #t)]
        [promised *promised*]
        [shaders *shader-names*]
        [exports *exports*]
        [shared *shared-memory*]
        [start *start*]
        [given *host-memory*]
        [hooks (map hook-was
                    (vector->list (hashtable-keys *declared-hooks*)))])
    (guard (c [#t
               (vector-for-each
                (lambda (name)
                  (unless (hashtable-contains? scope name)
                    (hashtable-delete! (lib-scope session) name)))
                (hashtable-keys (lib-scope session)))
               (hashtable-set! *imports* session imports)
               ;; one that has a mistake is out of them already
               (for-each (lambda (lib)
                           (unless (memq lib loaded)
                             (hashtable-delete! *libs* (lib-name lib))))
                         *loaded*)
               ;; None of the pieces in this statement went to the host.
               (let ([n (length table)])
                 (for-each (lambda (f) (place-back! f n)) *table-fns*))
               (set! *table-fns* table)
               (set! *home* home)
               (set! *placed* placed)
               (set! *unusable* unusable)
               (set! *valued* valued)
               (set! *segments-sent* sent)
               (set! *kept* kept)
               (set! *pieced* pieced)
               (set! *loaded* loaded)
               (set! *promised* promised)
               (set! *shader-names* shaders)
               (set! *exports* exports)
               (set! *shared-memory* shared)
               (set! *start* start)
               (set! *host-memory* given)
               (for-each hook-back! hooks)
               (raise c)])
      (for-each (lambda (spec) (import! session spec)) specs)
      (fluid-let ([*import-konsts* '()])
        (guard (c [#t (set! *placed-konsts*
                            (append *placed-konsts* *import-konsts*))
                      (raise c)])
          (piece-libraries!))))))

;; Builds a statement. Whether it is refused or not, what it placed in
;; memory is taken back, but for what is in a piece: nothing else that
;; runs has its address.
(define (statement! form)
  (guard (c [#t (memory-back!) (raise c)])
    (if (lib-checked? session)
        (let ([sums (hashtable-copy *sums* #t)]
              [kinds (hashtable-copy *kind-family* #t)]
              [used (hashtable-copy *before-seal* #t)])
          (guard (c [#t
                     (set! *sums* sums)
                     (set! *kind-family* kinds)
                     (set! *before-seal* used)
                     (raise c)])
            (build-statement! form)))
        (build-statement! form)))
  (memory-back!))

(define (build-statement! form)
  (expansion-reset!)
  (fluid-let ([*inline-writes* (make-eq-hashtable)]
              [*lib* session] [*cur-fn* #f] [*cur-forms* '()]
              [*cur-where* #f])
    (cond
      [(and (pair? form) (eq? (car form) 'import))
       (import-all! (cdr form))
       (answer! "say\timported "
                (one-line (format "~{~s~^ ~}" (as-read (cdr form)))))]
      [(and (defines? form) (same-var? form))
       (run-statement! `(set! ,(cadr form) ,(cadddr form)))]
      [(defines? form) (define-statement! form)]
      [else
       ;; a word that is not defined may have been meant to define
       (let ([head (and (pair? form) (car form))]
             [wanted (cons 'definer wants-call)])
         (when (and (not (lib-checked? session)) (unknown? head)
                    (not (string=? (meant head wanted '()) "")))
           (fluid-let ([*cur-forms* (list form)])
             (not-a "" head " is not defined" wanted '()))))
       (run-statement! form)])))

;;; ---------------------------------------------------------------- the loop

;; Reads a line of bytes from the input, or #f at its end.
(define (read-line in)
  (let loop ([bytes '()])
    (let ([b (get-u8 in)])
      (cond
        [(eof-object? b) #f]
        [(= b 10) (utf8->string (u8-list->bytevector (reverse bytes)))]
        [else (loop (cons b bytes))]))))

(define (serve!)
  (let ([in (standard-input-port)])
    (let loop ()
      (let ([line (read-line in)])
        (when line
          (let* ([n (or (string->number line) 0)]
                 [text (if (> n 0) (get-bytevector-n in n) (bytevector))]
                 [kept '()])            ; what whole statements answered
            ;; each form of the text is a statement of its own, read
            ;; before any is built, as schwa/session.schwa reads them; a
            ;; mistake is said with no place, after what the statements
            ;; before it answered, and the rest of the text is left. A
            ;; file beside the libraries may have been written since the
            ;; last text
            (files-forget!)
            (guard (c [#t (set! *answers* kept)
                          (answer! "error\t" (one-line (condition-text c)))])
              (for-each (lambda (form)
                          (statement! (form-datum form))
                          (set! kept *answers*))
                        (read-source text #f)))
            (send-answers!)
            (loop)))))))

(guard (c [#t (display "error\t")
              (display (one-line (condition-text c)))
              (newline)
              (display "done\n")
              (flush-output-port)
              (exit 1)])
  (let ([imports (map form-datum
                      (apply append
                             (map (lambda (s)
                                    (read-source (string->utf8 s) #f))
                                  (command-line-arguments))))])
    (let ([checked? (exists (lambda (c) (clause? c 'checked)) imports)])
      (set! session
            (load-library-forms!
             '(repl) "the session"
             (list (if checked?
                       `(module (repl) ,@imports)
                       `(module (repl) (import ,@imports)))))))
    (set! *loaded* (remq session *loaded*))
    (when (lib-checked? session) (load-library! '(meta checked-runtime)))
    (piece-libraries!)
    (send-answers!)))

(serve!)
