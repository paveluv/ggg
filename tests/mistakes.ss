;;; tests/mistakes.ss — builds each part of tests/mistakes.schwa, which
;;; tests/mistakes.mjs left as out/mistakes/mN.schwa, with the compiler
;;; that Chez runs, and writes what it said of each, out/mistakes-chez.txt,
;;; as that one writes what the compiler in schwa said.
;;;
;;;   scheme --script tests/mistakes.ss

(load "meta/load.ss")

;; The names of the parts, in the order they are in the file.
(define (part-names)
  (call-with-input-file "tests/mistakes.schwa"
    (lambda (in)
      (let loop ([begun #f] [names '()])
        (let ([line (get-line in)])
          (cond
            [(eof-object? line) (reverse names)]
            [(and (not begun) (string=? line "")) (loop #t names)]
            [(and begun (> (string-length line) 4)
                  (string=? (substring line 0 4) ";;; "))
             (loop begun
                   (cons (substring line 4 (string-length line)) names))]
            [else (loop begun names)]))))))

;; Returns s with every part of it that is `old` as `new`.
(define (replaced s old new)
  (let ([n (string-length old)])
    (let loop ([i 0] [from 0] [done '()])
      (cond
        [(> (+ i n) (string-length s))
         (apply string-append
                (reverse (cons (substring s from (string-length s)) done)))]
        [(string=? (substring s i (+ i n)) old)
         (loop (+ i n) (+ i n)
               (cons new (cons (substring s from i) done)))]
        [else (loop (+ i 1) from done)]))))

;; Builds part i: loads it, and expands its functions in the order they
;; were defined. Returns what was said, or "taken".
(define (built i)
  (let ([path (format "out/mistakes/m~a.schwa" i)]
        [name `(out mistakes ,(sym "m" i))])
    (guard (c [#t (replaced
                   (replaced (condition-text c) "Exception in schwa: " "")
                   (string-append path ":") "line ")])
      (let ([lib (load-library-forms! name path (read-forms path))])
        (for-each
         (lambda (d) (when (and (fn? d) (fn-body d)) (expand-fn! d)))
         (list-sort (lambda (a b) (< (fn-seq a) (fn-seq b)))
                    (filter fn? (vector->list
                                 (hashtable-values (lib-defs lib))))))
        (when (lib-checked? lib) (effect-check! lib #f #f))
        "taken"))))

(call-with-output-file "out/mistakes-chez.txt"
  (lambda (out)
    (let loop ([names (part-names)] [i 0])
      (unless (null? names)
        (fprintf out "> ~a\n~a\n" (car names) (built i))
        (loop (cdr names) (+ i 1)))))
  'truncate)
