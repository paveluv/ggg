(module
  ;; Include reference-release-heap.wat here.
  (global $settled (mut i32) (i32.const 0))

  ;; A one-word connection owns a separately allocated packet.
  (func $open-connection (param $id i32) (param $n i32) (result i32)
    (local $p i32) (local $c i32)
    (i32.store (local.tee $p (call $owned-alloc (i32.const 8)))
               (local.get $id))
    (i32.store offset=4 (local.get $p) (local.get $n))
    (i32.store (local.tee $c (call $owned-alloc (i32.const 4)))
               (local.get $p))
    (local.get $c))
  (func $received (param $c i32) (result i32)
    (i32.load offset=4 (i32.load (local.get $c))))
  (func $finish! (param $c i32)
    (local $p i32)
    (global.set $settled
      (i32.add (i32.load (local.tee $p (i32.load (local.get $c))))
               (global.get $settled)))
    (call $owned-free! (local.get $p) (i32.const 8))
    (call $owned-free! (local.get $c) (i32.const 4)))

  ;; Exactly the same client.
  (func $deliver (param $id i32) (param $n i32) (result i32)
    (local $c i32)
    (call $received
      (local.tee $c (call $open-connection (local.get $id) (local.get $n))))
    (call $finish! (local.get $c)))
  (func $report (result i32) (global.get $settled))
  (export "deliver" (func $deliver))
  (export "report" (func $report)))
