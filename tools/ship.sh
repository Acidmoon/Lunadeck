#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
config=${LUNADECK_HOME:-$HOME/.config/lunadeck}
hook="$config/private/deploy"
export ANDROID_BUILD_TOOLS=${ANDROID_BUILD_TOOLS:-$config/tools/android-16}
export LUNADECK_KEYS=${LUNADECK_KEYS:-$config/private}
[[ $(git branch --show-current) == main ]] || { echo 'Run on main' >&2; exit 1; }
[[ -x $hook && -x $ANDROID_BUILD_TOOLS/apksigner && -s $LUNADECK_KEYS/hotupdate.pub ]]
gh auth status >/dev/null
git diff --quiet || { echo 'Review and stage tracked edits first' >&2; exit 1; }
day=$(TZ=Asia/Shanghai date +%y.%m.%d)
tags=$(gh api --paginate 'repos/{owner}/{repo}/tags?per_page=100' --jq '.[].name')
if [[ ${1:-} != --resume ]]; then
  [[ $# = 1 && -n $1 ]] || { echo 'Use tools/ship.sh "commit message" or tools/ship.sh --resume'; exit 2; }
  git diff --cached --quiet && { echo 'Nothing staged'; exit 1; }
  last=$(awk -F. -v day="$day" '$1"."$2"."$3==day && $4+0>max{max=$4+0} END{print max+0}' <<<"$tags")
  (( last < 999 ))
  printf '%s.%d\n' "$day" "$((last+1))" >VERSION
  git add VERSION
  git diff --cached --check
  if git grep --cached -IlE -- '-----BEGIN ([A-Z ]+ )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{32,}' -- . ':!tools/ship.sh';then
    echo 'Check these staged files for private material' >&2
    exit 1
  fi
  npm run check
  npm run build
  npm test
  git commit -m "$1"
else
  git diff --cached --quiet
fi
version=$(tr -d '\n\r' <VERSION)
[[ $version =~ ^[0-9]{2}\.[0-9]{2}\.[0-9]{2}\.[1-9][0-9]{0,2}$ ]]
[[ $version == "$day".* ]] || { echo 'VERSION does not match the release date';exit 1; }
if grep -Fxq "$version" <<<"$tags";then echo 'Tag already exists';exit 1;fi
sha=$(git rev-parse HEAD)
git -c credential.helper= -c 'credential.helper=!gh auth git-credential' push origin main
run=''
for n in {1..20};do
  run=$(gh run list --workflow build.yml --branch main --commit "$sha" --limit 1 --json databaseId -q '.[0].databaseId')
  [[ $run =~ ^[0-9]+$ ]] && break
  sleep 3
done
[[ $run =~ ^[0-9]+$ ]]
gh run watch "$run" --interval 15 --exit-status
[[ $(gh run view "$run" --json headSha,conclusion --jq '.headSha+" "+.conclusion') == "$sha success" ]]
dir="$config/release/$run"
mkdir -p "$dir"
gh run download "$run" --name lunadeck --dir "$dir"
tools/sign.sh "$dir"
[[ $(gh api 'repos/{owner}/{repo}/commits/main' --jq .sha) == "$sha" ]]
"$hook" "$dir" "$version" "$sha"
(cd "$dir" && sha256sum -c SHA256SUMS)
notes=(--generate-notes)
if [[ -s releases/$version.md ]]; then notes=(--notes-file "releases/$version.md"); fi
gh release create "$version" --target "$sha" --title "Lunadeck $version" "${notes[@]}" \
  "$dir/Lunadeck-$version.apk" "$dir/server.tar.gz" "$dir/web.zip" "$dir/update.json" "$dir/SHA256SUMS"
