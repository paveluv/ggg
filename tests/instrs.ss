;;; tests/instrs.ss — writes a module that uses every instruction of
;;; meta/instrs.ss once, each in a function of its own that takes the
;;; instruction's operands and returns its result, as the tables have
;;; them. The engine that compiles the module (Node, in ./build test)
;;; checks each against what WebAssembly says it takes and leaves; so
;;; the tables, the assembler's bytes and the engine agree.
;;;
;;;   scheme --script tests/instrs.ss      writes out/instrs.wasm

(load "meta/load.ss")

(define (operands n)
  (map (lambda (i) `(local.get ,i)) (iota n)))

(define (function params result . body)
  `(func ,@(if (null? params) '() `((param ,@params)))
         ,@(if (memq result '(void never)) '() `((result ,result)))
         ,@body))

(define (sorted table)
  (sort (lambda (a b) (string<? (symbol->string a) (symbol->string b)))
        (vector->list (hashtable-keys table))))

(define functions
  (append
   (map (lambda (name)
          (let ([row (hashtable-ref *instrs* name #f)])
            (function (vector-ref row 1) (vector-ref row 2)
                      `(,name ,@(operands (length (vector-ref row 1)))))))
        (sorted *instrs*))
   ;; a load takes an address, and a store an address and a value
   (map (lambda (name)
          (let* ([row (hashtable-ref *memory-instrs* name #f)]
                 [type (vector-ref row 1)])
            (if (vector-ref row 3)
                (function (list 'i32 type) 'void
                          `(,name offset=8 ,@(operands 2)))
                (function '(i32) type `(,name offset=8 ,@(operands 1))))))
        (sorted *memory-instrs*))
   (map (lambda (name)
          (let ([row (hashtable-ref *atomic-instrs* name #f)])
            (function (vector-ref row 1) (vector-ref row 2)
                      `(,name offset=8
                              ,@(operands (length (vector-ref row 1)))))))
        (sorted *atomic-instrs*))
   ;; the last lane that each has
   (map (lambda (name)
          (let ([row (hashtable-ref *lane-instrs* name #f)])
            (function (vector-ref row 2) (vector-ref row 3)
                      `(,name ,@(if (vector-ref row 4) '(offset=8) '())
                              ,(- (vector-ref row 1) 1)
                              ,@(operands (length (vector-ref row 2)))))))
        (sorted *lane-instrs*))
   (list
    (function '() 'v128
              '(v128.const i8x16 0 1 2 3 4 5 6 7 8 9 10 11 12 13 14 -1))
    (function '() 'v128 '(v128.const i16x8 0 1 2 3 4 5 6 -1))
    (function '() 'v128 '(v128.const i32x4 0 1 2 -1))
    (function '() 'v128 '(v128.const i64x2 0 -1))
    (function '() 'v128 '(v128.const f32x4 0.5 1.5 -inf nan))
    (function '() 'v128 '(v128.const f64x2 0.5 -1.5))
    (function '(v128 v128) 'v128
              `(i8x16.shuffle 0 1 2 3 4 5 6 7 24 25 26 27 28 29 30 31
                              ,@(operands 2))))))

(let ([wat "out/instrs.wat"])
  (unless (file-exists? "out") (mkdir "out"))
  (when (file-exists? wat) (delete-file wat))
  (call-with-output-file wat
    (lambda (port)
      (display "(module\n  (memory 1)\n" port)
      (for-each
       (lambda (f)
         (display "  " port)
         (wat-write f 2 0 port)
         (newline port))
       functions)
      (display ")\n" port)))
  (assemble-file wat "out/instrs.wasm")
  (printf "out/instrs.wasm: ~a instructions, a function each\n"
          (length functions)))
