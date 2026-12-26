;;; meta/suggest.ss — what is said after a name that is not defined:
;;; where it is, or the name that was meant. schwac says the same in the
;;; same words: schwa/suggest.schwa says what it looks for, and in what
;;; order.
;;;
;;;   (meant id wanted vars)   what to say after the name `id`, where one
;;;                            of the kinds `wanted` can stand, with
;;;                            `vars` in scope: ": (ggg math) exports
;;;                            it", ": the nearest name is thing-count",
;;;                            or ""
;;;   (files-forget!)          the files beside the loaded ones are read
;;;                            again when they are next asked for

;; Whether a definition is a field of a layout or of a struct.
(define (field-op? d)
  (and (op? d) (or (hashtable-ref *field-offsets* d #f)
                   (hashtable-ref *struct-fields* d #f))
       #t))

;; Whether it is one of schwa's operators, as + is: it is one of schwa's
;; own words.
(define (operator? d)
  (and (op? d) (not (field-op? d))))

;; The kinds of definition, each a predicate and the words that begin one
;; in a file. A variable is one that this code may set, and a hook is a
;; function too.
(define kinds
  `((function ,fn? func host-func shader-func hook)
    (hook ,(lambda (d) (hook-declared? d)) hook)
    (macro ,macro? macro)
    (constant ,konst? const consts data buffer)
    (data ,(lambda (d) (hashtable-ref *data-sizes* d #f)) data buffer)
    (aside ,aside? data-aside)
    (global ,gvar? var host-var)
    (variable ,(lambda (d)
                 (and (gvar? d) (gvar-mutable? d)
                      (may-set? d *asking-lib*))))
    (field ,field-op?)
    (layout ,layout-def? layout)
    (alias ,talias? alias)
    (handle ,handledef? handle)
    (signature ,sigdef? signature)
    (reference ,gc-type?)
    (memory ,memdef?)
    (table ,tabledef?)
    (tag ,tagdef? tag host-tag)))

;; The library whose code has the name.
(define *asking-lib* #f)

;; The kinds that can stand at a place in the code. Two more are schwa's
;; own words: `word` for those that begin a form in code, `definer` for
;; those that begin a definition.
(define wants-call '(word function macro field signature))
(define wants-value '(constant global memory))
;; asked with, of a name that is a variable: only one the same but for
;; its marks is then said
(define wants-same (cons 'same wants-call))
(define wants-variable '(variable))
(define wants-hook '(hook))
(define wants-place '(field macro))
(define wants-type '(alias handle signature reference))
(define wants-thing '(layout alias))
(define wants-sized '(layout alias data aside))
(define wants-definition '(definer macro))
(define wants-given '(function global tag table memory))
(define wants-any (map car kinds))

(define (kind-wanted? d wanted)
  (exists (lambda (k) (and (memq (car k) wanted) ((cadr k) d))) kinds))

(define (word-wanted? word wanted)
  (exists (lambda (k) (and (memq (car k) wanted) (memq word (cddr k)) #t))
          kinds))

;; Refuses a name, or what is in the place of one: what is before it in
;; the message, and what it is not, as " is not defined"; and says what
;; was meant.
(define (not-a who name said wanted vars)
  (schwa-error "~a~a~a~a" who (short-form name) said
               (meant name wanted vars)))

;; Whether a form is a name that is not defined.
(define (unknown? name)
  (and (id? name) (not (lookup name)) (not (schwas-own? (id-name name)))))

;; Refuses a form that is no type. Of (vec shot) where vec isn't defined
;; it says where vec is, or what was meant, and else `said`.
(define (no-type what said)
  (let ([head (and (pair? what) (car what))])
    (when (and (unknown? head)
               (not (string=? (meant head wants-thing '()) "")))
      (not-a "" head " is not defined" wants-thing '()))
    (schwa-error "~a" said)))

;;; ---------------------------------------------------------------- files

;; Whether a text ends with another, and is more than it; and the folder
;; of a path, with its slash.
(define (ends-with? s end)
  (let ([n (string-length s)] [m (string-length end)])
    (and (> n m) (string=? (substring s (- n m) n) end))))

(define (path-folder path)
  (let loop ([n (string-length path)])
    (if (or (= n 0) (char=? (string-ref path (- n 1)) #\/))
        (substring path 0 n)
        (loop (- n 1)))))

;; The files that are not loaded, in the folders of those that are:
;; (path . bytes) of each, or #f before they are read.
(define *near-files* #f)

(define (files-forget!)
  (set! *near-files* #f))

(define (file-bytes path)
  (guard (c [#t #f])
    (let ([bytes (call-with-port (open-file-input-port path)
                   get-bytevector-all)])
      (if (eof-object? bytes) (bytevector) bytes))))

(define (near-files)
  (unless *near-files*
    (let ([paths (map lib-path (vector->list (hashtable-values *libs*)))])
      (define (folder-files folder)
        (let ([files
               (map (lambda (name) (string-append folder name))
                    (filter (lambda (name)
                              (and (ends-with? name ".schwa")
                                   ;; and no pipe, which may never end
                                   (file-regular?
                                    (string-append folder name))))
                            (guard (c [#t '()])
                              (directory-list
                               (if (string=? folder "") "." folder)))))])
          (filter cdr
                  (map (lambda (path) (cons path (file-bytes path)))
                       (filter (lambda (path) (not (member path paths)))
                               files)))))
      (set! *near-files*
        (let loop ([folders (map path-folder paths)] [seen '()] [found '()])
          (cond
            [(null? folders) found]
            [(member (car folders) seen) (loop (cdr folders) seen found)]
            [else (loop (cdr folders) (cons (car folders) seen)
                        (append (folder-files (car folders)) found))])))))
  *near-files*)

;; Reads on to the form that defines a name as a kind that is wanted, and
;; returns its line. If there is none it returns -1 where the name is
;; defined as another kind, and 0 where no form defines it: the library
;; has it from one that it imports, or from a macro's use.
(define (definition-in next name wanted)
  (let loop ([other 0])
    (let* ([x (next)]
           [form (and x (form-datum x))])
      (cond
        [(not x) other]
        [(not (defines-name? form name)) (loop other)]
        [(word-wanted? (car form) wanted) (form-line x)]
        [else (loop -1)]))))

;; Whether a form of a file defines a name: the one after its head, or
;; the first of the list there, as (func (name ...) ...) has it. consts
;; defines several, after what it counts from.
(define (defines-name? form name)
  (and (pair? form) (pair? (cdr form))
       (if (eq? (car form) 'consts)
           (memq name (cddr form))
           (let ([x (if (and (eq? (cadr form) 'inline) (pair? (cddr form)))
                        (caddr form)
                        (cadr form))])
             (eq? name (if (pair? x) (car x) x))))
       #t))

;; Whether a form is in another one, or is that one.
(define (within? what form)
  (or (equal? what form)
      (and (pair? form)
           (or (within? what (car form)) (within? what (cdr form))))))

;; Returns the library that a file is, if it exports a name, and defines
;; it as a kind that is wanted, or, with `own` 0, doesn't define it; and
;; `lib` may import it, which it may not if the file's header names
;; `lib`; or #f. What the libraries that it imports import isn't looked
;; at, nor whether there are such files. A mistake in the header is said,
;; and so is none; and one in the file isn't: it is no part of this
;; build.
(define (file-exporter path bytes name wanted lib own)
  (guard (c [#t #f])
    (let* ([next (source-reader bytes path)]
           [header (form-datum (next))]
           [clauses (cddr header)])
      (and (eq? (car header) 'library)
           (exists (lambda (c) (and (clause? c 'export) (memq name c)))
                   clauses)
           (layer-may-import? (lib-layer lib)
                              (header-layer (cadr header) #f clauses))
           (string=? (library-path (cadr header)) path)
           (not (within? (lib-name lib) header))
           (>= (definition-in next name wanted) own)
           (format "~s" (as-read (cadr header)))))))

;; Returns the line that defines a name, as a kind that is wanted, in the
;; file of a library that is still loading, or #f. The forms before this
;; one define no such name, so it is further down, or is this one, which
;; says nothing.
(define (line-below lib name wanted)
  (and (not (lib-ready? lib))
       (guard (c [#t #f])
         (let ([line (definition-in (source-reader (file-bytes (lib-path lib))
                                                   (lib-path lib))
                                    name wanted)])
           (and (> line 0)
                (not (equal? *cur-where*
                             (format "~a:~a" (lib-path lib) line)))
                line)))))

;; Whether a library imports another one of its layer, or one of those
;; that it imports does. None of another layer can be in a circle with
;; it. One that many import is looked through once.
(define (imports? a b)
  (let ([seen (make-eq-hashtable)])
    (let from ([a a])
      (and (eqv? (lib-layer a) (lib-layer b))
           (not (hashtable-ref seen a #f))
           (begin
             (hashtable-set! seen a #t)
             (exists (lambda (i) (or (eq? (cdr i) b) (from (cdr i))))
                     (hashtable-ref *imports* a '())))))))

;; Returns the library that `lib` imports, and that has a name as a kind
;; that is wanted; or #f. It is asked of a name that none exports.
(define (keeper name wanted lib)
  (find (lambda (l)
          (let ([d (hashtable-ref (lib-defs l) name #f)])
            (and d (kind-wanted? d wanted))))
        (map cdr (hashtable-ref *imports* lib '()))))

;; The libraries that export a name as a kind that is wanted, and that
;; `lib` may import, as messages say them, in order: loaded ones; or, if
;; there are none, those beside them. A file that has the name from
;; another one doesn't say what kind it is: it is one of them where the
;; name is called, as most are, or where one that defines it is.
(define (exporters name wanted lib)
  (define (in-files own)
    (filter values
            (map (lambda (f)
                   (file-exporter (car f) (cdr f) name wanted lib own))
                 (near-files))))
  (let ([loaded
         (filter (lambda (l)
                   (let ([d (hashtable-ref (lib-exports l) name #f)])
                     (and d (kind-wanted? d wanted)
                          (layer-may-import? (lib-layer lib) (lib-layer l))
                          (not (imports? l lib)))))
                 (vector->list (hashtable-values *libs*)))])
    (list-sort string<?
               (cond
                 [(pair? loaded) (map lib-label loaded)]
                 [(and (not (memq 'word wanted)) (null? (in-files 1))) '()]
                 [else (in-files 0)]))))

;;; ---------------------------------------------------------------- names

(define (byte-letter? b)
  (<= 97 (bitwise-ior b 32) 122))

;; Whether a name may be written with or without a character.
(define (byte-mark? b)
  (memv (integer->char b) '(#\- #\_ #\! #\? #\*)))

;; How near a name that is written is to another one, both as their
;; bytes. `word?` is whether the other is one of schwa's own.
;;
;;   3  they are the same but for capitals and the marks - _ ! ? *. But a
;;      ? that is written was meant, and the other must have it too. Too
;;      many names of two letters are the same so;
;;   2  the other is an instruction that goes on with _ where this one
;;      ends, as i32.shr_u does after i32.shr;
;;   1  they are one slip apart (slip?);
;;   0  they aren't near.
(define (nearness a b word?)
  (define (at v i) (if (< i (bytevector-length v)) (bytevector-u8-ref v i) 0))
  (let loop ([i 0] [j 0] [n 0])
    (let ([c (at a i)] [d (at b j)])
      (cond
        [(= (bitwise-ior c 32) (bitwise-ior d 32))
         (cond
           [(> c 0) (loop (+ i 1) (+ j 1) (+ n 1))]
           [(> n 2) 3]
           [else 0])]
        [(and (= c 0) (= d (char->integer #\_)) (> n 2) word?) 2]
        [(byte-mark? d) (loop i (+ j 1) n)]
        [(and (byte-mark? c) (not (= c (char->integer #\?))))
         (loop (+ i 1) j n)]
        [(slip? a b) 1]
        [else 0]))))

;; Whether two different names, as their bytes, are one slip apart: a
;; letter more, a letter less, another letter, or two neighbours swapped.
;; The slip is in a word, which is letters in a row: thing-cuont has it
;; in cuont. How long the shorter name must be is by how likely it is
;; that the slip makes another word of it:
;;
;;   3  for a letter that is doubled, as foor is for;
;;   4  for one that should be, for two that are swapped, for one that is
;;      missing inside the word, and for an s at its end, which is too
;;      many or missing: shots, where there is a shot;
;;   5  for one that is too many inside the word;
;;   6  for one that is missing at its end;
;;   8  for one that is too many there, and for another letter, as in
;;      shaded and shader.
;;
;; At its end, and for another letter, the word has at least 3 letters
;; besides. The slip isn't in the word's first letter, unless two are
;; swapped.
(define (slip? a b)
  (define (byte v i) (bytevector-u8-ref v i))
  ;; how many letters are in a row from i on, by `step`
  (define (letters v i step)
    (if (and (< -1 i (bytevector-length v)) (byte-letter? (byte v i)))
        (+ 1 (letters v (+ i step) step))
        0))
  (let from ([i 0])
    (if (and (< i (bytevector-length a)) (< i (bytevector-length b))
             (= (byte a i) (byte b i)))
        (from (+ i 1))
        ;; and without what both end with too
        (let to ([m (bytevector-length a)] [n (bytevector-length b)])
          (if (and (< i m) (< i n) (= (byte a (- m 1)) (byte b (- n 1))))
              (to (- m 1) (- n 1))
              (let ([before (letters a (- i 1) -1)]
                    [after (letters a m 1)]
                    [m (- m i)]
                    [n (- n i)])
                ;; the letter that is too many, or missing
                (define odd (if (= m n) #f (byte (if (> m n) a b) i)))
                (define (at-end)
                  (and (> before 0) (> (+ before after) 2)
                       (cond [(eqv? odd (char->integer #\s)) 4]
                             [(= m 0) 6]
                             [else 8])))
                (let ([least
                       (cond
                         [(and (= m n 2) (= (byte a i) (byte b (+ i 1)))
                               (= (byte a (+ i 1)) (byte b i)))
                          4]
                         [(= m n 1) (at-end)]
                         [(not (memv (- m n) '(1 -1))) #f]
                         [(> (max m n) 1) #f]
                         [(= before 0) #f]
                         [(= odd (byte a (- i 1))) (- 4 m)]
                         [(> after 0) (+ 4 m)]
                         [else (at-end)])])
                  (and least
                       (>= (letters a i 1) m) (>= (letters b i 1) n)
                       (>= (min (bytevector-length a) (bytevector-length b))
                           least)))))))))

;; Words of schwa's own that aren't in this compiler's tables: forms that
;; it finds by name, and vectors of two and three lanes; and instructions
;; that schwac knows by name alone, and refuses.
(define words-besides
  `(^ sure if-some is? sure-is if-is case-is ,@short-lanes))
(define words-refused
  '(local.get local.set global.get global.set select.typed
    i32.const i64.const f32.const f64.const
    struct.get struct.get_s struct.get_u struct.set
    array.get_s array.get_u ref.cast.null ref.test.null))

(define (schwas-own? name)
  (or (own-word? name)
      (and (or (memq name words-besides) (memq name words-refused)) #t)))

;; Whether the code can see a name, and it is of a kind that is wanted: a
;; variable that was made by whoever wrote `id`, the file or the same use
;; of a macro; a definition; or one of schwa's own words. A function
;; named def:kind, which tells the kinds of a family, is the compiler's
;; and isn't suggested, nor is an instruction that is refused.
(define (seen? name wanted lib id vars)
  (or (exists (lambda (v)
                (if (symbol? id)
                    (eq? (car v) name)
                    (and (ident? (car v)) (eq? (ident-name (car v)) name)
                         (eq? (ident-expn (car v)) (ident-expn id)))))
              vars)
      (let ([d (lib-ref lib name)])
        (if (and d (not (operator? d)))
            (and (kind-wanted? d wanted)
                 (not (ends-with? (symbol->string name) ":kind")))
            (or (and (memq 'word wanted) (or d (schwas-own? name))
                     (not (memq name words-refused)))
                (and (memq 'definer wanted)
                     (hashtable-ref *definers* name #f)
                     #t))))))

;; Words that people bring from other languages, each with what schwa has
;; for it.
(define foreign-words
  '(("%" . "rem, for whole numbers") ("mod" . "rem, for whole numbers")
    ("xor" . "bit-xor")
    ("bit-not" . "(bit-xor x -1)") ("u8" . "(bit-and x 255)")
    ("&" . "bit-and") ("|" . "bit-or") ("~" . "(bit-xor x -1)")
    ("!" . "(not a)") ("&&" . "(and a b)") ("||" . "(or a b)")
    ("==" . "(= a b)")
    ("<<" . "shl") (">>" . "shr, and shr-u for a number with no sign")
    ("let*" . "let, each of whose variables sees those before it")))

;; And words for what is a value there.
(define foreign-values
  '(("true" . "1") ("false" . "0") ("null" . "none, of a (@? x)")
    ("nil" . "none, of a (@? x)") ("nullptr" . "none, of a (@? x)")
    ("frame" . "(frame-new type count) for what lasts a frame")
    ("nan" . "(/ 0.0 0.0)") ("inf" . "(/ 1.0 0.0)")))

;; Where a name's first point is, or #f.
(define (point-in name)
  (let loop ([i 0])
    (cond [(= i (string-length name)) #f]
          [(char=? (string-ref name i) #\.) i]
          [else (loop (+ i 1))])))

;; The fields of a layout, as a message says them: the fields a, b and c.
(define (fields-text of)
  (let* ([names (map (lambda (n)
                       (let ([s (symbol->string n)])
                         (substring s (+ (point-in s) 1) (string-length s))))
                     (layout-def-names of))]
         [count (length names)]
         [most (if (> count 12) 10 count)])
    (let loop ([i 0] [names names]
               [said (if (= count 1) "the field " "the fields ")])
      (cond
        [(< i most)
         (loop (+ i 1) (cdr names)
               (string-append said
                              (cond [(= i 0) ""]
                                    [(= i (- count 1)) " and "]
                                    [else ", "])
                              (car names)))]
        [(< most count) (format "~a and ~a more" said (- count most))]
        [else said]))))

;; Of a name such as r.count, where r is a layout, or a variable that is
;; a place of one: how the field is read, or what fields there are.
(define (field-text name lib id vars)
  (let ([dot (point-in name)])
    (if (or (not dot) (= dot 0) (= dot (- (string-length name) 1)))
        ""
        (let* ([of (substring name 0 dot)]
               [head (string->symbol of)]
               [d (lib-ref lib head)]
               [b (find (lambda (v)
                          (and (eq? (ident? (car v)) (ident? id))
                               (eq? (id-name (car v)) head)))
                        vars)]
               [type (and b (cddr b))]
               [layout (and type (place? type)
                            (thing-layout (place-of type)))])
          (cond
            [b
             (if (or (not layout) (null? (layout-def-names layout)))
                 ""
                 (let ([field (format "~a~a" (layout-def-name layout)
                                      (substring name dot
                                                 (string-length name)))])
                   (if (lib-ref lib (string->symbol field))
                       (format ": (~a ~a) is the field" field of)
                       (format ": ~a is of type ~a, which has ~a" of
                               (type-label type) (fields-text layout)))))]
            [(and d (layout-def? d) (pair? (layout-def-names d)))
             (format ": ~a has ~a" of (fields-text d))]
            [else ""])))))

;; The nearest names that the code can see, of a kind that is wanted, in
;; order, that are as near as `least` or nearer; and how near they are: 4
;; is the definition itself, which an import with a prefix gave another
;; name.
(define (nearest-names id wanted lib vars least)
  (let ([name (id-name id)]
        [bytes (string->utf8 (symbol->string (id-name id)))])
    (let loop ([names (oblist)] [nearest least] [found '()])
      (if (null? names)
          (values (list-sort string<? (map symbol->string found)) nearest)
          (let* ([s (car names)]
                 [d (lib-ref lib s)]
                 [by (if (and d (not (operator? d)) (def-lib d)
                              (eq? (hashtable-ref (lib-defs (def-lib d)) name
                                                  #f)
                                   d))
                         4
                         (nearness bytes (string->utf8 (symbol->string s))
                                   (schwas-own? s)))])
            (if (and (>= by nearest) (not (eq? s name))
                     (seen? s wanted lib id vars))
                (loop (cdr names) by
                      (if (> by nearest) (list s) (cons s found)))
                (loop (cdr names) nearest found)))))))

;; Of a name that is defined, as something that can't stand here, only
;; one that is the same but for its marks is said.
(define (meant id wanted vars)
  (let* ([name (and (id? id) (id-name id))]
         [lib (if (ident? id) (expn-lib (ident-expn id)) (base-lib))])
    (if (or (not name) (not lib))
        ""
        (fluid-let ([*asking-lib* lib])
          (let*-values
              ([(known) (or (memq 'same wanted) (lib-ref lib name)
                           (schwas-own? name))]
               [(line)
                ;; what code calls and the variables that it names may be
                ;; further down: here it is known as the module is built,
                ;; and they aren't
                (and (not known)
                     (line-below lib name
                                 (if (or (memq 'word wanted)
                                         (memq 'constant wanted))
                                     (remq 'function (remq 'global wanted))
                                     wanted)))]
               [(names nearest)
                (nearest-names id wanted lib vars (if known 3 1))])
            (define near
              (if (<= 1 (length names) 2)
                  (format ": the nearest name is ~a~a" (car names)
                          (if (null? (cdr names))
                              ""
                              (string-append " or " (cadr names))))
                  ""))
            (cond
              [(and (not known) (noted? *both-names* lib name))
               (given-by-two lib name)]
              [line (format ": it is defined further down, on line ~a" line)]
              [(and known (memq 'word wanted) (eq? name 'str)
                    (string=? near ""))
               ": (str x) is a part of a string-of, and a string that is \
                written out is one by itself"]
              [(or known (= nearest 4)) near]
              ;; 0x1f, which is a name here
              [(let ([s (symbol->string name)])
                 (and (> (string-length s) 2) (char=? (string-ref s 0) #\0)
                      (memv (string-ref s 1) '(#\x #\b))
                      (substring s 1 (string-length s))))
               => (lambda (s) (format ": it is written #~a" s))]
              [else
               (let ([found (exporters name wanted lib)])
                 (cond
                   [(pair? found)
                    (format ": ~a exports it~a" (car found)
                            (if (null? (cdr found)) "" ", among others"))]
                   [(keeper name wanted lib)
                    => (lambda (l)
                         (format ": ~a has it, and doesn't export it"
                                 (lib-label l)))]
                   [(assoc (symbol->string name)
                           (cond [(memq 'word wanted) foreign-words]
                                 [(memq 'constant wanted) foreign-values]
                                 [else '()]))
                    => (lambda (b) (format ": schwa has ~a" (cdr b)))]
                   [(and (string=? near "")
                         (or (memq 'word wanted) (memq 'constant wanted)))
                    (field-text (symbol->string name) lib id vars)]
                   [else near]))]))))))
