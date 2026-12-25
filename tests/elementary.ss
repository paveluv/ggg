;;; tests/elementary.ss — the exact values that tests/elementary.schwa
;;; holds ggg/math.schwa's functions of f64s to: worked out here in
;;; whole numbers as long as they need, with no float in between, and
;;; each written as the f64 nearest it and how far it is from that f64,
;;; in units in its last place: a fraction from -1/2 to 1/2, to four
;;; places, which is as near as an error bound needs. Of the angles,
;;; the logarithms, the powers and the fused multiply-add, at numbers
;;; drawn by a generator that gives the same ones every time, and at
;;; those where a function goes wrong first.
;;;
;;;   scheme --script tests/elementary.ss > tests/elementary-values.schwa
;;;   scheme --script tests/elementary.ss many N > out/many.txt
;;;   node tools/ulps.mjs out/elementary.wasm out/many.txt
;;;
;;; The second writes N numbers of each function, a line each, and the
;;; third measures the worst error over them, and Math's.

;;; ---------------------------------------------------------------- reals
;;; A real is a whole number of 2^-bits, which is as exact as the tests
;;; need by far: an f64 has 53 bits, and the least result here is above
;;; 2^-1100.

(define bits 1400)
(define one (expt 2 bits))

;; The real nearest below an exact number q.
(define (real q) (floor (* q one)))
(define (exact-of r) (/ r one))
(define (mul a b) (ash (* a b) (- bits)))
(define (div a b) (quotient (ash a bits) b))
(define (root a)
  (call-with-values (lambda () (exact-integer-sqrt (ash a bits)))
    (lambda (s rest) s)))

;; The sum of a series whose terms are worked out from each other, to
;; the first that is 0.
(define (series first next)
  (let loop ([n 0] [term first] [sum 0])
    (if (= term 0) sum (loop (+ n 1) (next n term) (+ sum term)))))

;; atan of 1/n, for a whole n > 1: 1/n - 1/(3n^3) + 1/(5n^5) - ...
(define (atan-inverse n)
  (let ([n2 (* n n)])
    (let loop ([k 0] [power (quotient one n)] [sum 0])
      (if (= power 0)
          sum
          (loop (+ k 1) (quotient power n2)
                (+ sum (* (if (even? k) 1 -1)
                          (quotient power (+ (* 2 k) 1)))))))))

;; Machin's: pi = 16 atan 1/5 - 4 atan 1/239.
(define pi (- (* 16 (atan-inverse 5)) (* 4 (atan-inverse 239))))

;; ln 2 = 2 atanh 1/3, and atanh z = z + z^3/3 + z^5/5 + ...
(define (atanh-real z)
  (let ([z2 (mul z z)])
    (let loop ([k 0] [power z] [sum 0])
      (if (= power 0)
          sum
          (loop (+ k 1) (mul power z2)
                (+ sum (quotient power (+ (* 2 k) 1))))))))
(define ln-2 (* 2 (atanh-real (quotient one 3))))

;; The sine and the cosine of a real r, |r| <= pi/4.
(define (sin-near r)
  (let ([r2 (mul r r)])
    (series r (lambda (n t)
                (- (quotient (mul t r2) (* (+ (* 2 n) 2) (+ (* 2 n) 3))))))))
(define (cos-near r)
  (let ([r2 (mul r r)])
    (series one (lambda (n t)
                  (- (quotient (mul t r2)
                               (* (+ (* 2 n) 1) (+ (* 2 n) 2))))))))

;; An exact number q less the nearest multiple k of pi/2: k, and what is
;; left as a real. Of a q up to 2^1024, k pi/2 is exact to 2^-370 here.
(define (quarter-turns q)
  (let* ([k (round (/ (* q 2 one) pi))]
         [r (- (real q) (quotient (* k pi) 2))])
    (values k r)))

(define (sin-cos-of q)
  (let-values ([(k r) (quarter-turns q)])
    (let ([s (sin-near r)] [c (cos-near r)])
      (case (modulo k 4)
        [(0) (values s c)]
        [(1) (values c (- s))]
        [(2) (values (- s) (- c))]
        [else (values (- c) s)]))))

