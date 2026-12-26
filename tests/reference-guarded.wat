;; Guarded for at 64b385c, including both explicit initializations.
(module
  (memory (export "memory") 1)
  (func $guarded (param $n i32) (result i32)
    (local $s i32) (local $i i32)
    (if (i32.gt_u (local.get $n) (i32.const 4096))
      (then (unreachable)))
    (local.set $s (i32.const 0))
    (local.set $i (i32.const 0))
    (loop $more
      (if (i32.lt_s (local.get $i) (local.get $n))
        (then
          (local.set $s
            (i32.add (local.get $s)
              (i32.load offset=16 (i32.shl (local.get $i) (i32.const 2)))))
          (local.set $i (i32.add (local.get $i) (i32.const 1)))
          (br $more))))
    (local.get $s))
  (export "sum" (func $guarded)))
