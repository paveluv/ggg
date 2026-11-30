;;; ggg/stack.ss — the stack's layers, bottom first. A library says which
;;; layer it is of, and imports only libraries of its own layer and of
;;; the layers below it. The host layer is sealed: only gfx and the shell
;;; may import the host's functions, so that everything above them stays
;;; the host's stranger.
;;;
;;; The layers up to the shell are ggg/ itself. A kit is a library for
;;; apps to build on (kits/), and an app or a game (apps/, games/) is of
;;; the top layer, which a library needn't name.

(layers! 'base
         'math
         '(host for gfx shell)
         'gfx
         'shell
         'kit
         'app)
