;;; meta/reader.ss — the reader: schwa's text, read into forms as the
;;; compiler in schwa reads it (schwa/reader.schwa), and a mistake in it
;;; said in the same words, on the same line. Chez's own reader reads
;;; Scheme, which is more than schwa: there a dot makes a pair, #; and
;;; #| |# are comments, 1/2 is a number, and a list that never ends is
;;; said in Chez's words. Here a dot is a name, as it is in schwa.
;;;
;;;   (read-forms path)          the forms of the file at path
;;;   (read-source bytes path)   the forms of a text, given as its bytes
;;;                              of UTF-8; path names it, for a mistake,
;;;                              or is #f, and a mistake is said alone
;;;   (source-reader bytes path) a function of nothing that reads the next
;;;                              form of such a text, and returns #f after
;;;                              the last
;;;   (form-datum x)             a form that was read, as data
;;;   (form-line x)              the line a form begins on, or #f
;;;
;;; A form is read as a Chez annotation: the form, and where it is in
;;; the text. A mistake further in finds its line from that
;;; (note-sources! in library.ss).

(define (read-forms path)
  (let ([bytes (call-with-port (open-file-input-port path)
                 get-bytevector-all)])
    (read-source (if (eof-object? bytes) (bytevector) bytes) path)))

(define (form-datum x)
  (if (annotation? x) (annotation-stripped x) x))

