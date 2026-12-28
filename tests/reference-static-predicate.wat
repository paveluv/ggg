(module
  ;; Same visit order with a statically known signed > predicate.
  (memory (export "memory") 1)
  (func $run (param $limit i32) (param $n i32) (result i32)
    (local $hits i32)
    (if (local.get $n)
      (then
        (loop $more
          (local.set $hits (i32.add (local.get $hits)
            (i32.gt_s (local.tee $n (i32.sub (local.get $n) (i32.const 1)))
                      (local.get $limit))))
          (br_if $more (local.get $n)))))
    (local.get $hits))
  (export "run" (func $run)))
