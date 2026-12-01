;;; tests/floats.ss — writes a file of floats for the readers to be
;;; held to each other on (tests/programs.sh): the ones that rounding
;;; goes wrong on first, and then a few thousand drawn by a generator
;;; that gives the same ones every time.
;;;
;;;   scheme --script tests/floats.ss out/floats.schwa

(define state 20261201)

;; Returns the next number of a row that looks random, under n.
(define (draw n)
  (set! state (modulo (+ (* state 6364136223846793005) 1442695040888963407)
                      (expt 2 64)))
  (modulo (quotient state (expt 2 33)) n))

(define (digits n)
  (list->string
   (map (lambda (i) (string-ref "0123456789" (draw 10))) (iota n))))

;; What goes wrong first: the greatest float and the first past it; the
;; least, and halves of it; numbers a half-step from a float, and a hair
;; off that; powers of ten at both ends.
(define hard
  '("1.7976931348623157e308" "1.7976931348623158e308"
    "1.7976931348623159e308" "1.797693134862315807e308"
    "1.797693134862315808e308" "1e309" "1e308" "9e999" "9e-999"
    "4.9406564584124654e-324" "4.9e-324" "5e-324" "3e-324" "2e-324"
    "2.4703282292062327e-324" "2.4703282292062328e-324"
    "2.47032822920623272e-324" "2.2250738585072014e-308"
    "2.2250738585072011e-308" "2.2250738585072012e-308"
    "2.225073858507201136057409796709131975934819546351645648e-308"
    "9007199254740992.0" "9007199254740993.0" "9007199254740994.0"
    "9007199254740993.0000000000000000001" "9007199254740995.0"
    "9007199254740992.99999999999999999999"
    "0.1" "0.2" "0.3" "0.30000000000000004" "1.0000000000000002"
    "1.00000000000000011102230246251565404236316680908203125"
    "1.00000000000000011102230246251565404236316680908203124"
    "1.00000000000000011102230246251565404236316680908203126"
    "0.5" "0.0" "-0.0" "0e10" "0.000" "123456789012345678901234567890.0"
    "1e22" "1e23" "1e-22" "1e-23" "8.5e-5" "3.141592653589793"
    "0.000001" "1e-320" "1e-310" "123e-325" "0.00000000000000000001e340"
    "17976931348623157000000000000000000000000000e265"))

(let ([args (command-line-arguments)])
  (when (file-exists? (car args)) (delete-file (car args)))
  (call-with-output-file (car args)
    (lambda (out)
      (for-each (lambda (s) (display s out) (newline out)) hard)
      ;; digits of every length, with a point somewhere, times powers
      ;; of ten from one end of the floats to the other
      (do ([i 0 (+ i 1)]) ((= i 4000))
        (let* ([n (+ 1 (draw (if (zero? (draw 20)) 700 40)))]
               [whole (draw (+ n 1))]
               [ds (digits n)])
          (when (zero? (draw 2)) (display "-" out))
          (display (if (zero? whole) "0" (substring ds 0 whole)) out)
          (display "." out)
          (display (if (= whole n) "0" (substring ds whole n)) out)
          (display "e" out)
          (display (- (draw 720) 360 (if (zero? (draw 4)) whole 0)) out)
          (newline out))))))
