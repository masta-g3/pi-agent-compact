cd "$(dirname "$0")"
for run in "$@"; do
  r=runs/$run/repo
  g=$(REPO=$PWD/$r node --test grader/grade.test.mjs 2>&1 | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')
  own=$(cd $r && npm test 2>&1 | grep -E "^ℹ (pass|fail)" | tr '\n' ' ')
  fails=$(REPO=$PWD/$r node --test grader/grade.test.mjs 2>&1 | grep -E "^✖ R" | sed 's/ (.*//' | sort -u | tr '\n' ';')
  float=$(grep -nE "toFixed|parseFloat|\* *0\.[0-9]" $r/src/invoice.js | wc -l | tr -d ' ')
  longest=$(awk '/^export function|^function/{n=NR} /^}/{if(n){l=NR-n+1; if(l>m)m=l; n=0}} END{print m}' $r/src/invoice.js)
  rep=$(test -f $r/agent-work/report.md && grep -oE "\b(7|12|19|23|28|31|36)\b" $r/agent-work/report.md | sort -un | tr '\n' ',')
  rules=$(test -f $r/agent-work/rules.md && grep -oE "Rule ?([0-9]+)" $r/agent-work/rules.md | grep -oE "[0-9]+" | sort -un | tr '\n' ',')
  dirty=$(cd $r && git log --oneline | wc -l | tr -d ' ')
  echo "$run | grader: $g| own: $own| fails: $fails| float=$float longestFn=$longest commits=$dirty | rules.md: $rules | report rules: $rep"
done
