(module
  ;; Include reference-release-heap.wat here.
  ;; A receipt buffer occupies the slot at 16. Sentinel at 32, heap at 48.

  ;; Receiving a ticket means settling exactly one i32 obligation.
  (func $ack! (param $t i32) (param $n i32)
    (i32.store (i32.const 16)
      (i32.add (i32.mul (i32.const 31) (i32.load (i32.const 16)))
               (i32.add (local.get $t) (local.get $n)))))

  ;; Two independent objects. The wrapper's logical extent is 4,
  ;; even though the heap rounds both allocations up to 8.
  (func $open-http (param $id i32) (param $n i32) (result i32)
    (local $c i32) (local $h i32)
    (i32.store (local.tee $c (call $owned-alloc (i32.const 8)))
               (local.get $id))
    (i32.store offset=4 (local.get $c) (local.get $n))
    (i32.store (local.tee $h (call $owned-alloc (i32.const 4)))
               (local.get $c))
    (local.get $h))

  (func $dispose! (param $c i32)
    (call $ack! (i32.load (local.get $c))
                (i32.load offset=4 (local.get $c)))
    (call $owned-free! (local.get $c) (i32.const 8)))

  (func $dispose-http! (param $h i32)
    (call $dispose! (i32.load (local.get $h)))
    (call $owned-free! (local.get $h) (i32.const 4)))

  ;; Leave the child below the two operands of the release call.
  (func $detach (param $h i32) (result i32)
    (i32.load (local.get $h))
    (call $owned-free! (local.get $h) (i32.const 4)))

  (func $cancel (param $id i32) (param $n i32)
    (call $dispose-http! (call $open-http (local.get $id) (local.get $n))))

  (func $resume (param $id i32) (param $n i32) (param $extra i32)
    (local $c i32)
    (i32.store offset=4
      (local.tee $c
        (call $detach (call $open-http (local.get $id) (local.get $n))))
      (i32.add (i32.load offset=4 (local.get $c)) (local.get $extra)))
    (call $dispose! (local.get $c)))

  (func $report (result i32) (i32.load (i32.const 16)))

  (export "cancel" (func $cancel))
  (export "resume" (func $resume))
  (export "report" (func $report)))
