;;; tests/sweep.ss — checks that a sweep of the compiler's memory
;;; (schwa/sweep.schwa) is told of every variable that holds a place.
;;;
;;;   scheme --script tests/sweep.ss
;;;
;;; What no variable that a sweep is told of leads to is given back. So a
;;; variable of a place, (var name (@ T) ...), that is in no library's
;;; `roots` may hold one that is another's by then. Each has to be there,
;;; or here, with why it need not be. A variable of a number that holds a
;;; place is not found by this: tests/swept.sh finds it, if what uses it
;;; is run there.

;; Libraries whose variables are not looked at.
(define others
  '(;; what a writer of shaders has is made anew for each text of them,
    ;; within one answer
    wgsl msl spirv
    ;; the sweep's own, which it doesn't sweep
    sweep
    ;; a compiler of files, whose memory is not swept
    schwac
    ;; its text, which the session is given as it begins to answer, and
    ;; the arena itself
    repl))

;; Variables that are in no roots, and what is done with each instead.
(define not-roots
  '(;; an entry of these is taken out if nothing else has it (defs-lists!)
    c-nths c-rows c-severals c-sigrefs
    ;; and of this one, which is not in the memory that is swept
    ;; (forget-written!)
    writtens
    ;; a text that is in the heap by itself, and in no arena
    joining
    ;; places in the memory that is laid out, and not in the compiler's
    ;; (defs-numbers!)
    c-string-places c-string-given c-string-for spare pads olds retaken
    ;; the files read for a suggestion, in an arena of their own, given
    ;; back as each answer begins, before a sweep (files-forget!)
    near-files near-who near-forms
    ;; the judge's, in an arena of its own that is given back after each
    ;; core, and begun anew for the next (judged)
    own changes values-of var-stamps globals asked arounds set-vars
    ;; set and read within the one mistake that it is said in
    ;; (goal-short!)
    short-held
    ;; a compiler of files has these alone, if it is asked for them
    ;; (sures-kept!)
    claims needed needless
    ;; begun anew before anything reads them: for each function that is
    ;; trimmed (trim!) or asked about (params-set), and for each form
    ;; that is defined (definition-begins!)
    just-set sets written-by-macro))

(define (forms path)
  (call-with-input-file path
    (lambda (port)
      (let loop ([out '()])
        (let ([f (read port)])
          (if (eof-object? f) (reverse out) (loop (cons f out))))))))

(define (headed? form word)
  (and (pair? form) (eq? (car form) word)))

(let ([failed 0] [told 0] [names '()])
  (define (fail . said)
    (set! failed (+ failed 1))
    (printf "FAIL ~a\n" (apply format said)))
  (for-each
   (lambda (file)
     (let* ([library (string->symbol (path-root file))]
            [all (if (or (memq library others)
                         (not (equal? (path-extension file) "schwa")))
                     '()
                     (forms (string-append "schwa/" file)))]
            [roots (apply append
                          (map cddr (filter (lambda (f) (headed? f 'roots))
                                            all)))]
            [vars (filter (lambda (f) (headed? f 'var)) all)]
            [places (filter (lambda (f)
                              (or (headed? (caddr f) '@)
                                  (headed? (caddr f) '@?)))
                            vars)])
       (set! told (+ told (length roots)))
       (set! names (append (map cadr vars) names))
       (for-each
        (lambda (f)
          (unless (or (memq (cadr f) roots) (memq (cadr f) not-roots))
            (fail "~a of schwa/~a holds a place, and is not in its roots"
                  (cadr f) file)))
        places)
       (for-each
        (lambda (name)
          (unless (memq name (map cadr vars))
            (fail "schwa/~a has ~a in its roots, and no such variable"
                  file name)))
        roots)))
   (directory-list "schwa"))
  (for-each
   (lambda (name)
     (unless (memq name names)
       (fail "there is no ~a, which tests/sweep.ss says is no root" name)))
   not-roots)
  (when (zero? failed)
    (printf "a sweep is told of every variable that holds a place, ~a\n"
            told))
  (exit (if (zero? failed) 0 1)))
