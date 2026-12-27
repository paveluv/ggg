(module
  ;; Include reference-release-heap.wat here.
  (tag $lost)
  ;; Each allocation has a four-byte logical extent and eight-byte stride.
  (func $make (param $x i32) (result i32)
    (local $point i32) (local $box i32)
    (i32.store (local.tee $point (call $owned-alloc (i32.const 4)))
               (local.get $x))
    (i32.store (local.tee $box (call $owned-alloc (i32.const 4)))
               (local.get $point))
    (local.get $box))

  (func $read-x (param $b i32) (param $fail i32) (result i32)
    (if (local.get $fail) (then (throw $lost)))
    (i32.load (i32.load (local.get $b))))

  ;; Both exits call the same consuming function.
  (func $dispose (param $b i32)
    (call $owned-free! (i32.load (local.get $b)) (i32.const 4))
    (call $owned-free! (local.get $b) (i32.const 4)))
  (func $run (param $x i32) (param $fail i32) (result i32)
    (local $b i32)
    (local.set $b (call $make (local.get $x)))
    (block $ok (result i32)
      (block $failed (result exnref)
        (br $ok (try_table (result i32) (catch_all_ref $failed)
          (call $read-x (local.get $b) (local.get $fail)))))
      (call $dispose (local.get $b))
      (throw_ref))
    (call $dispose (local.get $b)))
  (export "run" (func $run)))
