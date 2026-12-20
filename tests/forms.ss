;;; tests/forms.ss — writes what Chez's reader makes of a file of schwa,
;;; as tests/read-forms.schwa writes what schwa's own reader makes of it:
;;; one form to a line, after the line it began on. A float is written
;;; as #f and its bits in hex, and then = and the float as Scheme writes
;;; it, which schwa's own writer of floats must write the same; a
;;; character and a truth as the numbers they are, and a whole number as
;;; the i64 it is. A mistake in what is read is said as the compiler in
;;; schwa says it, and the status is 1, as tests/read-forms.schwa's.
;;;
;;;   scheme --script tests/forms.ss file.schwa out/file.forms

(load "meta/reader.ss")

(define (dump-string s out)
  (write-char #\" out)
  (string-for-each
   (lambda (c)
     (cond [(memv c '(#\" #\\)) (write-char #\\ out) (write-char c out)]
           [(char=? c #\newline) (display "\\n" out)]
           [else (write-char c out)]))
   s)
  (write-char #\" out))

(define (hex16 n)
  (let ([s (string-downcase (number->string n 16))])
    (string-append (make-string (- 16 (string-length s)) #\0) s)))

(define (dump x out)
  (cond
    [(null? x) (display "()" out)]
    [(symbol? x) (display (symbol->string x) out)]
    [(boolean? x) (display (if x 1 0) out)]
    [(char? x) (display (char->integer x) out)]
    [(string? x) (dump-string x out)]
    [(and (number? x) (exact? x) (integer? x))
     (display (if (>= x (expt 2 63)) (- x (expt 2 64)) x) out)]
    [(flonum? x)
     (let ([bv (make-bytevector 8)])
       (bytevector-ieee-double-set! bv 0 x 'big)
       (display "#f" out)
       (display (hex16 (bytevector-u64-ref bv 0 'big)) out)
       (display "=" out)
       (write x out))]
    [(pair? x)
     (write-char #\( out)
     (dump (car x) out)
     (let loop ([rest (cdr x)])
       (cond [(pair? rest)
              (write-char #\space out)
              (dump (car rest) out)
              (loop (cdr rest))]
             [(not (null? rest))
              (display " . " out)
              (dump rest out)]))
     (write-char #\) out)]
    [else (errorf 'forms "~s is not a form schwa has" x)]))

(let ([args (command-line-arguments)])
  (when (file-exists? (cadr args)) (delete-file (cadr args)))
  (let ([forms (guard (c [(and (who-condition? c)
                               (eq? (condition-who c) 'schwa))
                          (display (apply format (condition-message c)
                                          (condition-irritants c)))
                          (newline)
                          (exit 1)])
                 (read-forms (car args)))])
    (call-with-port
        (open-file-output-port (cadr args) (file-options)
                               (buffer-mode block)
                               (make-transcoder (utf-8-codec)))
      (lambda (out)
        (for-each
         (lambda (x)
           (display (form-line x) out)
           (display ": " out)
           (dump (form-datum x) out)
           (newline out))
         forms)))))