(define (form-line x)
  (and (annotation? x)
       (call-with-values
           (lambda ()
             (locate-source-object-source (annotation-source x) #t #t))
         (case-lambda
           [() #f]
           [(path line char) line]))))

;; How deep forms may be in each other, as schwac has it, which goes into
;; a form by calling itself (schwa/reader.schwa).
(define deep-most 1000)

(define (read-source text path)
  (let ([next (source-reader text path)])
    (let loop ([forms '()])
      (let ([x (next)])
        (if x (loop (cons x forms)) (reverse forms))))))

;; What is said of a form that is no definition and is indented as a part
;; of the one before it, by where it is, "path:line".
(define *outside* (make-hashtable string-hash string=?))

(define (source-reader text path)
  (let ([end (bytevector-length text)]
        [file (make-source-file-descriptor
               (or path "") (open-bytevector-input-port text))]
        [at 0]                          ; the next byte
        [line 1]                        ; the line `at` is on
        ;; the first line of the form being read that begins at or left
        ;; of a list still open there, or 0; and that list's bracket, and
        ;; its line
        [astray 0]
        [astray-bracket #f]
        [astray-line 0]
        ;; the form last read, the column and the line where it begins,
        ;; and its last byte and the line of that
        [form #f]
        [column 0]
        [begins 0]
        [last 0]
        [ends 0]
        ;; what is said of the first form that begins right of the one
        ;; before it, as a part of it would, or #f; and where that one
        ;; ended
        [outside #f]
        [outside-end 0]
        [deep 0])                       ; how many forms are being read,
                                        ; each in the one before

    (define (fail-at line message)
      (if path
          (errorf 'schwa "~a:~a: ~a" path line message)
          (errorf 'schwa "~a" message)))

    (define (fail message)
      (fail-at line message))

    ;; The byte at p, as the character of its number: what is compared
    ;; with it is ASCII.
    (define (byte-char p)
      (integer->char (bytevector-u8-ref text p)))

    ;; Returns the next byte, as byte-char does, or #f at the text's end.
    (define (peek)
      (and (< at end) (byte-char at)))

    (define (step!)
      (set! at (+ at 1)))

    ;; The column of the byte at p, from 1, in characters: a byte that
    ;; goes on a character of UTF-8 counts for none.
    (define (column-of p)
      (let loop ([p p] [n 1])
        (if (and (> p 0) (not (char=? (byte-char (- p 1)) #\newline)))
            (loop (- p 1)
                  (if (= (fxlogand (bytevector-u8-ref text (- p 1)) #xc0)
                         #x80)
                      n
                      (+ n 1)))
            n)))

    ;; Whether only spaces are before p on its line.
    (define (first-on-line? p)
      (if (and (> p 0) (memv (byte-char (- p 1)) '(#\space #\tab #\return)))
          (first-on-line? (- p 1))
          (or (= p 0) (char=? (byte-char (- p 1)) #\newline))))

    ;; A bracket and where it is: `the ( at column 14`, or `the ( of line
    ;; 2, column 14` where its line, its-line, is other than `here`.
    (define (bracket-text p its-line here)
      (if (= its-line here)
          (format "the ~a at column ~a" (byte-char p) (column-of p))
          (format "the ~a of line ~a, column ~a" (byte-char p) its-line
                  (column-of p))))

    ;; What is said after a mistake in a list: the first line of the form
    ;; that begins at or left of a list still open there, if there is one.
    (define (astray-text)
      (if astray-bracket
          (format "; line ~a begins at or left of ~a, as if that list had \
                   ended before it"
                  astray (bracket-text astray-bracket astray-line 0))
          ""))

    ;; What a form is called: the name that it defines, or its line.
    (define (called x line)
      (let* ([name (and (pair? x) (pair? (cdr x)) (cadr x))]
             [name (if (and (eq? name 'inline) (pair? (cddr x)))
                       (caddr x)
                       name)]
             [name (if (pair? name) (car name) name)])
        (cond
          [(and name (memq (car x) '(module library))) "the header"]
          [(and name (symbol? name))
           (format "~s, which begins on line ~a," name line)]
          [else (format "the form that begins on line ~a" line)])))

    ;; Notes that a form begins at the next byte: if that is right of
    ;; where the one before it does, it is written as a part of that one.
    (define (form-begins!)
      (let ([here (column-of at)])
        (when (and form (not outside) (> here column))
          (set! outside
            (format "~a ends at column ~a of line ~a, and ~a"
                    (called (car form) begins) (column-of last) ends
                    (if (= line ends)
                        "more of it follows"
                        (format "line ~a is indented as a part of it"
                                line))))
          (set! outside-end ends)
          (when path
            (hashtable-set! *outside* (format "~a:~a" path line) outside)))
        (set! column here)
        (set! begins line)))

    ;; Where the form that begins at `start`, on line `first`, is: up to
    ;; the next byte.
    (define (source start first)
      (make-source-object file start at first (column-of start)))

    (define (annotate x start first)
      (make-annotation x (source start first) x))

    ;; Whether c ends a name or a number: space, a bracket, a quote, a
    ;; comment's start, or the text's end.
    (define (delimiter? c)
      (or (not c)
          (char<=? c #\space)
          (memv c '(#\( #\) #\[ #\] #\" #\; #\'))))

    (define (digit? c)
      (and c (char<=? #\0 c #\9)))

    ;; Goes past spaces, line ends and comments.
    (define (skip!)
      (case (peek)
        [(#\newline)
         (set! line (+ line 1))
         (step!)
         (skip!)]
        [(#\space #\tab #\return #\page)
         (step!)
         (skip!)]
        [(#\;)
         (let loop ()
           (unless (memv (peek) '(#\newline #f))
             (step!)
             (loop)))
         (skip!)]))

    ;; Whether the n bytes at `start` are the ASCII of s.
    (define (is? s start n)
      (and (= n (string-length s))
           (let loop ([i 0])
             (or (= i n)
                 (and (char=? (byte-char (+ start i)) (string-ref s i))
                      (loop (+ i 1)))))))

    (define (bytes-of start n)
      (let ([b (make-bytevector n)])
        (bytevector-copy! text start b 0 n)
        b))

    ;; Returns the number that the n bytes at `start` are, or #f if they
    ;; are not a number: a sign, digits with a point among them, and an
    ;; exponent.
    (define (number-form start n)
      (let* ([end (+ start n)]
             [negative (char=? (byte-char start) #\-)]
             [digits (if (memv (byte-char start) '(#\+ #\-))
                         (+ start 1)
                         start)])
        ;; the digits, and what they are times 10 to
        (let loop ([p digits] [count 0] [point #f] [power 0])
          (let ([c (and (< p end) (byte-char p))])
            (cond
              [(digit? c)
               (loop (+ p 1) (+ count 1) point (if point (- power 1) power))]
              [(and (eqv? c #\.) (not point))
               (loop (+ p 1) count #t power)]
              [(= count 0) #f]
              [(memv c '(#\e #\E))
               (let* ([sign (and (< (+ p 1) end) (byte-char (+ p 1)))]
                      [down (eqv? sign #\-)]
                      [from (if (memv sign '(#\+ #\-)) (+ p 2) (+ p 1))])
                 (let exponent ([q from] [e 0])
                   (cond
                     [(and (< q end) (digit? (byte-char q)))
                      (exponent (+ q 1)
                                (min 100000
                                     (+ (* e 10)
                                        (- (char->integer (byte-char q))
                                           48))))]
                     [(or (= q from) (< q end)) #f]
                     [else
                      (float-form digits p count
                                  (+ power (if down (- e) e)) negative)])))]
              [(< p end) #f]
              [point (float-form digits p count power negative)]
              [else (whole-form digits p negative)])))))

    ;; The float that the count digits from `digits` to `past` are, a
    ;; point among them, times 10 to `power`: the one nearest.
    (define (float-form digits past count power negative)
      (when (> count 1100)              ; float-digits-most of float.schwa
        (fail "a float has too many digits"))
      (let ([x (string->number
                (string-append
                 (list->string
                  (let loop ([p digits])
                    (cond [(= p past) '()]
                          [(char=? (byte-char p) #\.) (loop (+ p 1))]
                          [else (cons (byte-char p) (loop (+ p 1)))])))
                 "e" (number->string power)))])
        (if negative (- x) x)))

    ;; The whole number that the digits from `digits` to `past` are,
    ;; which an i64 holds, or a u64 if it is not negative.
    (define (whole-form digits past negative)
      (let loop ([p digits] [value 0])
        (if (< p past)
            (let ([value (+ (* value 10)
                            (- (char->integer (byte-char p)) 48))])
              (when (> value #xffffffffffffffff)
                (fail "a number has too many digits"))
              (loop (+ p 1) value))
            (cond
              [(not negative) value]
              [(> value #x8000000000000000)
               (fail "a number is below the least there is")]
              [else (- value)]))))

    ;; Returns the number written in hex in the n bytes at `start`.
    (define (hex-form start n)
      (when (or (= n 0) (> n 16))
        (fail "#x takes one to sixteen hex digits"))
      (let loop ([i 0] [value 0])
        (if (= i n)
            value
            (let* ([c (byte-char (+ start i))]
                   [d (cond
                        [(char<=? #\0 c #\9) (- (char->integer c) 48)]
                        [(char<=? #\a c #\f) (- (char->integer c) 87)]
                        [(char<=? #\A c #\F) (- (char->integer c) 55)]
                        [else (fail "#x takes hex digits")])])
              (loop (+ i 1) (+ (* value 16) d))))))

    ;; Returns the number written in binary in the n bytes at `start`.
    (define (binary-form start n)
      (when (or (= n 0) (> n 64))
        (fail "#b takes one to sixty-four binary digits"))
      (let loop ([i 0] [value 0])
        (if (= i n)
            value
            (let ([c (byte-char (+ start i))])
              (unless (memv c '(#\0 #\1))
                (fail "#b takes the digits 0 and 1"))
              (loop (+ i 1) (+ (* value 2) (if (char=? c #\1) 1 0)))))))

    ;; Returns the character named in the n bytes at `start`: one that
    ;; is written as itself, or one of a few with names.
    (define (char-form start n)
      (integer->char
       (cond
         [(and (= n 1) (< (bytevector-u8-ref text start) 128))
          (bytevector-u8-ref text start)]
         [(is? "space" start n) 32]
         [(is? "newline" start n) 10]
         [(is? "tab" start n) 9]
         [(is? "nul" start n) 0]
         [else (fail "#\\ is followed by no character it knows")])))

    ;; Returns the form that the n bytes at `start` are, which have no
    ;; bracket, quote or space in them.
    (define (token-form start n)
      (let ([c (byte-char start)]
            [c1 (if (> n 1) (byte-char (+ start 1)) #\nul)])
        (cond
          [(char=? c #\#)
           (cond
             [(and (= n 2) (char=? c1 #\t)) #t]
             [(and (= n 2) (char=? c1 #\f)) #f]
             [(char=? c1 #\x) (hex-form (+ start 2) (- n 2))]
             [(char=? c1 #\b) (binary-form (+ start 2) (- n 2))]
             [(char=? c1 #\\) (char-form (+ start 2) (- n 2))]
             [else (fail "a # begins nothing that is read")])]
          [(is? "+inf.0" start n) +inf.0]
          [(is? "-inf.0" start n) -inf.0]
          [(number-form start n)]
          [else (string->symbol (utf8->string (bytes-of start n)))])))

    ;; Reads a name, a number or whatever else has no brackets.
    (define (read-token)
      (let ([start at])
        ;; a character is written after #\, whatever it is, a bracket too
        (when (and (eqv? (peek) #\#)
                   (< (+ start 2) end)
                   (char=? (byte-char (+ start 1)) #\\))
          (set! at (+ at 3)))
        (let loop ()
          (unless (delimiter? (peek))
            (step!)
            (loop)))
        (annotate (token-form start (- at start)) start line)))

    ;; Returns the byte that \ and the letter e stand for in a string.
    (define (escaped-byte e)
      (case e
        [(#\n) 10]
        [(#\t) 9]
        [(#\r) 13]
        [(#\0) 0]
        [(#\\ #\") (char->integer e)]
        [else (fail "a \\ in a string escapes nothing it knows")]))

    ;; Goes past the end of a line that a \ ends inside a string, and the
    ;; next line's indent: the string carries on from there.
    (define (string-carries-on!)
      (let loop ()
        (when (memv (peek) '(#\space #\tab #\return))
          (step!)
          (loop)))
      (unless (eqv? (peek) #\newline)
        (fail "a \\ in a string is followed by a space"))
      (set! line (+ line 1))
      (step!)
      (let loop ()
        (when (memv (peek) '(#\space #\tab))
          (step!)
          (loop))))

    ;; Reads a string, past its opening quote, which is at `start`.
    (define (read-string start)
      (let ([first line])
        (let-values ([(out bytes) (open-bytevector-output-port)])
          (let loop ()
            (let ([c (peek)])
              (unless c
                (fail-at first "a string that begins here never ends"))
              (step!)
              (case c
                [(#\") (void)]
                [(#\\)
                 (let ([e (peek)])
                   (if (memv e '(#\newline #\return #\space #\tab))
                       (string-carries-on!)
                       (begin
                         (step!)
                         (put-u8 out (escaped-byte e)))))
                 (loop)]
                [else
                 (when (char=? c #\newline)
                   (set! line (+ line 1)))
                 (put-u8 out (char->integer c))
                 (loop)])))
          (annotate (utf8->string (bytes)) start first))))

    ;; Reads a list's forms, past its opening bracket, up to `close`.
    (define (read-list close)
      (let ([first line]
            [open (- at 1)])
        (let loop ([seen first]         ; the line of the last form read
                   [forms '()])
          (skip!)
          (let ([c (peek)])
            (cond
              [(not c)
               (fail-at first
                        (format "a list that begins here, at column ~a, \
                                 never ends~a"
                                (column-of open) (astray-text)))]
              [(char=? c close)
               (step!)
               (let ([forms (reverse forms)])
                 (make-annotation forms (source open first)
                                  (map annotation-stripped forms)))]
              [(memv c '(#\) #\]))
               (fail (format "a ~a at column ~a closes ~a~a"
                             c (column-of at) (bracket-text open first line)
                             (astray-text)))]
              [else
               ;; a form that begins its line at or left of this list's
               ;; bracket is where the list may have been meant to end:
               ;; the first of the form being read is kept, for a mistake
               (when (and (not (= line seen))
                          (= astray 0)
                          (first-on-line? at)
                          (<= (column-of at) (column-of open)))
                 (set! astray line)
                 (set! astray-bracket open)
                 (set! astray-line first))
               (let* ([seen line]
                      [x (read-any)])
                 (loop seen (cons x forms)))])))))

    ;; Reads a form, which there must be.
    (define (read-any)
      (set! deep (+ deep 1))
      (when (> deep deep-most)
        (fail (format "forms are more than ~a deep in each other" deep-most)))
      (let ([x (read-here)])
        (set! deep (- deep 1))
        x))

    ;; Reads a form of any kind, for read-any.
    (define (read-here)
      (skip!)
      (let ([start at]
            [c (peek)])
        (case c
          [(#f) (fail "the text ends where a form should be")]
          [(#\()
           (step!)
           (read-list #\))]
          [(#\[)
           (step!)
           (read-list #\])]
          [(#\) #\])
           (when (and (= deep 1) outside)
             (fail-at outside-end
                      (string-append "a ) too many, here or before: "
                                     outside)))
           (fail (format "a ~a at column ~a closes what was never opened"
                         c (column-of at)))]
          [(#\")
           (step!)
           (read-string start)]
          [(#\')
           (step!)
           (let* ([first line]
                  [q (annotate 'quote start first)]
                  [x (read-any)])
             (make-annotation (list q x) (source start first)
                              (list 'quote (annotation-stripped x))))]
          [else (read-token)])))

    ;; the next form, with astray begun again
    (lambda ()
      (skip!)
      (set! astray 0)
      (set! astray-bracket #f)
      (and (peek)
           (begin
             (unless (memv (peek) '(#\) #\])) (form-begins!))
             (let ([x (read-any)])
               (set! form (list (form-datum x)))
               (set! last (- at 1))
               (set! ends line)
               x))))))
