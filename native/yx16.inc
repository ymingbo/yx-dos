; YX16 v1. Shared RAM is visible across program bank changes.
SYS = $6434
IO = $e000
NAME = $e200
COUNT = $e210
POS = $e212
SIZE = $e216
COL = $e21a
ROW = $e21b
TAIL = $e21c
HEIGHT = $e21d
ARGS = $e280
PUT = 0
KEY = 1
LOCATE = 2
CURSOR = 3
REDRAW = 4
OPEN = 5
SEEK = 6
READ = 7
CREATE = 8
WRITE = 9
CLOSE = 10
ABORT = 11
.macro call service
    lda #service
    jsr SYS
.endmacro
