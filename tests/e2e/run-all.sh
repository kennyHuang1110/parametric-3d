#!/bin/sh
# Runs every browser test against a production server on :3123
# (`npx next build && npx next start -p 3123`). Logs go to logs/, one line per
# suite is printed, exit code 1 if any suite fails. Pass suite names to run a subset.
cd "$(dirname "$0")"
mkdir -p logs shots
if ! curl -s -o /dev/null http://localhost:3123/; then echo "no server on :3123 (npx next start -p 3123)"; exit 2; fi
: > logs/e-summary.txt
ALL="smoke arcs centre constraints cube dims drop finish gifts lines m7 m8 m9 m10 meshprep numbox office robust rules section sketch studio-drag studio vars vec steps imagebody issues colors keyring sbatch printer exportgate objects sbatch2 text2 targets designs colorlogo hardware layout uiux views library palette checkwalk showcase photopocket phase8 souvenirs verdicts batch2 flame relief complexity aikey ai relief5"
bad=0
for t in ${*:-$ALL}; do
  s=$(date +%s)
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --import ../loader.mjs $t.mjs > logs/e-$t.txt 2>&1
  c=$?
  f=$(grep -c '^FAIL' logs/e-$t.txt)
  [ $c -ne 0 ] || [ $f -ne 0 ] && bad=$((bad+1))
  line="$t exit=$c $(( $(date +%s) - s ))s fails=$f"
  echo "$line"; echo "$line" >> logs/e-summary.txt
done
echo "done, $bad failing" | tee -a logs/e-summary.txt
[ $bad -eq 0 ]
