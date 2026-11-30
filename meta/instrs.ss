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

;; The opcodes of the instructions that the expander and the assembler
;; each handle by themselves, since they have immediates or structure.
(define plain-opcodes
  '((block . #x02) (loop . #x03) (if . #x04) (else . #x05) (end . #x0b)
    (br . #x0c) (br_if . #x0d) (br_table . #x0e) (return . #x0f)
    (call . #x10) (call_indirect . #x11) (drop . #x1a) (select . #x1b)
    (local.get . #x20) (local.set . #x21) (local.tee . #x22)
    (global.get . #x23) (global.set . #x24)
    (i32.const . #x41) (i64.const . #x42) (f32.const . #x43)
    (f64.const . #x44)))

(define type-codes
  '((i32 . #x7f) (i64 . #x7e) (f32 . #x7d) (f64 . #x7c) (funcref . #x70)))