;; atan of a real: past 1 from pi/2; the angle halved four times, by
;; atan z = 2 atan (z / (1 + sqrt (1 + z^2))), and then its series.
(define (atan-real z)
  (cond
    [(< z 0) (- (atan-real (- z)))]
    [(> z one) (- (quotient pi 2) (atan-real (div one z)))]
    [else
     (let halve ([z z] [times 0])
       (if (< times 4)
           (halve (div z (+ one (root (+ one (mul z z))))) (+ times 1))
           (let ([z2 (mul z z)])
             (* 16 (let loop ([k 0] [power z] [sum 0])
                     (if (= power 0)
                         sum
                         (loop (+ k 1) (mul power z2)
                               (+ sum (* (if (even? k) 1 -1)
                                         (quotient power
                                                   (+ (* 2 k) 1)))))))))))]))

(define (atan2-real y x)
  (cond
    [(and (= x 0) (= y 0)) 0]
    [(= x 0) (* (if (> y 0) 1 -1) (quotient pi 2))]
    [(> x 0) (atan-real (real (/ y x)))]
    [(>= y 0) (+ (atan-real (real (/ y x))) pi)]
    [else (- (atan-real (real (/ y x))) pi)]))

(define (asin-real x)
  (if (= (abs x) 1)
      (* x (quotient pi 2))
      (atan-real (div (real x) (root (real (- 1 (* x x))))))))

;; e to a real r: 2^k e^(r - k ln 2), as an exact number.
(define (exp-exact r)
  (let* ([k (round (/ r ln-2))]
         [s (- r (* k ln-2))])
    (* (expt 2 k)
       (exact-of (series one (lambda (n t) (quotient (mul t s) (+ n 1))))))))

;; ln of an exact q > 0: e ln 2 + ln m, of q = 2^e m, m from 1 up to 2;
;; ln m = 2 atanh ((m - 1)/(m + 1)).
(define (ln-real q)
  (let loop ([m q] [e 0])
    (cond
      [(>= m 2) (loop (/ m 2) (+ e 1))]
      [(< m 1) (loop (* m 2) (- e 1))]
      [else (+ (* e ln-2) (* 2 (atanh-real (real (/ (- m 1) (+ m 1))))))])))
(define ln-10 (ln-real 10))

;;; ---------------------------------------------------------------- doubles

