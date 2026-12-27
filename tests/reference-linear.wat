(module
  (memory (export "memory") 1)
  ;; One parameter per token, and no allocation, tag or consumption flag.
  (func $handoff (param $x i32) (result i32) (local.get $x))
  (func $finish (param $x i32) (result i32) (local.get $x))
  (func $run (param $n i32) (result i32)
    (call $finish (call $handoff (local.get $n))))
  (export "run" (func $run)))
