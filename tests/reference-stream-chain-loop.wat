(module
  ;; Include reference-release-heap.wat here.
  ;; Build bottom up in a loop. Turn and finish are still recursive.
  ;; Dispatch at each call site. The contract is reference-stream-chain.wat.
  ;; Receipt at 16, heap sentinel at 32, first block at 48.
  ;; Slots 1, 2 belong to a leaf and 3, 4 to a layer.

  (table 5 funcref)
  (elem (i32.const 1) func $leaf-turn $leaf-finish $layer-turn $layer-finish)

  (func $leaf-turn (param i32) (result i32)
    (i32.const 1))

  (func $leaf-finish (param $self i32)
    (i32.store (i32.const 16)
      (i32.add (i32.mul (i32.load (i32.const 16)) (i32.const 10))
               (i32.load offset=8 (local.get $self))))
    (call $owned-free! (local.get $self) (i32.const 12)))

  (func $layer-turn (param $self i32) (result i32)
    (i32.add
      (call_indirect (param i32) (result i32)
        (local.tee $self (i32.load offset=12 (local.get $self)))
        (i32.load (local.get $self)))
      (i32.const 1)))

  (func $layer-finish (param $self i32)
    (local $child i32)
    (i32.store (i32.const 16)
      (i32.add (i32.mul (i32.load (i32.const 16)) (i32.const 10))
               (i32.load offset=8 (local.get $self))))
    (call_indirect (param i32)
      (local.tee $child (i32.load offset=12 (local.get $self)))
      (i32.load offset=4 (local.get $child)))
    (i32.store (i32.const 16)
      (i32.add (i32.mul (i32.load (i32.const 16)) (i32.const 10))
               (i32.load offset=8 (local.get $self))))
    (call $owned-free! (local.get $self) (i32.const 16)))

  (func $run (param $n i32) (result i32)
    (local $root i32) (local $ticket i32) (local $temp i32)
    ;; Unsigned n - 1 counts the layers for every valid depth.
    (if (i32.ge_u (local.tee $temp (i32.sub (local.get $n) (i32.const 1)))
                  (i32.const 4096))
      (then (return (i32.const 0))))
    (i32.store (i32.const 16) (i32.const 0))
    ;; Pack turn (low word) and finish (high word) into one aligned store.
    (i64.store (local.tee $root (call $owned-alloc (i32.const 12)))
               (i64.const 8589934593))
    (i32.store offset=8 (local.get $root) (local.tee $ticket (i32.const 1)))
    (if (local.get $temp)
      (then
        (loop $wrap
          (i32.store offset=12
            (local.tee $temp (call $owned-alloc (i32.const 16)))
            (local.get $root))
          (i64.store (local.tee $root (local.get $temp))
                     (i64.const 17179869187))
          (i32.store offset=8 (local.get $root)
            (local.tee $ticket (i32.add (local.get $ticket) (i32.const 1))))
          (br_if $wrap (i32.ne (local.get $ticket) (local.get $n))))))
    ;; Keep the result on the operand stack across the consuming call.
    (call_indirect (param i32) (result i32)
      (local.get $root) (i32.load (local.get $root)))
    (call_indirect (param i32)
      (local.get $root) (i32.load offset=4 (local.get $root))))

  (func $report (result i32)
    (i32.load (i32.const 16)))

  (export "run" (func $run))
  (export "report" (func $report)))
