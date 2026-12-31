#!/usr/bin/env bash
# Deploy the model leaderboard, then run its updater once.
#   scripts/deploy-models.sh dev         models-dev.robertboscacci.com, from a commit on main
#   scripts/deploy-models.sh production models/vX.Y.Z  models.robertboscacci.com, from the approved release
set -euo pipefail
environment=${1:-}
[[ ($environment == dev && $# == 1) || ($environment == production && $# == 2) ]] || { echo 'Usage: scripts/deploy-models.sh dev | production models/vX.Y.Z' >&2; exit 2; }
umask 077
cd "$(dirname "$0")/.."
export AWS_REGION=us-east-1
[[ -z $(git status --porcelain) ]] || { echo 'Commit your changes first.' >&2; exit 1; }
case "$(git remote get-url origin)" in
  git@github.com:boscacci/robertboscacci.com.git|https://github.com/boscacci/robertboscacci.com|https://github.com/boscacci/robertboscacci.com.git) ;;
  *) echo 'Wrong repository.' >&2; exit 1 ;;
esac
git fetch -q origin main
git merge-base --is-ancestor HEAD origin/main || { echo 'Merge this commit into main first.' >&2; exit 1; }
[[ $(aws sts get-caller-identity --query Account --output text) == 062008221187 ]] || { echo 'Wrong AWS account.' >&2; exit 1; }
tf=$(command -v tofu) || { echo 'OpenTofu (tofu) is required.' >&2; exit 1; }
work=$(mktemp -d)
trap 'find "$work" -depth -delete' EXIT
if [[ $environment == dev ]]; then
  python3 - "$work/updater.zip" <<'PY'
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
with ZipFile(sys.argv[1], 'w') as z:
    for name in ('lambda.mjs', 'leaderboard.mjs'):
        info = ZipInfo(name)
        info.compress_type, info.external_attr = ZIP_DEFLATED, 0o100644 << 16
        z.writestr(info, open(f'services/models/{name}', 'rb').read())
PY
else
  tag=$2
  [[ $tag =~ ^models/v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$ ]] || { echo 'Expected a models/vX.Y.Z release tag.' >&2; exit 1; }
  ref=refs/tags/$tag
  git fetch -q origin "$ref:$ref"
  [[ $(git cat-file -t "$ref") == tag ]] || { echo 'Production needs an annotated release tag.' >&2; exit 1; }
  commit=$(git rev-parse "$ref^{commit}")
  git merge-base --is-ancestor "$commit" origin/main || { echo 'Release commit must be on main.' >&2; exit 1; }
  record_sha=$(git for-each-ref --format='%(contents)' "$ref" | sed -n 's/^Release record SHA-256: //p')
  repo=boscacci/robertboscacci.com
  [[ $(gh release view "$tag" --repo "$repo" --json isDraft --jq .isDraft) == false ]] || { echo 'Publish the approved release before deploying.' >&2; exit 1; }
  gh release download "$tag" --repo "$repo" --pattern release.json --pattern updater.zip --dir "$work"
  node scripts/models-release.mjs "$tag" "$commit" "$record_sha" "$work"
  built=$(openssl dgst -sha256 -binary "$work/updater.zip" | base64)
  [[ $(aws lambda get-function-configuration --function-name models-leaderboard-dev-updater --query CodeSha256 --output text) == "$built" ]] || { echo 'Dev is running a different updater. Deploy this commit to dev first.' >&2; exit 1; }
  mkdir "$work/source"
  git archive "$commit" infra/models services/models tests/models.test.mjs scripts/deploy-models.sh | tar -xf - -C "$work/source"
  cd "$work/source"
  for file in index.html app.mjs style.css icon.svg icon.png; do
    curl -fsS --max-time 20 "https://models-dev.robertboscacci.com/$file" | cmp -s - "services/models/site/$file" || { echo "Dev is serving a different $file. Deploy this commit to dev first." >&2; exit 1; }
  done
fi
node --test tests/models.test.mjs
export TF_DATA_DIR="$work/tofu"
"$tf" -chdir=infra/models init -input=false -lockfile=readonly -backend-config="key=models/$environment.tfstate" >/dev/null
"$tf" -chdir=infra/models test -no-color
"$tf" -chdir=infra/models plan -input=false -var="environment=$environment" -var="package=$work/updater.zip" -out="$work/plan"
if [[ $environment == production ]]; then
  if ! "$tf" -chdir=infra/models show -json "$work/plan" | jq -e 'all(.resource_changes[]?; (.change.actions | index("delete")) == null)' >/dev/null; then
    echo 'Production plan includes a deletion or could not be verified.' >&2
    exit 1
  fi
fi
"$tf" -chdir=infra/models apply -input=false "$work/plan"
aws lambda invoke --function-name "$("$tf" -chdir=infra/models output -raw function)" --cli-read-timeout 100 "$work/result" >"$work/status"
if grep -q FunctionError "$work/status"; then cat "$work/result" >&2; exit 1; fi
cat "$work/result"; echo
# The page and its data can change shape together, so drop cached copies of both.
aws cloudfront create-invalidation --distribution-id "$("$tf" -chdir=infra/models output -raw distribution)" --paths '/*' --query Invalidation.Status --output text
url=$("$tf" -chdir=infra/models output -raw url)
for _ in {1..20}; do
  if curl -fsS --max-time 10 "$url/data.json" 2>/dev/null | grep -q '"checkedAt"'; then echo "Live: $url"; exit; fi
  sleep 15
done
echo "Deployed, but $url is not answering yet. DNS can take a few more minutes." >&2
exit 1
