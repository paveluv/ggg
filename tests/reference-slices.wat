(module
  (memory (export "memory") 1)
  (func $get (param $i i32) (result i32)
    (if (i32.ge_u (local.get $i) (i32.const 4096))
      (then (unreachable)))
    (i32.load offset=16 (i32.shl (local.get $i) (i32.const 2))))
  (func $get-or (param $i i32) (param $fallback i32) (result i32)
    (if (result i32) (i32.lt_u (local.get $i) (i32.const 4096))
      (then (i32.load offset=16 (i32.shl (local.get $i) (i32.const 2))))
      (else (local.get $fallback))))
  ;; The input locals die at entry to the loop. Reuse both.
  (func $sum-window (param $i i32) (param $n i32) (result i32)
    (local $sum i32)
    (if (i32.gt_u (local.get $i) (i32.const 4096))
      (then (unreachable)))
    (if (i32.gt_u (local.get $n) (i32.sub (i32.const 4096) (local.get $i)))
      (then (unreachable)))
    (if (local.get $n)
      (then
        (local.set $n (i32.add (local.get $i) (local.get $n)))
        (loop $more
          (local.set $sum
            (i32.add (local.get $sum)
              (i32.load offset=16 (i32.shl (local.get $i) (i32.const 2)))))
          (br_if $more
            (i32.lt_u (local.tee $i (i32.add (local.get $i) (i32.const 1)))
                      (local.get $n))))))
    (local.get $sum))
  (export "get" (func $get))
  (export "get-or" (func $get-or))
  (export "sum-window" (func $sum-window)))
