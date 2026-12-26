;;; meta/load.ss — loads the meta layer: schwa as Chez has it, and then
;;; schwa's own macros, which are written in schwa. A program that builds
;;; or checks a module loads this first, from the tree's root.

;; map, in the order written. Chez's own works a list out from its end,
;; two at a time, as it may; and the meta layer numbers things as it
;; maps, a module's types, a function's variables, the operands of a
;; form. With this map those are numbered as they are written, which is
;; what the compiler in schwa does too (tests/compile.sh).
(define map
  (let ()
    (define (in-order f ls)
      (if (null? ls)
          '()
          (let ([x (f (car ls))])
            (cons x (in-order f (cdr ls))))))
    (case-lambda
      [(f ls) (in-order f ls)]
      [(f ls . more)
       (let loop ([lists (cons ls more)])
         (if (exists null? lists)
             '()
             (let ([x (apply f (in-order car lists))])
               (cons x (loop (in-order cdr lists))))))])))

(for-each load
          '("meta/instrs.ss" "meta/schwa.ss" "meta/ops.ss" "meta/asm.ss"
            "meta/trim.ss" "meta/reader.ss" "meta/library.ss"
            "meta/suggest.ss" "meta/effects.ss" "meta/checked.ss"))
(load-prelude!)
