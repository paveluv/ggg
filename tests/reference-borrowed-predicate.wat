(module
  ;; Count matches in [0, n) in descending order. n is unsigned.
  ;; A nonzero flag selects signed >, zero selects signed <.
  ;; The walker gets only an address and count. The caller owns
  ;; the frame and must restore an arbitrary incoming cursor.
  (memory (export "memory") 2)
  (global $used (mut i32) (i32.const 0))
  (table 3 funcref)
  (elem (i32.const 1) func $above $below)

  ;; Same shared, eight-byte aligned arena as the point example.
  (func $reserve (param $size i32) (result i32)
    (local $at i32)
    (local.set $at (global.get $used))
    (if (i32.gt_u (local.get $size)
                  (i32.sub (i32.const 65536) (local.get $at)))
      (then (unreachable)))
    (global.set $used
      (i32.and (i32.add (i32.add (local.get $at) (local.get $size))
                        (i32.const 7))
               (i32.const -8)))
    (i32.add (i32.const 16) (local.get $at)))

  (func $above (param $x i32) (param $p i32) (result i32)
    (i32.gt_s (local.get $x) (i32.load offset=4 (local.get $p))))
  (func $below (param $x i32) (param $p i32) (result i32)
    (i32.lt_s (local.get $x) (i32.load offset=4 (local.get $p))))

  (func $walk (param $p i32) (param $n i32) (result i32)
    (local $test i32) (local $hits i32)
    (local.set $test (i32.load (local.get $p)))
    (if (local.get $n)
      (then
        (loop $more
          (local.set $hits (i32.add (local.get $hits)
            (call_indirect (param i32) (param i32) (result i32)
              (local.tee $n (i32.sub (local.get $n) (i32.const 1)))
              (local.get $p) (local.get $test))))
          (br_if $more (local.get $n)))))
    (local.get $hits))

  (func $run (param $flag i32) (param $limit i32) (param $n i32)
    (result i32) (local $saved i32) (local $p i32)
    (local.set $saved (global.get $used))
    (i32.store (local.tee $p (call $reserve (i32.const 8)))
      (select (i32.const 1) (i32.const 2) (local.get $flag)))
    (i32.store offset=4 (local.get $p) (local.get $limit))
    (call $walk (local.get $p) (local.get $n))
    (global.set $used (local.get $saved)))
  (export "run" (func $run)))
