#!/bin/sh
set -eu
cd "$(dirname "$0")"
version=$(cat VERSION)
work=$(cat WORK_VERSION)
name=YX-DOS-v$version
case "${1:-test}" in
  test) name=$name-test-$work; mode=dev; disk=out/dev.img ;;
  release) mode=verify; disk=out/YX-DOS-w355.img ;;
  *) echo 'usage: sh package.sh [test|release]' >&2; exit 2 ;;
esac
: "${YX_RUNTIME:?Set YX_RUNTIME to the local emulator runtime directory}"
sh rebuild.sh "$mode"
cp "$disk" "out/$name.img"
python3 cartridge/build.py --cc65 "$CC65_ROOT" --bios "$YX_RUNTIME/yuxing_v9.2-f.bin" --img "out/$name.img" --output "out/$name.nes"
sha256sum "out/$name.img" "out/$name.nes"
python3 - "$name" "$version" <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import sys
name, version = sys.argv[1:]
notes = Path('使用说明.txt').read_text(encoding='utf-8').replace('v' + version, name[len('YX-DOS-'):])
with ZipFile(Path('out', name + '.zip'), 'w', compression=ZIP_DEFLATED) as z:
    for suffix in ('.img', '.nes'):
        z.write(Path('out', name + suffix), name + suffix)
    z.writestr('使用说明.txt', notes)
PY
