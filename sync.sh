#!/bin/bash
# Copies the shared GMAT code and question packs from the Chrome extension (../locked-blocker),
# so the phone app and the extension ask the same questions and grade them the same way.
set -e
cd "$(dirname "$0")"
SRC=../locked-blocker
cp "$SRC/coach-engine.js" "$SRC/exam-ui.js" "$SRC/exam.css" "$SRC/coach-page.js" "$SRC/gmat.css" .
rm -rf questions
cp -R "$SRC/questions" questions
echo "Synced from $SRC"
