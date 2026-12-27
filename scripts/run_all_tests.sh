#!/usr/bin/env bash
# Full local verification suite (no live Firebase access — mock only).
set -e
cd "$(dirname "$0")/.."
export PATH="/workspace/.local/nodejs/node-v20.18.1-linux-x64/bin:$PATH"
echo "== 1/8 node --check =="
for f in js/*.js admin/*.js scripts/*.js; do node --check "$f"; done
echo "   syntax OK"
echo "== 2/8 rules hash =="
node scripts/check_rules_hash.js
echo "== 3/8 RTDB rules tests =="
node scripts/check_rules.js | tail -3
echo "== 4/8 balance =="
node scripts/verify_balance.js | tail -4
echo "== 5/8 i18n / admin English / html ids / wave2 features =="
node scripts/check_i18n.js
node scripts/check_no_hangul_admin.js
node scripts/check_html_ids.js
node scripts/check_wave2_features.js
echo "== 6/8 rules grammar review =="
node scripts/review_rules_grammar.js | tail -2
echo "== 7/8 ui_smoke (Playwright, local mock) =="
python3 scripts/ui_smoke.py --json-out /workspace/scratch/_ui_smoke_final.json
echo "== 8/8 done =="
