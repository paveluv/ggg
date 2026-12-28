(module
  ;; Include reference-release-heap.wat here.
  ;; Receipt at 16, heap sentinel at 32, first block at 48.
  (table 3 funcref)
  (elem (i32.const 1) func $cancel! $complete!)

  (func $ack! (param $ticket i32) (param $n i32)
    (i32.store (i32.const 16)
      (i32.add (i32.mul (i32.const 31) (i32.load (i32.const 16)))
               (i32.add (local.get $ticket) (local.get $n)))))

  ;; Each implementation knows its own extent. Only one needs a count.
  (func $cancel! (param $p i32)
    (call $ack! (i32.load offset=4 (local.get $p)) (i32.const 0))
    (call $owned-free! (local.get $p) (i32.const 8)))
  (func $complete! (param $p i32)
    (call $ack! (i32.load offset=4 (local.get $p))
                (i32.load offset=8 (local.get $p)))
    (call $owned-free! (local.get $p) (i32.const 12)))

  ;; The first word holds the existing operation. No other metadata.
  (func $finish! (param $p i32)
    (call_indirect (param i32) (local.get $p) (i32.load (local.get $p))))

  (func $cancel (param $id i32)
    (local $p i32)
    (i32.store (local.tee $p (call $owned-alloc (i32.const 8))) (i32.const 1))
    (i32.store offset=4 (local.get $p) (local.get $id))
    (call $finish! (local.get $p)))

  (func $complete (param $id i32) (param $n i32)
    (local $p i32)
    (i32.store (local.tee $p (call $owned-alloc (i32.const 12))) (i32.const 2))
    (i32.store offset=4 (local.get $p) (local.get $id))
    (i32.store offset=8 (local.get $p) (local.get $n))
    (call $finish! (local.get $p)))

  (func $report (result i32) (i32.load (i32.const 16)))
  (export "cancel" (func $cancel))
  (export "complete" (func $complete))
  (export "report" (func $report)))
