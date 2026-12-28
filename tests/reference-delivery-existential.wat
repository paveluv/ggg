(module
  ;; Include reference-release-heap.wat here.
  ;; The LF3 delivery contract with LF4's individually initialized slots.
  ;; A zero-byte delivery carries only the two operations and the ticket.
  (global $settled (mut i32) (i32.const 0))
  (table 5 funcref)
  (elem (i32.const 1) func $count $close-full $zero $close-empty)

  (func $open-connection (param $id i32) (param $n i32) (result i32)
    (local $full i32) (local $empty i32)
    (if (result i32) (local.get $n)
      (then
        (i32.store (local.tee $full (call $owned-alloc (i32.const 16)))
                   (i32.const 1))
        (i32.store offset=4 (local.get $full) (i32.const 2))
        (i32.store offset=8 (local.get $full) (local.get $id))
        (i32.store offset=12 (local.get $full) (local.get $n))
        (local.get $full))
      (else
        (i32.store (local.tee $empty (call $owned-alloc (i32.const 12)))
                   (i32.const 3))
        (i32.store offset=4 (local.get $empty) (i32.const 4))
        (i32.store offset=8 (local.get $empty) (local.get $id))
        (local.get $empty))))

  (func $received (param $c i32) (result i32)
    (call_indirect (param i32) (result i32)
      (local.get $c) (i32.load (local.get $c))))
  (func $finish! (param $c i32)
    (call_indirect (param i32)
      (local.get $c) (i32.load offset=4 (local.get $c))))

  (func $count (param $c i32) (result i32)
    (i32.load offset=12 (local.get $c)))
  (func $close-full (param $c i32)
    (global.set $settled
      (i32.add (i32.load offset=8 (local.get $c)) (global.get $settled)))
    (call $owned-free! (local.get $c) (i32.const 16)))
  (func $zero (param $c i32) (result i32)
    (i32.const 0))
  (func $close-empty (param $c i32)
    (global.set $settled
      (i32.add (i32.load offset=8 (local.get $c)) (global.get $settled)))
    (call $owned-free! (local.get $c) (i32.const 12)))

  ;; Keep the same two client bodies for all three libraries.
  (func $deliver (param $id i32) (param $n i32) (result i32)
    (local $c i32)
    (call $received
      (local.tee $c (call $open-connection (local.get $id) (local.get $n))))
    (call $finish! (local.get $c)))
  (func $report (result i32) (global.get $settled))
  (export "deliver" (func $deliver))
  (export "report" (func $report)))
