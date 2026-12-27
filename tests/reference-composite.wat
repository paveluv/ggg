(module
  (memory (export "memory") 1)
  ;; Stub the three heap procedures and the constructor to fix the
  ;; index of shift. The harness supplies a segment with one or two ends.
  (func $reset)
  (func $alloc (param i32) (result i32) (unreachable))
  (func $free (param i32 i32))
  (func $make (param i32 i32 i32) (result i32) (unreachable))

  (func $shift (param $p i32) (param $by i32)
    (i32.store (local.get $p)
      (i32.add (i32.load (local.get $p)) (local.get $by))))

  (func $translate (param $s i32) (param $by i32)
    (local $p i32)
    (call $shift (i32.load (local.get $s)) (local.get $by))
    (if (local.tee $p (i32.load offset=4 (local.get $s)))
      (then (call $shift (local.get $p) (local.get $by)))))

  (func $last (param $s i32) (result i32)
    (local $p i32)
    (if (result i32) (local.tee $p (i32.load offset=4 (local.get $s)))
      (then (i32.load (local.get $p)))
      (else (i32.load (i32.load (local.get $s))))))

  ;; A computed owner is evaluated once. The second child is optional.
  ;; Release in reverse declaration order, using the original sizes.
  (func $dispose (param $x i32) (param $n i32) (param $bounded i32)
    (local $s i32) (local $end i32)
    (if (local.tee $end
          (i32.load offset=4
            (local.tee $s
              (call $make (local.get $x) (local.get $n) (local.get $bounded)))))
      (then (call $free (local.get $end) (i32.const 4))))
    (call $free (i32.load (local.get $s)) (i32.const 4))
    (call $free (local.get $s) (i32.const 8)))

  (export "translate" (func $translate))
  (export "last" (func $last)))
