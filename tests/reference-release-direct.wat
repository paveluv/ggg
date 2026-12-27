(module
  ;; Include reference-release-heap.wat here.
  ;; Each allocation has a four-byte logical extent and eight-byte stride.
  (func $make (param $x i32) (result i32)
    (local $point i32) (local $box i32)
    (i32.store (local.tee $point (call $owned-alloc (i32.const 4)))
               (local.get $x))
    (i32.store (local.tee $box (call $owned-alloc (i32.const 4)))
               (local.get $point))
    (local.get $box))

  (func $read-x (param $b i32) (result i32)
    (i32.load (i32.load (local.get $b))))

  ;; No operation after acquisition can throw. Leave the result on the
  ;; stack and release the two nodes directly, child first.
  (func $run (param $x i32) (result i32)
    (local $b i32)
    (call $read-x (local.tee $b (call $make (local.get $x))))
    (call $owned-free! (i32.load (local.get $b)) (i32.const 4))
    (call $owned-free! (local.get $b) (i32.const 4)))
  (export "run" (func $run)))
