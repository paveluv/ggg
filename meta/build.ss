;;; meta/build.ss — builds a module from its top file and what that
;;; imports.
;;;
;;;   scheme --script meta/build.ss games/fireflies.schwa [name] [word ...]
;;;
;;; loads the file, an app's or a game's or a test's, which begins
;;; (module ...), and the libraries it imports. It writes out/name.wat, the
;;; module that their exports to the host reach, and assembles that text
;;; into out/name.wasm. It is run from the tree's root. The words after
;;; the module's name are the compiler in schwa's too, and may be one,
;;; with + between them: with `names` the module says its variables'
;;; names, for a debugger, and with `checks` it is built to check itself
;;; as it runs, for tests; with `keep` the module that is there stays
;;; until this one is made. A name that is such a word, or has a + in
;;; it, is taken for what it is built for, and the module's name is its
;;; file's.

(define (words-of arg)
  (let loop ([chars (string->list arg)] [word '()])
    (cond
      [(null? chars) (list (list->string (reverse word)))]
      [(char=? (car chars) #\+)
       (cons (list->string (reverse word)) (loop (cdr chars) '()))]
      [else (loop (cdr chars) (cons (car chars) word))])))

(define (word? word)
  (or (member word '("wasm" "names" "checks" "keep")) (schwacs? word)))

;; Whether a word is said as an option is elsewhere, as --checks is of
;; ./build program: here it is no name, and is refused as a word.
(define (option? arg)
  (and (> (string-length arg) 1) (string=? (substring arg 0 2) "--")))

;; What the compiler in schwa does and this one does not: shaders, and a
;; list of what is used as a place.
(define (schwacs? word)
  (member word '("wgsl" "spirv" "msl" "places")))

(define (build-main args)
  (when (null? args)
    (display "usage: scheme --script meta/build.ss file.schwa [name] \
              [names] [checks] [keep]\n")
    (exit 2))
  (let* ([top (car args)]
         [named (and (pair? (cdr args))
                     (null? (cdr (words-of (cadr args))))
                     (not (option? (cadr args)))
                     (not (word? (cadr args))))]
         [name (if named (cadr args) (path-root (path-last top)))]
         [words (apply append
                       (map words-of (if named (cddr args) (cdr args))))]
         [wat (format "out/~a.wat" name)]
         [wasm (format "out/~a.wasm" name)]
         [kept (member "keep" words)]
         ;; what is made beside the one that is kept, and then has its name
         [made (if kept (string-append wasm ".new") wasm)])
    ;; a module made before is no more, unless it is to be kept: a build
    ;; that fails leaves none, and so nothing runs what it was
    (when (file-exists? made) (delete-file made))
    (when (file-exists? wat) (delete-file wat))
    (load "meta/load.ss")
    (for-each
     (lambda (word)
       (unless (word? word)
         (schwa-error "the Chez compiler knows no ~a: a module is built \
                       with names, checks or keep"
                      word))
       (when (schwacs? word)
         (printf "~a is schwac's, and does nothing here\n" word)))
     words)
    (when (member "names" words) (set! *variable-names* #t))
    (when (member "checks" words) (set! *checks* #t))
    (let ([lib (load-library! (path->library-name top))])
      (unless (lib-module? lib)
        (schwa-error "~a is a library: a build begins from a module's \
                      top file, (module ~s ...)"
                     top (lib-name lib))))
    (unless (file-directory? "out") (mkdir "out"))
    ;; Expansion can stop while the module is being written.
    (guard (c [else (when (file-exists? wat) (delete-file wat)) (raise c)])
      (call-with-output-file wat print-module))
    (let ([size (assemble-file wat made)])
      (when kept (rename-file made wasm))
      (printf "~a: ~a bytes; ~a: ~a bytes of memory laid out\n" wasm size
              name *static-top*))))

(guard (c [#t (display-condition c (current-error-port))
              (newline (current-error-port))
              (exit 1)])
  (build-main (command-line-arguments)))
