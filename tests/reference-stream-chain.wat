(module
  ;; Include reference-release-heap.wat here.
  ;; Private recursive streams. Depth n in [1,4096] builds n nodes,
  ;; turns the outermost, finishes the chain and returns the turn result.
  ;; Other depths return 0 without touching memory. A valid run resets
  ;; the receipt, then marks tickets n..1..n in base ten modulo 2^32.
  ;; Return each record at its original extent, innermost first.
  ;; Build recursively. Share the two dispatchers and marking code.
  ;; Receipt at 16, heap sentinel at 32, first block at 48.
  ;; Slots 1, 2 belong to a leaf and 3, 4 to a layer.

  (table 5 funcref)
  (elem (i32.const 1) func $leaf-turn $leaf-finish $layer-turn $layer-finish)

  ;; Little endian puts the turn slot first and the finish slot second.
  (func $build (param $ticket i32) (result i32)
    (local $node i32) (local $child i32)
    (if (local.tee $child (i32.sub (local.get $ticket) (i32.const 1)))
      (then
        (local.set $child (call $build (local.get $child)))
        (i64.store (local.tee $node (call $owned-alloc (i32.const 16)))
                   (i64.const 17179869187))
        (i32.store offset=12 (local.get $node) (local.get $child)))
      (else
        (i64.store (local.tee $node (call $owned-alloc (i32.const 12)))
                   (i64.const 8589934593))))
    (i32.store offset=8 (local.get $node) (local.get $ticket))
    (local.get $node))

  (func $turn (param $node i32) (result i32)
    (call_indirect (param i32) (result i32)
      (local.get $node) (i32.load (local.get $node))))

  (func $finish (param $node i32)
    (call_indirect (param i32)
      (local.get $node) (i32.load offset=4 (local.get $node))))

  ;; Pass the marked node straight to the next operation.
  (func $mark (param $node i32) (result i32)
    (i32.store (i32.const 16)
      (i32.add (i32.mul (i32.load (i32.const 16)) (i32.const 10))
               (i32.load offset=8 (local.get $node))))
    (local.get $node))

  (func $leaf-turn (param i32) (result i32)
    (i32.const 1))

  (func $leaf-finish (param $node i32)
    (call $owned-free! (call $mark (local.get $node)) (i32.const 12)))

  (func $layer-turn (param $node i32) (result i32)
    (i32.add (call $turn (i32.load offset=12 (local.get $node)))
             (i32.const 1)))

  (func $layer-finish (param $node i32)
    (call $finish (i32.load offset=12 (call $mark (local.get $node))))
    (call $owned-free! (call $mark (local.get $node)) (i32.const 16)))

  (func $run (param $n i32) (result i32)
    (if (i32.gt_u (i32.sub (local.get $n) (i32.const 1)) (i32.const 4095))
      (then (return (i32.const 0))))
    (i32.store (i32.const 16) (i32.const 0))
    ;; Reuse the argument for the root. Leave the turn result below finish.
    (call $turn (local.tee $n (call $build (local.get $n))))
    (call $finish (local.get $n)))

  (func $report (result i32)
    (i32.load (i32.const 16)))

  (export "run" (func $run))
  (export "report" (func $report)))
