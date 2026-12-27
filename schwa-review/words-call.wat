(module
  (memory (export "memory") 1)

  ;; Same walk and two-word ABI as tests/reference-loans.wat.
  (func $total (param $base i32) (param $count i32) (result i32)
    (local $s i32) (local $i i32)
    (if (local.get $count)
      (then
        (loop $more
          (local.set $s
            (i32.add (local.get $s)
              (i32.load (i32.add (local.get $base)
                         (i32.shl (local.get $i) (i32.const 2))))))
          (br_if $more
            (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 1)))
                      (local.get $count))))))
    (local.get $s))

  ;; The client keeps responsibility for validating external lengths.
  (func $sum (param $n i32) (result i32)
    (if (i32.gt_u (local.get $n) (i32.const 4096)) (then (unreachable)))
    (call $total (i32.const 16) (local.get $n)))
  (export "sum" (func $sum)))
