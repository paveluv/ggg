;;; tests/sources.ss — checks the rules that the tree's sources keep.
;;;
;;;   scheme --script tests/sources.ss
;;;
;;; Every line of every source file is at most 80 characters, counted as
;;; Unicode characters. What a build writes (out/) is not a source, though
;;; the WAT that the meta layer prints keeps to the same width wherever a
;;; form can be broken.

(define most-columns 80)

;; The files and folders of the tree that are not its sources: what a
;; build writes, what a host has had fetched for it (npm's packages, a
;; library unpacked), a built module wherever it is kept, a picture, and
;; a recording.
(define (skipped? name)
  (or (char=? (string-ref name 0) #\.)
      (member name '("out" "node_modules" "unpacked"))
      (member (path-extension name) '("wasm" "png" "mp3"))))

;; Returns the tree's source files under dir, as paths.
(define (source-files dir)
  (apply append
         (map (lambda (name)
                (let ([path (if (string=? dir ".")
                                name
                                (string-append dir "/" name))])
                  (cond [(skipped? name) '()]
                        [(file-directory? path) (source-files path)]
                        [else (list path)])))
              (sort string<? (directory-list dir)))))

;; Returns the lines of the file at path that are too long, as
;; ((line . columns) ...).
(define (long-lines path)
  (call-with-input-file path
    (lambda (port)
      (let loop ([n 1] [long '()])
        (let ([line (get-line port)])
          (cond
            [(eof-object? line) (reverse long)]
            [(> (string-length line) most-columns)
             (loop (+ n 1) (cons (cons n (string-length line)) long))]
            [else (loop (+ n 1) long)]))))))

(let ([failed 0] [files (source-files ".")])
  (for-each
   (lambda (path)
     (for-each
      (lambda (l)
        (set! failed (+ failed 1))
        (printf "~a:~a: ~a columns, and ~a is the most\n" path (car l)
                (cdr l) most-columns))
      (long-lines path)))
   files)
  (printf "~a files; ~a\n" (length files)
          (if (zero? failed)
              "every line fits"
              (format "~a lines are too long" failed)))
  (exit (if (zero? failed) 0 1)))
