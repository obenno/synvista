set -eu
export PATH="$PWD/node_modules/.bin:$PATH"
synvista validate - < comparison.json
synvista summarize comparison.json
synvista render parallel comparison.json --width 900 --height 360 \
  --selected-block syn-block-reverse --out figure.svg
