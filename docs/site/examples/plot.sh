set -eu
export PATH="$PWD/node_modules/.bin:$PATH"
synvista convert --query-bed query.bed --subject-bed subject.bed \
  --seed seed.anchors --out blocks.json
synvista render parallel blocks.json --width 900 --height 360 --out blocks.svg
