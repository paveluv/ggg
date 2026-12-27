(module
  (memory (export "memory") 1)
  ;; Only the caller is measured. The stubs fix the three call indices.
  (func $reset)
  (func $alloc (param i32) (result i32) (i32.const 16))
  (func $free (param i32) (param i32))
  (func $run (param $arg i32) (result i32)
    (local $p i32)
    (i32.store (local.tee $p (call $alloc (i32.const 8))) (local.get $arg))
    (i32.store offset=4 (local.get $p) (i32.const 11))
    (i32.add (i32.load (local.get $p)) (i32.load offset=4 (local.get $p)))
    (call $free (local.get $p) (i32.const 8)))
  (export "run" (func $run)))
