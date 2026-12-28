(module
  ;; Include reference-release-heap.wat here.
  (global $settled (mut i32) (i32.const 0))

  ;; The connection holds its ticket number and byte count in two words.
  (func $open-connection (param $id i32) (param $n i32) (result i32)
    (local $c i32)
    (i32.store (local.tee $c (call $owned-alloc (i32.const 8)))
               (local.get $id))
    (i32.store offset=4 (local.get $c) (local.get $n))
    (local.get $c))
  (func $received (param $c i32) (result i32)
    (i32.load offset=4 (local.get $c)))
  (func $finish! (param $c i32)
    (global.set $settled
      (i32.add (i32.load (local.get $c)) (global.get $settled)))
    (call $owned-free! (local.get $c) (i32.const 8)))

  ;; Hold the answer below the call to finish!.
  (func $deliver (param $id i32) (param $n i32) (result i32)
    (local $c i32)
    (call $received
      (local.tee $c (call $open-connection (local.get $id) (local.get $n))))
    (call $finish! (local.get $c)))
  (func $report (result i32) (global.get $settled))
  (export "deliver" (func $deliver))
  (export "report" (func $report)))
