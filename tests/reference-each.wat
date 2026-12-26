(module
  ;; M4 control. The accumulator is bound before the loop index.
  (memory (export "memory") 1)
  (func $sum (param $n i32) (result i32)
    (local $s i32) (local $i i32)
    (if (i32.gt_u (local.get $n) (i32.const 4096))
      (then (unreachable)))
    (if (local.get $n)
      (then
        (loop $more
          (local.set $s
            (i32.add (local.get $s)
              (i32.load offset=16 (i32.shl (local.get $i) (i32.const 2)))))
          (br_if $more
            (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 1)))
                      (local.get $n))))))
    (local.get $s))
  (export "sum" (func $sum)))
