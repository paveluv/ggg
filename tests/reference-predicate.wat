(module
  (memory (export "memory") 1)
  (table 2 funcref)
  (elem (i32.const 1) func $above)

  (func $above (param $x i32) (param $p i32) (result i32)
    (i32.gt_s (local.get $x) (i32.load offset=12 (local.get $p))))

  (func $accepts (param $p i32) (param $x i32) (result i32)
    (call_indirect (param i32) (param i32) (result i32)
      (local.get $x) (local.get $p)
      (i32.load (local.get $p))))

  (export "accepts" (func $accepts)))
