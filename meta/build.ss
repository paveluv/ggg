;;; meta/build.ss — builds a module from a library and what it imports.
;;;
;;;   scheme --script meta/build.ss games/fireflies.schwa [name]
;;;
;;; loads the library in that file, an app's or a game's or a test's,
;;; which loads the libraries it imports. It writes out/name.wat, the
;;; module that their exports to the host reach, and assembles that text
;;; into out/name.wasm. It is run from the tree's root.

(define (build-main args)
  (when (null? args)
    (display "usage: scheme --script meta/build.ss file.schwa [name]\n")
    (exit 2))
  (let* ([top (car args)]
         [name (if (pair? (cdr args))
                   (cadr args)
                   (path-root (path-last top)))]
         [wat (format "out/~a.wat" name)]
         [wasm (format "out/~a.wasm" name)])
    (for-each load
              '("meta/instrs.ss" "meta/schwa.ss" "meta/prelude.ss"
                "meta/asm.ss" "meta/library.ss" "ggg/stack.ss"))
    (load-library! (path->library-name top))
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
