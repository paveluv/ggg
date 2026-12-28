(module
  ;; Include reference-release-heap.wat here.
  ;; Include the connection definitions from a delivery reference here.
  ;; enclose takes an existing connection, then the parcel header length.
  ;; The caller no longer owns the connection. Only send! settles it.
  (func $enclose (param $c i32) (param $header i32) (result i32)
    (local $p i32)
    (i32.store (local.tee $p (call $owned-alloc (i32.const 8)))
               (local.get $c))
    (i32.store offset=4 (local.get $p) (local.get $header))
    (local.get $p))
  (func $total (param $p i32) (result i32)
    (i32.add (call $received (i32.load (local.get $p)))
             (i32.load offset=4 (local.get $p))))
  (func $send! (param $p i32)
    (call $finish! (i32.load (local.get $p)))
    (call $owned-free! (local.get $p) (i32.const 8)))

  ;; Keep the connection on the stack from open to enclose, and
  ;; keep the answer across cleanup. Only the parcel needs a local.
  (func $deliver (param $id i32) (param $n i32) (param $header i32)
                 (result i32)
    (local $p i32)
    (call $total
      (local.tee $p
        (call $enclose
          (call $open-connection (local.get $id) (local.get $n))
          (local.get $header))))
    (call $send! (local.get $p)))
  (func $report (result i32) (global.get $settled))
  (export "deliver" (func $deliver))
  (export "report" (func $report)))
