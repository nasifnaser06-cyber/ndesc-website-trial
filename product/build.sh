#!/bin/sh
# Joins the four parts into the one file an organiser pastes.
cd "$(dirname "$0")" || exit 1
{ echo '/** Event registration. Paste this whole file into Extensions > Apps Script, save, then run setup. Made by product/build.sh: edit product/script instead. */'; echo
  for f in Config Main Rules Qr; do cat "script/$f.gs"; echo; done; } > Registration.gs
