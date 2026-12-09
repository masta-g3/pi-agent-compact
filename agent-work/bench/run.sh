#!/usr/bin/env bash
# Usage: ./run.sh <B|D> <base|plugin> <name> [reserveTokens]
# Starts one interactive Pi session in tmux session ac-<name>, on a fresh copy of the task.
# Scaled-down limits make compaction run mid-task. Baseline runs used 955000–966000.
set -euo pipefail
cd "$(dirname "$0")"
task=$1 mode=$2 name=$3 reserve=${4:-955000}
dir=runs/$name
rm -rf "$dir" && mkdir -p "$dir/sessions"
cp -R "templates/$task" "$dir/repo" && mv "$dir/repo/TASK.txt" "$dir/"
mkdir -p "$dir/repo/.pi"
echo "{\"compaction\":{\"modelOverrides\":{\"claude-code/claude-opus-5-5\":{\"reserveTokens\":$reserve}}}}" > "$dir/repo/.pi/settings.json"
(cd "$dir/repo" && git init -q && printf ".spec.txt\n.spec-used\n" > .git/info/exclude && git add -A && git -c user.email=b@b -c user.name=bench commit -qm base)
ext=(-e "$HOME/.pi/agent/git/github.com/earendil-works/pi-claude-code")
[[ $mode == plugin ]] && ext+=(-e "$(cd ../.. && pwd)/src/index.ts")
tmux new-session -d -s "ac-$name" -x 220 -y 50 -c "$PWD/$dir/repo" \
  "pi --approve --no-extensions ${ext[*]} --model claude-code/claude-opus-5-5 --session-dir $PWD/$dir/sessions"
sleep 10
tmux send-keys -t "ac-$name" "$(tr '\n' ' ' < "$dir/TASK.txt")" Enter
echo "started ac-$name; when it is idle: ./grade.sh $name && node metrics.js $name && node summaries.js $name"
