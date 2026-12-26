(module
  (memory (export "memory") 1)
  ;; Two literals followed by one argument. Each row is two words.
  (data (i32.const 16)
    "\01\00\00\00\2a\00\00\00\01\00\00\00\38\00\00\00"
    "\02\00\00\00\07\00\00\00")
  (func $read (param $e i32) (result i32)
    (if (result i32) (i32.eq (i32.load (local.get $e)) (i32.const 1))
      (then (i32.load offset=4 (local.get $e)))
      (else (i32.add (i32.const 100) (i32.load offset=4 (local.get $e))))))
  (func $run (param $n i32) (result i32)
    (if (result i32) (local.get $n)
      (then (call $read (i32.const 16)))
      (else (call $read (i32.const 32)))))
  (export "run" (func $run)))
