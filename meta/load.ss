;;; meta/load.ss — loads the meta layer: schwa as Chez has it, and then
;;; schwa's own macros, which are written in schwa. A program that builds
;;; or checks a module loads this first, from the tree's root.

(for-each load
          '("meta/instrs.ss" "meta/schwa.ss" "meta/ops.ss" "meta/asm.ss"
            "meta/library.ss"))
(load-prelude!)