;; The double nearest an exact q, a half to the even one, as an exact
;; number: what the double is. Past the greatest, endless (#f).
(define (ilog2 q)
  (let ([e (- (integer-length (numerator q))
              (integer-length (denominator q)))])
    (if (>= q (expt 2 e)) e (- e 1))))
(define (nearest q)
  (cond
    [(= q 0) 0]
    [(< q 0) (let ([n (nearest (- q))]) (and n (- n)))]
    [else
     (let* ([e (max (- (ilog2 q) 52) -1074)]
            [n (round (/ q (expt 2 e)))]
            [d (* n (expt 2 e))])
       (and (< d (expt 2 1024)) d))]))

;; Written as Chez writes a double, the fewest digits that read back.
(define (written d)
  (cond
    [(not d) "inf"]
    [(and (= d 0) (exact? d)) "0.0"]
    [else
     ;; a subnormal is written with its bits after a bar: 5e-324|1
     (let* ([s (number->string (inexact d))]
            [n (string-length s)])
       (let cut ([i 0])
         (cond [(= i n) s]
               [(char=? (string-ref s i) #\|) (substring s 0 i)]
               [else (cut (+ i 1))])))]))

;; An exact value as the double nearest it and how far it is from it,
;; in units in the last place of that double: below 2^-1022, 2^-1074.
(define (ulp-of d)
  (expt 2 (if (= d 0) -1074 (max (- (ilog2 (abs d)) 52) -1074))))
(define (pair q)
  (let ([hi (nearest q)])
    (list hi (if hi (/ (round (* 10000 (/ (- q hi) (ulp-of hi)))) 10000)
                 0))))

;;; ---------------------------------------------------------------- drawing

(define state 20261220)
(define (draw n)
  (set! state (modulo (+ (* state 6364136223846793005) 1442695040888963407)
                      (expt 2 64)))
  (modulo (quotient state (expt 2 20)) n))
(define (chance) (/ (draw (expt 2 40)) (expt 2 40)))
(define (between lo hi)
  (let ([lo (inexact->exact lo)] [hi (inexact->exact hi)])
    (+ lo (* (- hi lo) (chance)))))

;; A double whose size is from 2^lo up to 2^hi, of either sign.
(define (any-of lo hi)
  (let ([m (+ (expt 2 52) (draw (expt 2 52)))]
        [e (+ lo (draw (- hi lo)))])
    (nearest (* (if (= 0 (draw 2)) 1 -1) m (expt 2 (- e 52))))))
(define (positive-of lo hi) (abs (any-of lo hi)))
;; A double drawn evenly from lo to hi.
(define (evenly lo hi) (nearest (between lo hi)))

(define (many n f)
  (let loop ([i 0]) (if (= i n) '() (cons (f) (loop (+ i 1))))))

;; The double nearest k pi/2, and the ones either side of it.
(define (near-quarter k)
  (let ([d (nearest (/ (* k pi) (* 2 one)))]
        [step (expt 2 (- (ilog2 (/ (* k pi) (* 2 one))) 52))])
    (list (- d step) d (+ d step))))

;;; ---------------------------------------------------------------- functions

(define (sin-of x) (call-with-values (lambda () (sin-cos-of x))
                     (lambda (s c) (exact-of s))))
(define (cos-of x) (call-with-values (lambda () (sin-cos-of x))
                     (lambda (s c) (exact-of c))))
(define (tan-of x) (call-with-values (lambda () (sin-cos-of x))
                     (lambda (s c) (/ s c))))
(define (atan-of x) (exact-of (atan-real (real x))))
(define (atan2-of y x) (exact-of (atan2-real y x)))
(define (asin-of x) (exact-of (asin-real x)))
(define (acos-of x) (- (/ pi 2 one) (asin-of x)))
(define (exp-of x) (exp-exact (real x)))
(define (ln-of x) (exact-of (ln-real x)))
(define (log2-of x) (/ (ln-real x) ln-2))
(define (log10-of x) (/ (ln-real x) ln-10))
(define (pow-of x y)
  (let ([v (exp-exact (floor (* y (ln-real (abs x)))))])
    (if (and (< x 0) (odd? (numerator y))) (- v) v)))
(define (fma-of a b c) (+ (* a b) c))
;; Of e^x to 1400 bits; near 0, where the two of a difference are nearly
;; the same, that leaves 1300 of the least x drawn.
(define (sinh-of x) (let ([e (exp-of x)]) (/ (- e (/ 1 e)) 2)))
(define (cosh-of x) (let ([e (exp-of x)]) (/ (+ e (/ 1 e)) 2)))
(define (tanh-of x) (let ([e (exp-of (* 2 x))]) (/ (- e 1) (+ e 1))))

;;; ---------------------------------------------------------------- points

;; A power y of x such that y ln x is from -700 to 700.
(define (spread-power x)
  (let ([l (abs (inexact->exact (log (inexact x))))])
    (nearest (/ (between -700 700) (if (= l 0) 1 l)))))

(define angles
  (append
   (many 24 (lambda () (any-of -30 0)))
   (many 24 (lambda () (evenly -100 100)))
   (many 16 (lambda () (any-of 7 21)))
   (many 24 (lambda () (any-of 21 1024)))
   (apply append (map near-quarter '(1 2 3 4 5 6 7 8 100 1000 65536)))
   (list (nearest (/ (* (expt 2 20) pi) (* 2 one)))
         (* 6381956970095103 (expt 2 797))   ; nearest a quarter turn
         (expt 10 22) (- (expt 2 1024) (expt 2 971)) (expt 2 60))))

;; sin and cos near pi/4, tan's 0.6744 and the size where the
;; reduction changes: either side of each.
(define edges
  (list 0.78539816339744828 0.78539816339744839 0.67434 0.6743
        1647099.3291652855 1647099.3291652857 -2.4e-8))

(define slopes
  (append
   (many 40 (lambda () (any-of -30 70)))
   (many 24 (lambda () (evenly -3 3)))
   (list 0.4375 0.43749999999999994 0.6875 0.68749999999999989
         1.1875 1.1874999999999998 2.4375 2.4374999999999996
         (expt 2 66) 1e-300)))

(define pairs
  (append
   (many 32 (lambda () (list (evenly -4 4) (evenly -4 4))))
   (many 24 (lambda () (list (any-of -60 60) (any-of -60 60))))
   (many 8 (lambda () (list (any-of 900 1020) (any-of 900 1020))))
   (many 8 (lambda () (list (any-of -1070 -900) (any-of -1070 -900))))
   (list (list 1 -1) (list -1 -1) (list 1e-310 -2.0) (list 3.0 1e-300))))

(define sines
  (append
   (many 32 (lambda () (evenly -1 1)))
   (many 16 (lambda () (any-of -40 -1)))
   (map (lambda (k) (- 1 (expt 2 (- k)))) '(1 2 3 5 8 13 21 34 45 53))
   (map (lambda (k) (- (expt 2 (- k)) 1)) '(2 5 13 34 53))
   (list 0.5 0.49999999999999994 0.975 0.97499999999999998 -0.975
         1e-300)))

(define powers-of
  (append
   (many 40 (lambda () (evenly -745 709.7)))
   (many 16 (lambda () (any-of -40 0)))
   (many 8 (lambda () (evenly -745.1 -708.4)))
   (list 709.78 709.782712893384 -745.13321910194 -708.39641853226
         0.34657359027997264 1.0397207708399179)))

(define logs-of
  (append
   (many 40 (lambda () (positive-of -1022 1024)))
   (many 16 (lambda () (nearest (+ 1 (between -1/1000 1/1000)))))
   (map (lambda (k) (+ 1 (expt 2 (- k)))) '(10 20 30 40 52))
   (map (lambda (k) (- 1 (expt 2 (- k)))) '(10 20 30 40 53))
   (list (* 3 (expt 2 -1074)) (* 12345 (expt 2 -1074)) 0.70710678118654757
         1.4142135623730951 10 (- (expt 2 1024) (expt 2 971)))))

(define powers
  (append
   (many 32 (lambda () (list (positive-of -4 4) (evenly -40 40))))
   (many 16 (lambda ()
              (let ([x (positive-of -40 40)])
                (list x (spread-power x)))))
   (many 8 (lambda () (list (nearest (+ 1 (between -1/100000 1/100000)))
                            (evenly -1e7 1e7))))
   (list (list -2 3) (list -3.5 7) (list -0.5 -11) (list 10 22)
         (list 2 -1074) (list 2 1023) (list 0.9999999999999999 1e15))))

(define triples
  (append
   (many 24 (lambda () (list (any-of -20 20) (any-of -20 20)
                             (any-of -40 40))))
   (many 16 (lambda () (let ([a (any-of -20 20)] [b (any-of -20 20)])
                         (list a b (- (nearest (* a b)))))))
   (many 8 (lambda () (list (any-of 500 510) (any-of 500 510)
                            (any-of 990 1020))))
   (many 8 (lambda () (list (any-of -540 -520) (any-of -540 -520)
                            (any-of -1074 -1040))))
   (list (list 0.1 10 -1)
         (list 1.7976931348623157e308 2 -1.7976931348623157e308)
         (list (expt 2 -1074) 0.5 0) (list (expt 2 -1074) 1.5 0)
         (list (+ 1 (expt 2 -52)) (- 1 (expt 2 -52)) -1)
         (list (+ 1 (expt 2 -27)) (+ 1 (expt 2 -27)) (- -1 (expt 2 -26))))))

;; Last, so that what is drawn above is what it was.
(define hyperbolics
  (append
   (many 24 (lambda () (evenly -23 23)))
   (many 24 (lambda () (evenly -1/2 1/2)))
   (many 16 (lambda () (any-of -40 -1)))
   (many 8 (lambda () (evenly -710.4 710.4)))
   (list 0.35 0.34999999999999992 22 21.999999999999996 710.4758600739439
         709.782712893384 (expt 2 -1074))))

;;; ---------------------------------------------------------------- writing

;; Writes the numbers of a row, as many to a line as fit 80 columns, and
;; how many rows of `per` numbers there are, as name-rows.
(define (write-row name type per numbers)
  (printf "(const ~a-rows ~a)\n" (substring name 0 (- (string-length name) 3))
          (quotient (length numbers) per))
  (printf "(data ~a ~a" name type)
  (let loop ([ns numbers] [column (+ 7 (string-length name)
                                     (string-length type))])
    (unless (null? ns)
      (let ([s (car ns)])
        (if (> (+ column 1 (string-length s)) 79)
            (begin (printf "\n  ~a" s)
                   (loop (cdr ns) (+ 2 (string-length s))))
            (begin (printf " ~a" s)
                   (loop (cdr ns) (+ column 1 (string-length s))))))))
  (printf ")\n\n"))

;; The row of a function of one number: each x, and its value's two.
(define (of-one name f xs)
  (write-row name "f64" 3
             (apply append
                    (map (lambda (x)
                           (let ([x (inexact->exact x)])
                             (cons (written x) (map written (pair (f x))))))
                         xs))))

(define (of-two name f ps)
  (write-row name "f64" 4
             (apply append
                    (map (lambda (p)
                           (let ([x (inexact->exact (car p))]
                                 [y (inexact->exact (cadr p))])
                             (cons* (written x) (written y)
                                    (map written (pair (f x y))))))
                         ps))))

(define (of-three name f ts)
  (write-row name "f64" 4
             (apply append
                    (map (lambda (t)
                           (let ([a (inexact->exact (car t))]
                                 [b (inexact->exact (cadr t))]
                                 [c (inexact->exact (caddr t))])
                             (list (written a) (written b) (written c)
                                   (written (nearest (f a b c))))))
                         ts))))

(define (header)
  (printf ";;; tests/elementary-values.schwa — written by tests/elementary.ss,
;;; which says how: don't change it by hand. Each row is of a function,
;;; at a number x (and a second, y), and then the value exact at it, as
;;; the double nearest it and how far from that double it is, in units
;;; in its last place: of the fused multiply-add, a, b, c and the double
;;; nearest a b + c.

(library (tests elementary-values)
  (layer 101)
  (export sin-at cos-at tan-at atan-at atan2-at asin-at acos-at exp-at
          ln-at log2-at log10-at pow-at fma-at
          sin-rows cos-rows tan-rows atan-rows atan2-rows asin-rows
          acos-rows exp-rows ln-rows log2-rows log10-rows pow-rows
          fma-rows sinh-at cosh-at tanh-at sinh-rows cosh-rows tanh-rows))

"))

(define (all)
  (header)
  (of-one "sin-at" sin-of (append angles edges))
  (of-one "cos-at" cos-of (append angles edges))
  (of-one "tan-at" tan-of (append angles edges))
  (of-one "atan-at" atan-of slopes)
  (of-two "atan2-at" atan2-of pairs)
  (of-one "asin-at" asin-of sines)
  (of-one "acos-at" acos-of sines)
  (of-one "exp-at" exp-of powers-of)
  (of-one "ln-at" ln-of logs-of)
  (of-one "log2-at" log2-of logs-of)
  (of-one "log10-at" log10-of logs-of)
  (of-two "pow-at" pow-of powers)
  (of-three "fma-at" fma-of triples)
  (of-one "sinh-at" sinh-of hyperbolics)
  (of-one "cosh-at" cosh-of hyperbolics)
  (of-one "tanh-at" tanh-of hyperbolics))

;; For the measure over many: a line of a function's name, its x (and
;; y) and the two doubles, of n points of each, drawn as above.
(define (lines name f xs)
  (for-each (lambda (x)
              (let* ([x (inexact->exact x)] [v (pair (f x))])
                (printf "~a ~a ~a ~a\n" name (written x)
                        (written (car v)) (written (cadr v)))))
            xs))
(define (lines2 name f ps)
  (for-each (lambda (p)
              (let* ([x (inexact->exact (car p))] [y (inexact->exact (cadr p))]
                     [v (pair (f x y))])
                (printf "~a ~a ~a ~a ~a\n" name (written x) (written y)
                        (written (car v)) (written (cadr v)))))
            ps))

(define (spread n)
  (let ([xs (append (many n (lambda () (any-of -30 1024)))
                    (many n (lambda () (evenly -10 10))))])
    (lines "sin" sin-of xs)
    (lines "cos" cos-of xs)
    (lines "tan" tan-of xs))
  (let ([xs (many n (lambda () (any-of -30 70)))])
    (lines "atan" atan-of xs))
  (lines2 "atan2" atan2-of
          (many n (lambda () (list (any-of -60 60) (any-of -60 60)))))
  (let ([xs (append (many n (lambda () (evenly -1 1)))
                    (many n (lambda () (- 1 (expt 2 (- (draw 53)))))))])
    (lines "asin" asin-of xs)
    (lines "acos" acos-of xs))
  (lines "exp" exp-of (many n (lambda () (evenly -745 709.7))))
  (let ([xs (append (many n (lambda () (positive-of -1022 1024)))
                    (many n (lambda ()
                              (nearest (+ 1 (between -1/100 1/100))))))])
    (lines "ln" ln-of xs)
    (lines "log2" log2-of xs)
    (lines "log10" log10-of xs))
  (lines2 "pow" pow-of
          (many n (lambda ()
                    (let ([x (positive-of -40 40)])
                      (list x (spread-power x))))))
  (let ([xs (append (many n (lambda () (evenly -23 23)))
                    (many n (lambda () (evenly -1 1)))
                    (many n (lambda () (any-of -40 9))))])
    (lines "sinh" sinh-of xs)
    (lines "cosh" cosh-of xs)
    (lines "tanh" tanh-of xs)))

(let ([args (cdr (command-line))])
  (if (and (pair? args) (string=? (car args) "many"))
      (spread (string->number (cadr args)))
      (all)))
