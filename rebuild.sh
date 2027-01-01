#!/bin/sh
set -eu
cd "$(dirname "$0")"
case "${1:-verify}" in verify|test|dev) ;; *) echo 'usage: sh rebuild.sh [verify|test|dev]' >&2; exit 2;; esac
: "${CC65_ROOT:?Set CC65_ROOT to the cc65 prefix containing bin and share/cc65}"
mkdir -p out
export PYTHONDONTWRITEBYTECODE=1 SOURCE_DATE_EPOCH=1798579571
if [ "${1:-verify}" = dev ]; then
  python3 native/build.py --cc65 "$CC65_ROOT" --output out/dev.img
  exit 0
fi
sha256sum --quiet -c docs/w355-native.sha256
python3 native/build.py --cc65 "$CC65_ROOT" --output out/YX-DOS-w355.img
printf '%s  %s\n' f01e49f93dc639fbde514dc38f4fd91796497a7846a5046c8276a619af7ec193 out/YX-DOS-w355.img | sha256sum -c -
if [ "${1:-verify}" = test ]; then
  : "${YX_RUNTIME:?Set YX_RUNTIME to the local test-runtime directory}"
  unset BAD
  node native/verify-w355.cjs "$YX_RUNTIME/ember_wasm.js" "$YX_RUNTIME/yuxing_v9.2-f.bin" out/YX-DOS-w355.img out/frame yuxing
fi
