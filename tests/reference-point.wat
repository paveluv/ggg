(module
  ;; Reserve the low half for the shared heap fragment, then a frame
  ;; arena of 65,536 bytes at 65,568. Both use eight-byte alignment.
  (memory (export "memory") 3)
  (global $used (mut i32) (i32.const 0))
  (func $region-object (param $size i32) (result i32)
    (local $at i32)
    (local.set $at (global.get $used))
    (if (i32.gt_u (local.get $size)
                  (i32.sub (i32.const 65536) (local.get $at)))
      (then (unreachable)))
    (global.set $used
      (i32.and (i32.add (i32.add (local.get $at) (local.get $size))
                        (i32.const 7))
               (i32.const -8)))
    (i32.add (i32.const 65568) (local.get $at)))
  ;; Use functions from reference-release-heap.wat.

  ;; One concrete representation. One reader, called at both sites.
  (func $make-point (param $x i32) (param $y i32) (result i32)
    (local $p i32)
    (i32.store (local.tee $p (call $owned-alloc (i32.const 8)))
               (local.get $x))
    (i32.store offset=4 (local.get $p) (local.get $y))
    (local.get $p))
  (func $read-x (param $p i32) (result i32)
    (i32.load (local.get $p)))

  ;; Keep each result on the stack during cleanup.
  (func $heap-x (param $x i32) (param $y i32) (result i32)
    (local $p i32)
    (call $read-x (local.tee $p (call $make-point
      (local.get $x) (local.get $y))))
    (call $owned-free! (local.get $p) (i32.const 8)))
  (func $local-x (param $x i32) (param $y i32) (result i32)
    (local $saved i32) (local $p i32)
    (local.set $saved (global.get $used))
    (i32.store (local.tee $p (call $region-object (i32.const 8)))
               (local.get $x))
    (i32.store offset=4 (local.get $p) (local.get $y))
    (call $read-x (local.get $p))
    (global.set $used (local.get $saved)))
  (export "local-x" (func $local-x))
  (export "heap-x" (func $heap-x)))
