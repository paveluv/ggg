(module
  (memory (export "memory") 1)
  ;; Both loans pass the original token. Consumption leaves its payload.
  (func $peek (param $x i32) (result i32) (i32.const 1))
  (func $step! (param $x i32) (result i32) (call $peek (local.get $x)))
  (func $run (param $n i32) (result i32)
    (i32.add (call $step! (local.get $n)) (local.get $n)))
  (export "run" (func $run)))
