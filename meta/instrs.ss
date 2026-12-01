;;; meta/instrs.ss — WebAssembly's instructions as a table: each one's
;;; opcode and its signature. The expander (schwa.ss) checks operands
;;; against the signatures, and the assembler (asm.ss) writes the opcodes,
;;; so that the two can't disagree about what an instruction is.

;; name -> #(opcode params result). An opcode is a byte, or a list of
;; bytes where the instruction has a prefix or fixed immediates. A result
;; is a value type, void, or never (the instruction doesn't return).
(define *instrs* (make-eq-hashtable))

;; name -> #(opcode type log2-of-natural-alignment store?), the loads and
;; stores: they take a memarg, so they have a table of their own.
(define *memory-instrs* (make-eq-hashtable))

;; name -> #(opcode lanes params result log2-of-natural-alignment), the
;; instructions that say which lane of a vector they mean: the lane is
;; written first, and is one of `lanes`. Those that read or write memory
;; take a memarg before it, and the others have #f for an alignment.
(define *lane-instrs* (make-eq-hashtable))

(define (instr-symbol . parts)
  (string->symbol
   (apply string-append
          (map (lambda (p) (if (symbol? p) (symbol->string p) p)) parts))))

(define (instr! name opcode params result)
  (hashtable-set! *instrs* name (vector opcode params result)))

;; Defines type.name for each name, with consecutive opcodes from first.
(define (instr-run! type first names params result)
  (let loop ([names names] [opcode first])
    (unless (null? names)
      (instr! (instr-symbol type "." (car names)) opcode params result)
      (loop (cdr names) (+ opcode 1)))))

(define int-compares
  '(eq ne lt_s lt_u gt_s gt_u le_s le_u ge_s ge_u))
(define float-compares '(eq ne lt gt le ge))
(define int-unaries '(clz ctz popcnt))
(define int-binaries
  '(add sub mul div_s div_u rem_s rem_u and or xor shl shr_s shr_u rotl
    rotr))
(define float-unaries '(abs neg ceil floor trunc nearest sqrt))
(define float-binaries '(add sub mul div min max copysign))

(define (int-instrs! t compares arithmetic)
  (instr! (instr-symbol t ".eqz") compares (list t) 'i32)
  (instr-run! t (+ compares 1) int-compares (list t t) 'i32)
  (instr-run! t arithmetic int-unaries (list t) t)
  (instr-run! t (+ arithmetic 3) int-binaries (list t t) t))

(define (float-instrs! t compares arithmetic)
  (instr-run! t compares float-compares (list t t) 'i32)
  (instr-run! t arithmetic float-unaries (list t) t)
  (instr-run! t (+ arithmetic 7) float-binaries (list t t) t))

(int-instrs! 'i32 #x45 #x67)
(int-instrs! 'i64 #x50 #x79)
(float-instrs! 'f32 #x5b #x8b)
(float-instrs! 'f64 #x61 #x99)

;; The conversions, in opcode order from #xa7: name, from, to.
(let loop ([rows '((i32.wrap_i64 i64 i32)
                   (i32.trunc_f32_s f32 i32)
                   (i32.trunc_f32_u f32 i32)
                   (i32.trunc_f64_s f64 i32)
                   (i32.trunc_f64_u f64 i32)
                   (i64.extend_i32_s i32 i64)
                   (i64.extend_i32_u i32 i64)
                   (i64.trunc_f32_s f32 i64)
                   (i64.trunc_f32_u f32 i64)
                   (i64.trunc_f64_s f64 i64)
                   (i64.trunc_f64_u f64 i64)
                   (f32.convert_i32_s i32 f32)
                   (f32.convert_i32_u i32 f32)
                   (f32.convert_i64_s i64 f32)
                   (f32.convert_i64_u i64 f32)
                   (f32.demote_f64 f64 f32)
                   (f64.convert_i32_s i32 f64)
                   (f64.convert_i32_u i32 f64)
                   (f64.convert_i64_s i64 f64)
                   (f64.convert_i64_u i64 f64)
                   (f64.promote_f32 f32 f64)
                   (i32.reinterpret_f32 f32 i32)
                   (i64.reinterpret_f64 f64 i64)
                   (f32.reinterpret_i32 i32 f32)
                   (f64.reinterpret_i64 i64 f64)
                   (i32.extend8_s i32 i32)
                   (i32.extend16_s i32 i32)
                   (i64.extend8_s i64 i64)
                   (i64.extend16_s i64 i64)
                   (i64.extend32_s i64 i64))]
           [opcode #xa7])
  (unless (null? rows)
    (instr! (caar rows) opcode (list (cadar rows)) (caddar rows))
    (loop (cdr rows) (+ opcode 1))))

;; The truncations that saturate instead of trapping, behind #xfc.
(let loop ([rows '((i32.trunc_sat_f32_s f32 i32)
                   (i32.trunc_sat_f32_u f32 i32)
                   (i32.trunc_sat_f64_s f64 i32)
                   (i32.trunc_sat_f64_u f64 i32)
                   (i64.trunc_sat_f32_s f32 i64)
                   (i64.trunc_sat_f32_u f32 i64)
                   (i64.trunc_sat_f64_s f64 i64)
                   (i64.trunc_sat_f64_u f64 i64))]
           [n 0])
  (unless (null? rows)
    (instr! (caar rows) (list #xfc n) (list (cadar rows)) (caddar rows))
    (loop (cdr rows) (+ n 1))))

(instr! 'unreachable #x00 '() 'never)
(instr! 'nop #x01 '() 'void)
(instr! 'memory.size '(#x3f 0) '() 'i32)
(instr! 'memory.grow '(#x40 0) '(i32) 'i32)
(instr! 'memory.copy '(#xfc 10 0 0) '(i32 i32 i32) 'void)
(instr! 'memory.fill '(#xfc 11 0) '(i32 i32 i32) 'void)

(let loop ([rows '((i32.load i32 2) (i64.load i64 3) (f32.load f32 2)
                   (f64.load f64 3)
                   (i32.load8_s i32 0) (i32.load8_u i32 0)
                   (i32.load16_s i32 1) (i32.load16_u i32 1)
                   (i64.load8_s i64 0) (i64.load8_u i64 0)
                   (i64.load16_s i64 1) (i64.load16_u i64 1)
                   (i64.load32_s i64 2) (i64.load32_u i64 2)
                   (i32.store i32 2) (i64.store i64 3) (f32.store f32 2)
                   (f64.store f64 3)
                   (i32.store8 i32 0) (i32.store16 i32 1)
                   (i64.store8 i64 0) (i64.store16 i64 1)
                   (i64.store32 i64 2))]
           [opcode #x28])
  (unless (null? rows)
    (hashtable-set! *memory-instrs* (caar rows)
                    (vector opcode (cadar rows) (caddar rows)
                            (>= opcode #x36)))
    (loop (cdr rows) (+ opcode 1))))

;;; ---------------------------------------------------------------- vectors
;;; A v128 is 128 bits, which an instruction reads as lanes of a shape:
;;; i8x16 is sixteen bytes, f32x4 four floats, and so on. Every one of
;;; these instructions is the byte #xfd and then its own number, which
;;; tests/simd-opcodes.txt lists as the proposals do.

;; Returns the bytes of vector instruction n.
(define (simd-code n)
  (if (< n 128)
      (list #xfd n)
      (list #xfd (+ 128 (bitwise-and n 127))
            (bitwise-arithmetic-shift-right n 7))))

;; Defines instructions of one signature, each as (name number); a row
;; (shape first name ...) is shape.name for each name, numbered from
;; first.
(define (simd! params result . rows)
  (for-each
   (lambda (row)
     (if (number? (cadr row))
         (if (null? (cddr row))
             (instr! (car row) (simd-code (cadr row)) params result)
             (let loop ([names (cddr row)] [n (cadr row)])
               (unless (null? names)
                 (instr! (instr-symbol (car row) "." (car names))
                         (simd-code n) params result)
                 (loop (cdr names) (+ n 1)))))
         (errorf 'simd! "~s is not a row" row)))
   rows))

(define simd-int-compares
  '(eq ne lt_s lt_u gt_s gt_u le_s le_u ge_s ge_u))

;; two vectors to one
(simd! '(v128 v128) 'v128
       '(i8x16.swizzle #x0e)
       `(i8x16 #x23 ,@simd-int-compares)
       `(i16x8 #x2d ,@simd-int-compares)
       `(i32x4 #x37 ,@simd-int-compares)
       '(f32x4 #x41 eq ne lt gt le ge)
       '(f64x2 #x47 eq ne lt gt le ge)
       '(v128 #x4e and andnot or xor)
       '(i8x16 #x65 narrow_i16x8_s narrow_i16x8_u)
       '(i8x16 #x6e add add_sat_s add_sat_u sub sub_sat_s sub_sat_u)
       '(i8x16 #x76 min_s min_u max_s max_u)
       '(i8x16.avgr_u #x7b)
       '(i16x8.q15mulr_sat_s #x82)
       '(i16x8 #x85 narrow_i32x4_s narrow_i32x4_u)
       '(i16x8 #x8e add add_sat_s add_sat_u sub sub_sat_s sub_sat_u)
       '(i16x8 #x95 mul min_s min_u max_s max_u)
       '(i16x8.avgr_u #x9b)
       '(i16x8 #x9c extmul_low_i8x16_s extmul_high_i8x16_s
               extmul_low_i8x16_u extmul_high_i8x16_u)
       '(i32x4.add #xae)
       '(i32x4.sub #xb1)
       '(i32x4 #xb5 mul min_s min_u max_s max_u dot_i16x8_s)
       '(i32x4 #xbc extmul_low_i16x8_s extmul_high_i16x8_s
               extmul_low_i16x8_u extmul_high_i16x8_u)
       '(i64x2.add #xce)
       '(i64x2.sub #xd1)
       '(i64x2 #xd5 mul eq ne lt_s gt_s le_s ge_s)
       '(i64x2 #xdc extmul_low_i32x4_s extmul_high_i32x4_s
               extmul_low_i32x4_u extmul_high_i32x4_u)
       '(f32x4 #xe4 add sub mul div min max pmin pmax)
       '(f64x2 #xf0 add sub mul div min max pmin pmax))

;; one vector to one
(simd! '(v128) 'v128
       '(v128.not #x4d)
       '(f32x4.demote_f64x2_zero #x5e)
       '(f64x2.promote_low_f32x4 #x5f)
       '(i8x16 #x60 abs neg popcnt)
       '(f32x4 #x67 ceil floor trunc nearest)
       '(f64x2 #x74 ceil floor)
       '(f64x2.trunc #x7a)
       '(i16x8 #x7c extadd_pairwise_i8x16_s extadd_pairwise_i8x16_u)
       '(i32x4 #x7e extadd_pairwise_i16x8_s extadd_pairwise_i16x8_u)
       '(i16x8 #x80 abs neg)
       '(i16x8 #x87 extend_low_i8x16_s extend_high_i8x16_s
               extend_low_i8x16_u extend_high_i8x16_u)
       '(f64x2.nearest #x94)
       '(i32x4 #xa0 abs neg)
       '(i32x4 #xa7 extend_low_i16x8_s extend_high_i16x8_s
               extend_low_i16x8_u extend_high_i16x8_u)
       '(i64x2 #xc0 abs neg)
       '(i64x2 #xc7 extend_low_i32x4_s extend_high_i32x4_s
               extend_low_i32x4_u extend_high_i32x4_u)
       '(f32x4 #xe0 abs neg)
       '(f32x4.sqrt #xe3)
       '(f64x2 #xec abs neg)
       '(f64x2.sqrt #xef)
       '(i32x4 #xf8 trunc_sat_f32x4_s trunc_sat_f32x4_u)
       '(f32x4 #xfa convert_i32x4_s convert_i32x4_u)
       '(i32x4 #xfc trunc_sat_f64x2_s_zero trunc_sat_f64x2_u_zero)
       '(f64x2 #xfe convert_low_i32x4_s convert_low_i32x4_u))

;; every lane shifted by a count
(simd! '(v128 i32) 'v128
       '(i8x16 #x6b shl shr_s shr_u)
       '(i16x8 #x8b shl shr_s shr_u)
       '(i32x4 #xab shl shr_s shr_u)
       '(i64x2 #xcb shl shr_s shr_u))

;; a vector to a truth, or to a bit for each lane
(simd! '(v128) 'i32
       '(v128.any_true #x53)
       '(i8x16 #x63 all_true bitmask)
       '(i16x8 #x83 all_true bitmask)
       '(i32x4 #xa3 all_true bitmask)
       '(i64x2 #xc3 all_true bitmask))

(simd! '(v128 v128 v128) 'v128 '(v128.bitselect #x52))

;; a number in every lane
(simd! '(i32) 'v128 '(i8x16.splat #x0f) '(i16x8.splat #x10)
       '(i32x4.splat #x11))
(simd! '(i64) 'v128 '(i64x2.splat #x12))
(simd! '(f32) 'v128 '(f32x4.splat #x13))
(simd! '(f64) 'v128 '(f64x2.splat #x14))

;; the relaxed ones, which may differ between machines where the strict
;; ones would cost more
(simd! '(v128 v128) 'v128
       '(i8x16.relaxed_swizzle #x100)
       '(f32x4 #x10d relaxed_min relaxed_max)
       '(f64x2 #x10f relaxed_min relaxed_max)
       '(i16x8 #x111 relaxed_q15mulr_s relaxed_dot_i8x16_i7x16_s))
(simd! '(v128) 'v128
       '(i32x4 #x101 relaxed_trunc_f32x4_s relaxed_trunc_f32x4_u
               relaxed_trunc_f64x2_s_zero relaxed_trunc_f64x2_u_zero))
(simd! '(v128 v128 v128) 'v128
       '(f32x4 #x105 relaxed_madd relaxed_nmadd)
       '(f64x2 #x107 relaxed_madd relaxed_nmadd)
       '(i8x16.relaxed_laneselect #x109)
       '(i16x8.relaxed_laneselect #x10a)
       '(i32x4.relaxed_laneselect #x10b)
       '(i64x2.relaxed_laneselect #x10c)
       '(i32x4.relaxed_dot_i8x16_i7x16_add_s #x113))

;; a vector read from memory, or written to it: name, number, alignment
(for-each
 (lambda (row)
   (hashtable-set! *memory-instrs* (car row)
                   (vector (simd-code (cadr row)) 'v128 (caddr row)
                           (eq? (car row) 'v128.store))))
 '((v128.load #x00 4)
   (v128.load8x8_s #x01 3) (v128.load8x8_u #x02 3)
   (v128.load16x4_s #x03 3) (v128.load16x4_u #x04 3)
   (v128.load32x2_s #x05 3) (v128.load32x2_u #x06 3)
   (v128.load8_splat #x07 0) (v128.load16_splat #x08 1)
   (v128.load32_splat #x09 2) (v128.load64_splat #x0a 3)
   (v128.store #x0b 4)
   (v128.load32_zero #x5c 2) (v128.load64_zero #x5d 3)))

;; one lane of a vector: name, number, lanes, operands, result, and the
;; alignment of those that go to memory
(for-each
 (lambda (row)
   (hashtable-set! *lane-instrs* (car row)
                   (apply vector (simd-code (cadr row)) (cddr row))))
 '((i8x16.extract_lane_s #x15 16 (v128) i32 #f)
   (i8x16.extract_lane_u #x16 16 (v128) i32 #f)
   (i8x16.replace_lane #x17 16 (v128 i32) v128 #f)
   (i16x8.extract_lane_s #x18 8 (v128) i32 #f)
   (i16x8.extract_lane_u #x19 8 (v128) i32 #f)
   (i16x8.replace_lane #x1a 8 (v128 i32) v128 #f)
   (i32x4.extract_lane #x1b 4 (v128) i32 #f)
   (i32x4.replace_lane #x1c 4 (v128 i32) v128 #f)
   (i64x2.extract_lane #x1d 2 (v128) i64 #f)
   (i64x2.replace_lane #x1e 2 (v128 i64) v128 #f)
   (f32x4.extract_lane #x1f 4 (v128) f32 #f)
   (f32x4.replace_lane #x20 4 (v128 f32) v128 #f)
   (f64x2.extract_lane #x21 2 (v128) f64 #f)
   (f64x2.replace_lane #x22 2 (v128 f64) v128 #f)
   (v128.load8_lane #x54 16 (i32 v128) v128 0)
   (v128.load16_lane #x55 8 (i32 v128) v128 1)
   (v128.load32_lane #x56 4 (i32 v128) v128 2)
   (v128.load64_lane #x57 2 (i32 v128) v128 3)
   (v128.store8_lane #x58 16 (i32 v128) void 0)
   (v128.store16_lane #x59 8 (i32 v128) void 1)
   (v128.store32_lane #x5a 4 (i32 v128) void 2)
   (v128.store64_lane #x5b 2 (i32 v128) void 3)))

;; The two that have sixteen bytes after them: a vector written out, and
;; a choice of sixteen bytes from two vectors.
(define simd-specials '((v128.const . #x0c) (i8x16.shuffle . #x0d)))

;; A vector's shapes, as v128.const names them: each one's lanes, the
;; bytes of a lane, and whether a lane is a float.
(define simd-shapes
  '((i8x16 16 1 #f) (i16x8 8 2 #f) (i32x4 4 4 #f) (i64x2 2 8 #f)
    (f32x4 4 4 #t) (f64x2 2 8 #t)))

;; Returns the number of a vector instruction, or #f if name is none.
(define (simd-number name)
  (define (number code)
    (and (pair? code) (= (car code) #xfd)
         (if (null? (cddr code))
             (cadr code)
             (+ (bitwise-and (cadr code) 127) (* 128 (caddr code))))))
  (cond
    [(assq name simd-specials) => cdr]
    [(hashtable-ref *instrs* name #f)
     => (lambda (row) (number (vector-ref row 0)))]
    [(hashtable-ref *memory-instrs* name #f)
     => (lambda (row) (number (vector-ref row 0)))]
    [(hashtable-ref *lane-instrs* name #f)
     => (lambda (row) (number (vector-ref row 0)))]
    [else #f]))

;;; ---------------------------------------------------------------- collected
;;; The instructions on what the collector keeps that take no type: the
;;; ones that name a struct's or an array's type are the expander's and
;;; the assembler's own.

(instr! 'ref.eq #xd3 '(eqref eqref) 'i32)
(instr! 'ref.i31 '(#xfb #x1c) '(i32) 'i31ref)
(instr! 'i31.get_s '(#xfb #x1d) '(i31ref) 'i32)
(instr! 'i31.get_u '(#xfb #x1e) '(i31ref) 'i32)
(instr! 'any.convert_extern '(#xfb #x1a) '(externref) 'anyref)
(instr! 'extern.convert_any '(#xfb #x1b) '(anyref) 'externref)
(instr! 'array.len '(#xfb #x0f) '(arrayref) 'i32)

;;; ---------------------------------------------------------------- atomics
;;; The instructions for memory that threads share: each reads, writes
;;; or changes a place in it whole, so that no other thread sees it half
;;; done or changes it in between. Every one is the byte #xfe and then
;;; its own number, which tests/atomic-opcodes.txt lists as the proposal
;;; does.

;; name -> #(opcode params result log2-of-alignment). They take a
;; memarg, whose alignment is the access's own and no other.
(define *atomic-instrs* (make-eq-hashtable))

(define (atomic! name number params result align)
  (hashtable-set! *atomic-instrs* name
                  (vector (list #xfe number) params result align)))

;; a thread sleeps until the number at an address is no longer the one
;; given, or a time in nanoseconds has passed (-1 is forever): 0 if it
;; was woken, 1 if the number was another already, 2 if the time
;; passed. And one wakes up to so many that sleep on an address.
(atomic! 'memory.atomic.notify #x00 '(i32 i32) 'i32 2)
(atomic! 'memory.atomic.wait32 #x01 '(i32 i32 i64) 'i32 2)
(atomic! 'memory.atomic.wait64 #x02 '(i32 i64 i64) 'i32 3)
(instr! 'atomic.fence '(#xfe #x03 #x00) '() 'void)

;; The seven accesses, in the order their numbers go: the type of the
;; value, the bits of memory if they are fewer than the type's, and the
;; alignment.
(define atomic-widths
  '((i32 #f 2) (i64 #f 3) (i32 8 0) (i32 16 1) (i64 8 0) (i64 16 1)
    (i64 32 2)))

;; Defines the seven of one kind, numbered from first: (name type bits)
;; returns each one's name, and (params type) what it takes.
(define (atomics! first name params result)
  (let loop ([ws atomic-widths] [n first])
    (unless (null? ws)
      (let ([type (caar ws)] [bits (cadar ws)])
        (atomic! (name type bits) n (params type) (result type)
                 (caddar ws))
        (loop (cdr ws) (+ n 1))))))

(atomics! #x10
          (lambda (type bits)
            (if bits
                (instr-symbol type ".atomic.load" (number->string bits) "_u")
                (instr-symbol type ".atomic.load")))
          (lambda (type) '(i32))
          (lambda (type) type))
(atomics! #x17
          (lambda (type bits)
            (instr-symbol type ".atomic.store"
                          (if bits (number->string bits) "")))
          (lambda (type) (list 'i32 type))
          (lambda (type) 'void))

;; read, changed and written back in one step; what was there is left
(let loop ([ops '("add" "sub" "and" "or" "xor" "xchg" "cmpxchg")]
           [first #x1e])
  (unless (null? ops)
    (atomics! first
              (lambda (type bits)
                (if bits
                    (instr-symbol type ".atomic.rmw" (number->string bits)
                                  "." (car ops) "_u")
                    (instr-symbol type ".atomic.rmw." (car ops))))
              ;; cmpxchg takes the value it expects, and the new one
              (lambda (type)
                (if (string=? (car ops) "cmpxchg")
                    (list 'i32 type type)
                    (list 'i32 type)))
              (lambda (type) type))
    (loop (cdr ops) (+ first 7))))

;; Returns the number of an atomic instruction, or #f if name is none.
(define (atomic-number name)
  (cond
    [(hashtable-ref *atomic-instrs* name #f)
     => (lambda (row) (cadr (vector-ref row 0)))]
    [(hashtable-ref *instrs* name #f)
     => (lambda (row)
          (let ([code (vector-ref row 0)])
            (and (pair? code) (= (car code) #xfe) (cadr code))))]
    [else #f]))

;; The opcodes of the instructions that the expander and the assembler
;; each handle by themselves, since they have immediates or structure.
(define plain-opcodes
  '((block . #x02) (loop . #x03) (if . #x04) (else . #x05) (end . #x0b)
    (throw . #x08) (throw_ref . #x0a) (try_table . #x1f)
    (br . #x0c) (br_if . #x0d) (br_table . #x0e) (return . #x0f)
    (call . #x10) (call_indirect . #x11)
    (return_call . #x12) (return_call_indirect . #x13)
    (drop . #x1a) (select . #x1b)
    (local.get . #x20) (local.set . #x21) (local.tee . #x22)
    (global.get . #x23) (global.set . #x24)
    (i32.const . #x41) (i64.const . #x42) (f32.const . #x43)
    (f64.const . #x44)))

(define type-codes
  '((i32 . #x7f) (i64 . #x7e) (f32 . #x7d) (f64 . #x7c) (v128 . #x7b)
    (funcref . #x70) (externref . #x6f) (exnref . #x69)
    ;; the references to what the collector keeps
    (anyref . #x6e) (eqref . #x6d) (i31ref . #x6c) (structref . #x6b)
    (arrayref . #x6a)
    ;; and the types of no reference at all
    (nullref . #x71) (nullexternref . #x72) (nullfuncref . #x73)))
