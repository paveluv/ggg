(module
  (memory (export "memory") 1)
  ;; Internal ABI. The caller has already checked the selected interval.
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
  ;; Public ABI. Offset and count are elements in an eight-word buffer.
  (func $run (param $start i32) (param $n i32) (result i32)
    (if (i32.gt_u (local.get $start) (i32.const 8)) (then (unreachable)))
    (if (i32.gt_u (local.get $n) (i32.sub (i32.const 8) (local.get $start)))
      (then (unreachable)))
    (call $total
      (i32.add (i32.const 16) (i32.shl (local.get $start) (i32.const 2)))
      (local.get $n)))
  (export "run" (func $run)))
