;;; meta/build.ss — builds a module from its top file and what that
;;; imports.
;;;
;;;   scheme --script meta/build.ss games/fireflies.schwa [name] [names]
;;;
;;; loads the file, an app's or a game's or a test's, which begins
;;; (module ...), and the libraries it imports. It writes out/name.wat, the
;;; module that their exports to the host reach, and assembles that text
;;; into out/name.wasm. It is run from the tree's root. With `names`
;;; after the module's name, the module says its variables' names too,
;;; for a debugger, as the compiler in schwa's does when it is asked.

(define (build-main args)
  (when (null? args)
    (display "usage: scheme --script meta/build.ss file.schwa [name] \
              [names]\n")
    (exit 2))
  (let* ([top (car args)]
         [name (if (pair? (cdr args))
                   (cadr args)
                   (path-root (path-last top)))]
         [wat (format "out/~a.wat" name)]
         [wasm (format "out/~a.wasm" name)])
    ;; a module made before is no more: a build that fails leaves none,
    ;; and so nothing runs what it was
    (when (file-exists? wasm) (delete-file wasm))
    (load "meta/load.ss")
    (when (and (pair? (cdr args)) (member "names" (cddr args)))
      (set! *variable-names* #t))
    (let ([lib (load-library! (path->library-name top))])
      (unless (lib-module? lib)
        (schwa-error "~a is a library: a build begins from a module's \
                      top file, (module ~s ...)"
                     top (lib-name lib))))
    (unless (file-directory? "out") (mkdir "out"))
    (when (file-exists? wat) (delete-file wat))
    (call-with-output-file wat print-module)
    (let ([size (assemble-file wat wasm)])
      (printf "~a: ~a bytes; ~a: ~a bytes of memory laid out\n" wasm size
              name *static-top*))))

(guard (c [#t (display-condition c (current-error-port))
              (newline (current-error-port))
              (exit 1)])
  (build-main (command-line-arguments)))
