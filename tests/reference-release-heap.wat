  ;; Shared WAT fragment for the independent release references.
  ;; Free list starts with one 64 KiB block at 32. Sentinel at 16.
  ;; The length word in the sentinel distinguishes fresh from empty.
  (memory (export "memory") 2)
  (func $owned-reset!
    (local $first i32)
    (i32.store (local.tee $first (i32.const 32)) (i32.const 65536))
    (i32.store offset=4 (local.get $first) (i32.const 0))
    (i32.store offset=4 (i32.const 16) (local.get $first))
    (i32.store (i32.const 16) (i32.const 1)))

  ;; Take the high end of the first block with enough room. An exact
  ;; fit removes that block from the free list.
  (func $owned-alloc (param $size i32) (result i32)
    (local $need i32) (local $prev i32) (local $b i32) (local $left i32)
    (if (i32.or (i32.eqz (local.get $size))
                (i32.gt_u (local.get $size) (i32.const 65536)))
      (then (unreachable)))
    (if (i32.eqz (i32.load (i32.const 16))) (then (call $owned-reset!)))
    (local.set $need
      (i32.and (i32.add (local.get $size) (i32.const 7)) (i32.const -8)))
    (local.set $b
      (i32.load offset=4 (local.tee $prev (i32.const 16))))
    (loop $scan
      (if (local.get $b)
        (then
          (if (i32.ge_u (i32.load (local.get $b)) (local.get $need))
            (then
              (if (local.tee $left
                    (i32.sub (i32.load (local.get $b)) (local.get $need)))
                (then (i32.store (local.get $b) (local.get $left)))
                (else (i32.store offset=4 (local.get $prev)
                        (i32.load offset=4 (local.get $b)))))
              (return (i32.add (local.get $b) (local.get $left)))))
          (local.set $b
            (i32.load offset=4 (local.tee $prev (local.get $b))))
          (br $scan))))
    (unreachable))

  ;; Find the sorted insertion point. Merge either adjacent gap.
  (func $owned-free! (param $p i32) (param $size i32)
    (local $prev i32) (local $n i32) (local $cursor i32)
    (local $next i32) (local $b i32)
    (local.set $b (local.get $p))
    (local.set $prev (i32.const 16))
    (local.set $n
      (i32.and (i32.add (local.get $size) (i32.const 7)) (i32.const -8)))
    (local.set $cursor (i32.load offset=4 (local.get $prev)))
    (block $found
      (loop $scan
        (if (local.get $cursor)
          (then
            (br_if $found (i32.gt_u (local.get $cursor) (local.get $p)))
            (local.set $cursor
              (i32.load offset=4 (local.tee $prev (local.get $cursor))))
            (br $scan)))))
    (if (if (result i32) (i32.ne (local.get $prev) (i32.const 16))
          (then (i32.eq
                  (i32.add (local.get $prev) (i32.load (local.get $prev)))
                  (local.get $p)))
          (else (i32.const 0)))
      (then
        (local.set $n (i32.add (local.get $n) (i32.load (local.get $prev))))
        (local.set $b (local.get $prev)))
      (else
        (i32.store offset=4 (local.get $b)
                            (i32.load offset=4 (local.get $prev)))
        (i32.store offset=4 (local.get $prev) (local.get $b))))
    (if (local.tee $next (i32.load offset=4 (local.get $b)))
      (then
        (if (i32.eq (i32.add (local.get $b) (local.get $n)) (local.get $next))
          (then
            (local.set $n
              (i32.add (local.get $n) (i32.load (local.get $next))))
            (i32.store offset=4 (local.get $b)
                                (i32.load offset=4 (local.get $next)))))))
    (i32.store (local.get $b) (local.get $n)))
