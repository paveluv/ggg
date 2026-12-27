(module
  ;; Concrete records are their own receivers. Only the two operations
  ;; load a slot. Pack and unpack need no code.
  (memory (export "memory") 1)
  (table 5 funcref)
  (elem (i32.const 1) func $tick $zero $advance $reset)

  (func $tick (param $p i32) (result i32)
    (i32.store offset=12 (local.get $p)
      (i32.add (i32.load offset=12 (local.get $p)) (i32.const 1)))
    (i32.load offset=12 (local.get $p)))
  (func $zero (param $p i32)
    (i32.store offset=12 (local.get $p) (i32.const 0)))
  (func $advance (param $p i32) (result i32)
    (i32.store offset=12 (local.get $p)
      (i32.add (i32.load offset=12 (local.get $p))
               (i32.load offset=16 (local.get $p))))
    (i32.load offset=12 (local.get $p)))
  (func $reset (param $p i32)
    (i32.store offset=12 (local.get $p) (i32.load offset=20 (local.get $p))))

  (func $turn (param $p i32) (result i32)
    (call_indirect (param i32) (result i32)
      (local.get $p)
      (i32.load (local.get $p))))
  (func $rewind (param $p i32)
    (call_indirect (param i32)
      (local.get $p)
      (i32.load offset=4 (local.get $p))))

  (export "turn" (func $turn))
  (export "rewind" (func $rewind)))
