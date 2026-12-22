;;; tools/math-fits.ss — works out every constant and table that the
;;; functions of f64s of ggg/math.schwa use, and writes them as
;;; ggg/math-fits.schwa:
;;;
;;;   scheme --script tools/math-fits.ss > ggg/math-fits.schwa
;;;   scheme --script tools/math-fits.ss survey     how good each degree is
;;;
;;; Nothing here is copied from another library. Every number is worked
;;; out from its definition:
;;;
;;; - Reals are whole numbers of 2^-320 (fixed point). pi is Machin's
;;;   formula, ln 2 is 2 atanh 1/3, and sin, cos, exp, atanh, atan and
;;;   asin are their Taylor series, summed until a term is 0. atan halves
;;;   its angle four times first, by atan z = 2 atan (z / (1 + sqrt (1 +
;;;   z^2))), so that its series is short.
;;; - A polynomial is fitted by Remez's exchange: on a grid of 4096
;;;   points over its interval, the coefficients whose weighted error
;;;   (relative to the whole function, as the code uses it) alternates
;;;   in sign with equal size at n + 1 points are solved for exactly, in
;;;   rationals; the grid's extremes become the next n + 1 points, until
;;;   the largest error is within 1/10000 of the least at those points.
;;; - Then each coefficient is rounded to the nearest double, the first
;;;   (largest) first, and the ones after it are fitted again with it
;;;   fixed, so that they make up for what the rounding moved.
;;; - A split constant, as pi/2 = P1 + P2 + P3, has a first part of so
;;;   few bits that its product with any multiple the code takes is
;;;   exact, and each part after it is what is left, rounded to 53 bits.
;;; - A table's entry is a double nearest its value, and where the code
;;;   needs more, a double nearest what is left. An f32 was enough for
;;;   that, but natively (wasm2c's) an f32 read as an f64 is tested for
;;;   NaN first, a compare and a jump, and was slower.
;;; - Each polynomial is written as a macro that works it out by Estrin's
;;;   scheme, (c0 + c1 x) + x^2 (c2 + c3 x) + x^4 ((c4 + c5 x) + ...),
;;;   x^2 and x^4 worked out beside the pairs: of 6 or 7 terms, three
;;;   steps of a multiply and an add that wait on each other, where
;;;   Horner's way has five or six, and such waits are what bounds these
;;;   functions' time. pairs, (c0 + c1 x) + x^2 ((c2 + c3 x) + ...), is
;;;   written too, as it multiplies less: tan's tail, which the answer
;;;   waits for no more than for the rest, was 1.5% faster so natively.
;;;
;;; exp's table and the logarithms' are as small as keeps every function
;;; within about 0.5 of an ulp: 32 values of 2^(j/32), 64 parts of
;;; logarithms (exp-bits, log-bits below; 64 and 128 were up to 6%
;;; faster, at 1.4 KB more).
;;;
;;; The survey prints, for each fit, the largest relative error of the
;;; polynomial with its coefficients rounded, as a power of 2, for a few
;;; degrees: the code takes the least degree that is below 2^-58 or so.

;;; ---------------------------------------------------------------- reals

(define bits 320)
(define one (expt 2 bits))

(define (fx q) (round (* q one)))            ; an exact number as a real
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

;; atan 1/n of a whole n > 1, for Machin's pi = 16 atan 1/5 - 4 atan 1/239
(define (atan-inverse n)
  (let ([n2 (* n n)])
    (let loop ([k 0] [power (quotient one n)] [sum 0])
      (if (= power 0)
          sum
          (loop (+ k 1) (quotient power n2)
                (+ sum (* (if (even? k) 1 -1)
                          (quotient power (+ (* 2 k) 1)))))))))
(define pi (- (* 16 (atan-inverse 5)) (* 4 (atan-inverse 239))))

;; atanh z = z + z^3/3 + z^5/5 + ..., of a real |z| < 1
(define (atanh-real z)
  (let ([z2 (mul z z)])
    (let loop ([k 0] [power z] [sum 0])
      (if (= power 0)
          sum
          (loop (+ k 1) (mul power z2)
                (+ sum (quotient power (+ (* 2 k) 1))))))))
(define ln-2 (* 2 (atanh-real (quotient one 3))))

;; ln of an exact q > 0: e ln 2 + 2 atanh ((m - 1)/(m + 1)), q = 2^e m
(define (ln-real q)
  (let loop ([m q] [e 0])
    (cond
      [(>= m 2) (loop (/ m 2) (+ e 1))]
      [(< m 1) (loop (* m 2) (- e 1))]
      [else (+ (* e ln-2) (* 2 (atanh-real (fx (/ (- m 1) (+ m 1))))))])))
(define ln-10 (ln-real 10))

(define (sin-real x)
  (let ([x2 (mul x x)])
    (series x (lambda (n t)
                (- (quotient (mul t x2) (* (+ (* 2 n) 2) (+ (* 2 n) 3))))))))
(define (cos-real x)
  (let ([x2 (mul x x)])
    (series one (lambda (n t)
                  (- (quotient (mul t x2) (* (+ (* 2 n) 1) (+ (* 2 n) 2))))))))
(define (exp-real x)
  (series one (lambda (n t) (quotient (mul t x) (+ n 1)))))

;; atan of a real z: of z past 1, pi/2 less atan 1/z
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

;; asin x = atan (x / sqrt (1 - x^2)), of a real |x| < 1
(define (asin-real x)
  (atan-real (div x (root (- one (mul x x))))))

;;; ---------------------------------------------------------------- doubles

;; The power of 2 at or below an exact q > 0.
(define (ilog2 q)
  (let ([e (- (integer-length (numerator q))
              (integer-length (denominator q)))])
    (if (>= q (expt 2 e)) e (- e 1))))

;; The number of n significant bits nearest an exact q, a half to the
;; even one; and the double nearest it, of a q of a normal double's size.
(define (round-bits q n)
  (if (= q 0)
      0
      (let* ([a (abs q)]
             [e (- (ilog2 a) (- n 1))]
             [m (round (/ a (expt 2 e)))])
        (* (if (< q 0) -1 1) m (expt 2 e)))))
(define (dbl q) (round-bits q 53))

;; The double of an f64's bits.
(define (of-bits b)
  (let ([e (bitwise-bit-field b 52 63)]
        [f (bitwise-bit-field b 0 52)])
    (* (+ (expt 2 52) f) (expt 2 (- e 1075)))))

;; As Chez writes the double d: the fewest digits that read back.
(define (written d)
  (if (= d 0) "0.0" (number->string (inexact d))))

;;; ---------------------------------------------------------------- Remez

;; Solves a square system exactly: rows of coefficients, and right sides.
(define (solve rows rhs)
  (let* ([n (length rows)]
         [m (list->vector
             (map (lambda (r b) (list->vector (append r (list b))))
                  rows rhs))])
    (do ([col 0 (+ col 1)]) ((= col n))
      (let ([p (let find ([r col])
                 (if (= 0 (vector-ref (vector-ref m r) col))
                     (find (+ r 1))
                     r))])
        (let ([t (vector-ref m p)])
          (vector-set! m p (vector-ref m col))
          (vector-set! m col t)))
      (let* ([prow (vector-ref m col)]
             [pv (vector-ref prow col)])
        (do ([r 0 (+ r 1)]) ((= r n))
          (unless (= r col)
            (let* ([row (vector-ref m r)]
                   [f (/ (vector-ref row col) pv)])
              (unless (= f 0)
                (do ([c col (+ c 1)]) ((> c n))
                  (vector-set! row c (- (vector-ref row c)
                                        (* f (vector-ref prow c)))))))))))
    (map (lambda (i)
           (/ (vector-ref (vector-ref m i) n) (vector-ref (vector-ref m i) i)))
         (iota n))))

;; A fit's grid: 4096 points over [a, b], exact, each the middle of its
;; part, so that none is 0 where a is.
(define grid-size 4096)
(define debug? #f)
(define (grid a b)
  (let ([v (make-vector grid-size)])
    (do ([i 0 (+ i 1)]) ((= i grid-size) v)
      (vector-set! v i (+ a (* (- b a) (/ (+ i 1/2) grid-size)))))))

;; The weighted errors at every point of the grid, as reals, of the
;; coefficients cs of the powers, against the target values fs; the
;; powers of the points as reals are in table, by the power.
(define (errors table fs ws powers cs)
  (let ([terms (map (lambda (c p) (cons (fx c) (cdr (assv p table))))
                    cs powers)])
    (vector-map
     (lambda (f w i)
       (mul w (- f (apply + (map (lambda (t)
                                   (mul (car t) (vector-ref (cdr t) i)))
                                 terms)))))
     fs ws (list->vector (iota (vector-length fs))))))

;; The point of the largest error in each run of errors of one sign,
;; and so alternating; of more than count, the end of the smaller
;; error is dropped until there are count. #f if there are fewer.
(define (extremes errs count)
  (let* ([m (vector-length errs)]
         [runs
          (let loop ([i 0] [runs '()] [sign 0] [best #f])
            (if (= i m)
                (reverse (if best (cons best runs) runs))
                (let* ([e (vector-ref errs i)]
                       [s (cond [(> e 0) 1] [(< e 0) -1] [else sign])])
                  (cond
                    [(= s 0) (loop (+ i 1) runs sign best)]
                    [(= s sign)
                     (loop (+ i 1) runs sign
                           (if (> (abs e) (abs (vector-ref errs best)))
                               i
                               best))]
                    [else (loop (+ i 1) (if best (cons best runs) runs)
                                s i)]))))])
    (let trim ([runs runs])
      (cond
        [(< (length runs) count) #f]
        [(= (length runs) count) runs]
        [(< (abs (vector-ref errs (car runs)))
            (abs (vector-ref errs (car (last-pair runs)))))
         (trim (cdr runs))]
        [else (trim (reverse (cdr (reverse runs))))]))))

(define (largest errs)
  (let loop ([i 0] [most 0])
    (if (= i (vector-length errs))
        most
        (loop (+ i 1) (max most (abs (vector-ref errs i)))))))

;; The coefficients of the powers whose weighted error against the
;; target, over the grid, is least at its largest: exact numbers.
(define (remez xs table fs ws powers)
  (let* ([n (length powers)]
         [m (vector-length xs)]
         [start (map (lambda (k)
                       ;; spread as a Chebyshev polynomial's extremes,
                       ;; but not evenly about the middle: points either
                       ;; side of it alike make the system singular of
                       ;; a weight alike either side
                       ;; nor at the first point, whose weight may be
                       ;; 0 as a real
                       (exact (round (* (- m 1)
                                        (+ 0.002
                                           (* 0.998
                                              (expt (/ (- 1 (cos (/ (* 3.1416
                                                                       k)
                                                                    n)))
                                                       2)
                                                    1.1)))))))
                     (iota (+ n 1)))])
    (let loop ([ref start] [times 0])
      (let* ([rows (map (lambda (j k)
                          (append (map (lambda (p)
                                         (expt (vector-ref xs j) p))
                                       powers)
                                  (list (/ (if (even? k) one (- one))
                                           (vector-ref ws j)))))
                        ref (iota (+ n 1)))]
             [rhs (map (lambda (j) (exact-of (vector-ref fs j))) ref)]
             [solved (solve rows rhs)]
             [cs (list-head solved n)]
             [errs (errors table fs ws powers cs)]
             [most (largest errs)]
             [least (apply min (map (lambda (j) (abs (vector-ref errs j)))
                                    ref))]
             [next (extremes errs (+ n 1))])
        (when debug?
          (printf "~a ~a ~a\n" times ref (log2-of (exact-of most))))
        (if (or (not next) (= times 60) (= most 0)
                (< (- most least) (/ most 10000)))
            cs
            (loop next (+ times 1)))))))

;; Fits the powers to f (the part of the function they stand for),
;; weighted by w, over [a, b], each coefficient rounded to a double in
;; turn and the rest fitted again: the doubles, and the largest error
;; of them all, as an exact number. Of each fit the first power, p0, is
;; taken out: f / x^p0 is fitted by the powers less p0, weighted by
;; |x|^p0 w, which is the same error, as an ordinary polynomial is
;; fitted. Powers that all vanish at 0 are no Haar system on an interval
;; about 0, where their error must change sign, and Remez's exchange
;; goes wrong there. Over an interval about 0 that is still so once a
;; coefficient is rounded, whose error is a lower power than the rest:
;; there they are all rounded at once, which the survey shows costs
;; nothing much, as the intervals about 0 are short.
(define (fit f w a b powers)
  (let* ([xs (grid a b)]
         [ws (vector-map (lambda (x) (w (fx x))) xs)]
         [table (map (lambda (p)
                       (cons p (vector-map (lambda (x) (fx (expt x p))) xs)))
                     (iota (+ 1 (apply max powers))))])
    (let loop ([powers powers]
               [fs (vector-map (lambda (x) (f (fx x))) xs)]
               [done '()])
      (if (null? powers)
          (values (reverse done) (exact-of (largest (vector-map mul ws fs))))
          (let* ([p0 (car powers)]
                 [x-p0 (cdr (assv p0 table))]
                 [cs (remez xs table
                            (vector-map (lambda (f x) (round (/ f (expt x p0))))
                                        fs xs)
                            (vector-map (lambda (w x)
                                          (round (* w (expt (abs x) p0))))
                                        ws xs)
                            (map (lambda (p) (- p p0)) powers))]
                 [c (dbl (car cs))])
            (if (< a 0)
                (let ([cs (map dbl cs)])
                  (values (append (reverse done) cs)
                          (exact-of
                           (largest (errors table fs ws powers cs)))))
                (loop (cdr powers)
                      (vector-map (lambda (f x) (- f (mul (fx c) x)))
                                  fs x-p0)
                      (cons c done))))))))

;; The powers from first up by step, count of them.
(define (powers first step count)
  (map (lambda (k) (+ first (* k step))) (iota count)))

;;; ---------------------------------------------------------------- what

(define half-pi (quotient pi 2))

;; sin r = r + r^3 S(r^2) and cos r = 1 - r^2/2 + r^4 C(r^2) over
;; |r| <= pi/4 and a little: the reduction's r may be past it by a hair.
(define angle-most (+ (exact-of (quotient pi 4)) (expt 2 -30)))
(define (sin-fit n)
  (fit (lambda (x) (- (sin-real x) x))
       (lambda (x) (div one (sin-real x)))
       0 angle-most (powers 3 2 n)))
(define (cos-fit n)
  (fit (lambda (x) (+ (- (cos-real x) one) (quotient (mul x x) 2)))
       (lambda (x) (div one (cos-real x)))
       0 angle-most (powers 4 2 n)))

;; exp's table has 2^exp-bits values, the logarithms' 2^log-bits parts
(define exp-bits 5)
(define log-bits 6)

;; e^r = 1 + r + r^2/2 + r^3 E(r) over |r| <= ln 2 / 2^(exp-bits + 1)
;; and a little
(define exp-most (+ (exact-of (quotient ln-2 (expt 2 (+ exp-bits 1))))
                    (expt 2 -40)))
(define (exp-fit n)
  (fit (lambda (x) (- (exp-real x) one x (quotient (mul x x) 2)))
       (lambda (x) (div one (exp-real x)))
       (- exp-most) exp-most (powers 3 1 n)))

;; atan t = t + t^3 A(t^2) over |t| <= 7/64 and a little
(define atan-most 0.11)
(define (atan-fit n)
  (fit (lambda (x) (- (atan-real x) x))
       (lambda (x) (div one (atan-real x)))
       0 (exact atan-most) (powers 3 2 n)))

;; asin x = x + x^3 B(x^2) over |x| <= 1/2
(define (asin-fit n)
  (fit (lambda (x) (- (asin-real x) x))
       (lambda (x) (div one (asin-real x)))
       0 1/2 (powers 3 2 n)))

;;; ---------------------------------------------------------------- tables

;; Logarithms: an x's bits less log-offset are e, its power of 2, and m,
;; from 0.70 up to 1.40, in 2^log-bits parts by the bits after the
;; exponent's; 1 is in the middle of part j1, 19/32 of the way. Of each,
;; inv is 1 over its middle, rounded to 10 bits, so that m inv is exact
;; of an m of 43; and -ln inv as a double and the rest as another. r =
;; m inv - 1 is from -log-most up to it, and ln (1 + r) = r - r^2/2 +
;; r^3 Q(r) there.
(define log-count (expt 2 log-bits))
(define log-shift (- 52 log-bits))
(define j1 (quotient (* 19 log-count) 32))
(define log-offset (- #x3FF0000000000000
                      (* (+ (* 2 j1) 1) (expt 2 (- log-shift 1)))))
(define log-parts
  (map (lambda (j)
         (let* ([lo (of-bits (+ log-offset (* j (expt 2 log-shift))))]
                [hi (of-bits (+ log-offset (* (+ j 1) (expt 2 log-shift))))]
                [inv (if (= j j1) 1 (round-bits (/ 2 (+ lo hi)) 10))]
                [t (- (ln-real inv))]
                [t-hi (dbl (exact-of t))]
                [t-lo (dbl (- (exact-of t) t-hi))]
                [most (max (abs (- (* lo inv) 1)) (abs (- (* hi inv) 1)))])
           (list inv t-hi t-lo most)))
       (iota log-count)))
(define log-most (apply max (map cadddr log-parts)))
(define (log-fit n)
  (fit (lambda (x)
         (- (ln-real (+ 1 (exact-of x))) x (- (quotient (mul x x) 2))))
       (lambda (x) (div one (abs x)))
       (- log-most) log-most (powers 3 1 n)))

;; 2^(j/n), n = 2^exp-bits, j from 0 to n - 1, as a double and the rest
;; as another.
(define exp-count (expt 2 exp-bits))
(define exp-table
  (map (lambda (j)
         (let* ([v (exact-of (exp-real (quotient (* j ln-2) exp-count)))]
                [hi (dbl v)])
           (list hi (dbl (- v hi)))))
       (iota exp-count)))

;; atan (j/32), j from 0 to 32, as a double and the rest as another.
(define atan-table
  (map (lambda (j)
         (let* ([v (exact-of (atan-real (fx (/ j 32))))]
                [hi (dbl v)])
           (list hi (dbl (- v hi)))))
       (iota 33)))

;;; ---------------------------------------------------------------- splits

;; q as a first part of n bits and the rest in doubles: count parts.
(define (split q n count)
  (let loop ([q q] [n n] [count count])
    (if (= count 0)
        '()
        (let ([part (round-bits q n)])
          (cons part (loop (- q part) 53 (- count 1)))))))

;;; ---------------------------------------------------------------- writing

(define (column-write items start indent)
  (let loop ([items items] [column start])
    (unless (null? items)
      (let ([s (car items)])
        (if (> (+ column 1 (string-length s)) 79)
            (begin (printf "\n~a~a" (make-string indent #\space) s)
                   (loop (cdr items) (+ indent (string-length s))))
            (begin (printf " ~a" s)
                   (loop (cdr items) (+ column 1 (string-length s)))))))))

(define names '())
(define (named! name) (set! names (cons name names)))

(define (const name q)
  (named! name)
  (printf "(const ~a ~a)\n" name (written q)))

;; c0 + c1 x + ... of the names cs by Estrin's scheme, as a list: the
;; first 2^k terms, 2^k the largest power below their count, plus x^(2^k)
;; (r2, r4 or r8) times the rest, each worked out so.
(define (estrin cs)
  (let ([n (length cs)])
    (cond
      [(= n 1) (car cs)]
      [(= n 2) `(+ ,(car cs) (* r ,(cadr cs)))]
      [else
       (let* ([k (let loop ([k 1]) (if (< (* 2 k) n) (loop (* 2 k)) k))]
              [power (string->symbol (format "r~a" k))])
         `(+ ,(estrin (list-head cs k))
             (* ,power ,(estrin (list-tail cs k)))))])))

;; The powers of r that Estrin's scheme of n terms takes, as let's binds.
(define (estrin-powers n)
  (let loop ([k 2] [from 'r])
    (if (< k n)
        (cons (format "[r~a (* ~a ~a)]" k from from)
              (loop (* 2 k) (string->symbol (format "r~a" k))))
        '())))

;; Prints a list as schwa, broken at 79 columns where an operand starts.
(define (form-write x column indent)
  (let ([flat (format "~s" x)])
    (if (or (not (pair? x)) (<= (+ column (string-length flat)) 79))
        (begin (display flat) (+ column (string-length flat)))
        (begin
          (printf "(~a " (car x))
          (let ([inner (+ column 2 (string-length (symbol->string (car x))))])
            (let loop ([xs (cdr x)] [at inner] [first #t])
              (if (null? xs)
                  (begin (display ")") (+ at 1))
                  (let ([at (if first
                                at
                                (begin (printf "\n~a" (make-string inner
                                                                    #\space))
                                       inner))])
                    (loop (cdr xs) (form-write (car xs) at inner) #f)))))))))

;; A macro, (name r), of the polynomial of the coefficients prefix-0 ...
(define (poly name prefix count)
  (named! name)
  (printf "(macro (~a r)\n  (let (" name)
  (let ([binds (estrin-powers count)])
    (if (null? binds)
        (printf ")\n    ")
        (begin
          (display (car binds))
          (for-each (lambda (b) (printf "\n        ~a" b)) (cdr binds))
          (printf ")\n    "))))
  (form-write (estrin (map (lambda (k)
                             (string->symbol (format "~a-~a" prefix k)))
                           (iota count)))
              4 4)
  (printf "))\n"))

;; A whole number as a constant
(define (whole name n)
  (named! name)
  (printf "(const ~a ~a)\n" name n))

(define (data name type qs)
  (named! name)
  (printf "(data ~a ~a" name type)
  (column-write (map written qs) (+ 7 (string-length name)
                                    (string-length type))
                2)
  (printf ")\n"))

;; The coefficients of a fit as constants name-0, name-1, ...
(define (coefficients name cs)
  (for-each (lambda (c k) (const (format "~a-~a" name k) c))
            cs (iota (length cs))))

;; Says a fit's degree and its largest error, as a comment.
(define (fit-comment what cs most)
  (printf ";; ~a:\n;; ~a coefficients, largest error 2^~a\n" what (length cs)
          (round (/ (log (inexact most)) (log 2.0)))))

(define (log2-of q)
  (if (= q 0) -999.0 (/ (round (* 10 (/ (log (inexact q)) (log 2.0)))) 10)))

(define (survey)
  (define (show name f ns)
    (for-each (lambda (n)
                (call-with-values (lambda () (f n))
                  (lambda (cs most)
                    (printf "~a ~a: 2^~a\n" name n (log2-of most)))))
              ns))
  (printf "log-most ~a (2^~a)\n" (inexact log-most) (log2-of log-most))
  (show "sin" sin-fit '(5 6 7))
  (show "cos" cos-fit '(5 6 7))
  (show "exp" exp-fit '(2 3 4))
  (show "atan" atan-fit '(5 6 7 8))
  (show "asin" asin-fit '(9 10 11 12 13))
  (show "log" log-fit '(4 5 6 7)))

;; The degrees the code takes, each the least below 2^-58 or so.
(define sin-terms 6)
(define cos-terms 6)
(define exp-terms 4)
(define atan-terms 6)
(define asin-terms 12)
(define log-terms 7)

(define (body)
  (let ([pi-half (exact-of half-pi)])
    (printf ";; pi/2 = P1 + P2 + P3: P1 of 33 bits, so that k P1 is exact of
;; any k of up to 20 bits\n")
    (let ([parts (split pi-half 33 3)])
      (const "half-pi-1" (car parts))
      (const "half-pi-2" (cadr parts))
      (const "half-pi-3" (caddr parts)))
    (printf ";; 2/pi; pi/2 and pi as two doubles each\n")
    (const "two-over-pi" (dbl (/ 1 pi-half)))
    (let ([parts (split pi-half 53 2)])
      (const "half-pi-hi" (car parts))
      (const "half-pi-lo" (cadr parts)))
    (let ([parts (split (* 2 pi-half) 53 2)])
      (const "pi-hi" (car parts))
      (const "pi-lo" (cadr parts))))
  (let ([ln2 (exact-of ln-2)])
    (printf ";; n/ln 2, n = 2^exp-bits; ln 2/n = L1 + L2, L1 of 36 bits, so
;; that k L1 is exact of any k of up to 17 bits\n")
    (const "exp-scale" (dbl (/ exp-count ln2)))
    (let ([parts (split (/ ln2 exp-count) 36 2)])
      (const "exp-step-1" (car parts))
      (const "exp-step-2" (cadr parts)))
    (printf ";; ln 2, and log10 2, each a first part of 42 bits, so that e
;; times it is exact of any e of up to 11 bits, and the rest; 1/ln 2 and
;; 1/ln 10 each a first part of 21 bits, whose product with a double cut
;; in two, 21 bits and 32, is two products that are exact, and the rest\n")
    (let ([parts (split ln2 42 2)])
      (const "ln-2-hi" (car parts))
      (const "ln-2-lo" (cadr parts)))
    (let* ([log10-2 (/ ln2 (exact-of ln-10))]
           [parts (split log10-2 42 2)])
      (const "log10-2-hi" (car parts))
      (const "log10-2-lo" (cadr parts)))
    (let ([parts (split (/ 1 ln2) 21 2)])
      (const "inv-ln-2-hi" (car parts))
      (const "inv-ln-2-lo" (cadr parts)))
    (let ([parts (split (/ 1 (exact-of ln-10)) 21 2)])
      (const "inv-ln-10-hi" (car parts))
      (const "inv-ln-10-lo" (cadr parts))))
  (printf "\n")
  (call-with-values (lambda () (sin-fit sin-terms))
    (lambda (cs most)
      (fit-comment "sin r = r + r^3 S(r^2), |r| <= pi/4" cs most)
      (coefficients "sin" cs)
      (printf ";; sin-0 as a first part of 21 bits, whose product with a \
double cut\n;; in two, 21 bits and 32, is two products that are exact, \
and the rest\n")
      (let ([parts (split (car cs) 21 2)])
        (const "sin-0-hi" (car parts))
        (const "sin-0-lo" (cadr parts)))))
  (call-with-values (lambda () (cos-fit cos-terms))
    (lambda (cs most)
      (fit-comment "cos r = 1 - r^2/2 + r^4 C(r^2), |r| <= pi/4" cs most)
      (coefficients "cos" cs)))
  (call-with-values (lambda () (atan-fit atan-terms))
    (lambda (cs most)
      (fit-comment "atan t = t + t^3 A(t^2), |t| <= 0.11" cs most)
      (coefficients "atan" cs)))
  (call-with-values (lambda () (asin-fit asin-terms))
    (lambda (cs most)
      (fit-comment "asin x = x + x^3 B(x^2), |x| <= 1/2" cs most)
      (coefficients "asin" cs)))
  (call-with-values (lambda () (exp-fit exp-terms))
    (lambda (cs most)
      (fit-comment (format "e^r = 1 + r + r^2/2 + r^3 E(r), |r| <= ln 2/~a"
                           (* 2 exp-count))
                   cs most)
      (coefficients "exp" cs)))
  (call-with-values (lambda () (log-fit log-terms))
    (lambda (cs most)
      (fit-comment (format "ln (1 + r) = r - r^2/2 + r^3 Q(r), |r| <= ~a"
                           (inexact log-most))
                   cs most)
      (coefficients "log" cs)))
  (named! "pairs")
  (printf "
;; (pairs x x2 c0 c1 ... cn), x2 = x^2, is (c0 + c1 x) + x2 ((c2 + c3 x)
;; + x2 (...)): the pairs side by side, and half as many steps one after
;; another as c0 + x (c1 + x (...)) has; x and x2 are named again at
;; each step, and so are variables.
(macro pairs
  [(pairs x x2 c) c]
  [(pairs x x2 c0 c1) (+ c0 (* x c1))]
  [(pairs x x2 c0 c1 c ...) (+ (+ c0 (* x c1)) (* x2 (pairs x x2 c ...)))])

;; Each fit's polynomial, of as many terms as were fitted: S(u), C(u)
;; and A(u) of u = x^2, E(r) and Q(r)
")
  (poly "sin-poly" "sin" sin-terms)
  (poly "cos-poly" "cos" cos-terms)
  (poly "atan-poly" "atan" atan-terms)
  (poly "exp-poly" "exp" exp-terms)
  (poly "log-poly" "log" log-terms)
  (printf "\n;; The bits of 0.70..., the least m of a logarithm's parts; a
;; logarithm's part is the bits of x less it shifted down log-shift,
;; and of log-mask; exp's j, of exp-mask, and its e at bit 52 if k is
;; shifted up exp-shift\n")
  (named! "log-offset")
  (printf "(const log-offset #x~x)\n" log-offset)
  (whole "log-shift" log-shift)
  (whole "log-mask" (- log-count 1))
  (whole "exp-shift" (- 52 exp-bits))
  (whole "exp-mask" (- exp-count 1))
  (printf "\n;; 2^(j/~a) as hi + lo, j from 0 to ~a\n" exp-count
          (- exp-count 1))
  (data "exp-hi" "f64" (map car exp-table))
  (data "exp-lo" "f64" (map cadr exp-table))
  (printf "\n;; atan (j/32) as hi + lo, j from 0 to 32\n")
  (data "atan-hi" "f64" (map car atan-table))
  (data "atan-lo" "f64" (map cadr atan-table))
  (printf "\n;; Of each of the ~a parts of logarithms: inv, 10 bits,
;; and -ln inv as hi + lo\n" log-count)
  (data "log-inv" "f64" (map car log-parts))
  (data "log-hi" "f64" (map cadr log-parts))
  (data "log-lo" "f64" (map caddr log-parts)))

(define (all)
  (let ([text (with-output-to-string body)])
    (printf ";;; ggg/math-fits.schwa — written by tools/math-fits.ss, \
which says how
;;; each number is worked out: don't change it by hand. The constants and
;;; tables of the functions of f64s of ggg/math.schwa: parts of pi/2, ln 2
;;; and log10 2 split so that a multiple of the first is exact, the
;;; coefficients of fitted polynomials and the macros that work them out,
;;; and tables of powers of 2, of logarithms and of arctangents.

(library (ggg math-fits)
  (layer 29)
  (export")
    (column-write (reverse names) 9 10)
    (printf "))\n\n")
    (display text)))

(let ([args (cdr (command-line))])
  (cond
    [(null? args) (all)]
    [(string=? (car args) "survey") (survey)]
    [else (void)]))
