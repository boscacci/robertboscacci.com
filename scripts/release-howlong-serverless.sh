#!/usr/bin/env bash
# Stage the immutable package, reconcile & cut over DNS, then verify from the canonical host.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
export AWS_REGION=us-west-2
envname=${1:?dev or production}
phase=${2:-deploy}
approval=${3:-}
[[ $envname == dev || $envname == production ]]
[[ $phase == deploy || $phase == stage ]]
[[ -z $(git status --porcelain) && $(git remote get-url origin) == git@github.com:boscacci/robertboscacci.com.git ]]
account=062008221187
[[ $(aws sts get-caller-identity --query Account --output text) == "$account" ]]
commit=$(git rev-parse HEAD)
git merge-base --is-ancestor "$commit" origin/main
source=robertboscacci-howlong-archive-dev-$account
bucket=robertboscacci-howlong-archive-$envname-$account
state=${XDG_DATA_HOME:-$HOME/.local/share}/howlong/serverless
mkdir -p "$state"
exec 9>"$state/$envname.lock"
flock -n 9
work=$(mktemp -d "${XDG_RUNTIME_DIR:?}/howlong-release.XXXXXXXX")
trap 'find "$work" -depth -delete' EXIT
host=howlong-dev.robertboscacci.com
if [[ $envname == production ]]; then
  host=howlong.robertboscacci.com
  tag=$(jq -er '.releaseTag|select(test("^howlong/v[0-9]+\\.[0-9]+\\.[0-9]+$"))' "$approval")
  [[ $(git cat-file -t "$tag") == tag ]]
  commit=$(git rev-parse "$tag^{commit}")
  git merge-base --is-ancestor "$commit" origin/main
  git diff --quiet "$commit" HEAD -- infra/howlong-serverless services/howlong scripts
fi
key=releases/serverless/$commit/bundle.zip
aws s3api head-object --bucket "$source" --key "$key" --checksum-mode ENABLED >"$work/head"
version=$(jq -er .VersionId "$work/head")
hash=$(jq -er .ChecksumSHA256 "$work/head")
digest=sha256:$(echo "$hash"|base64 -d|od -An -tx1 | tr -d ' \n')
if [[ $envname == production ]]; then
  devdate=$(jq -er --arg c "$commit" --arg d "$digest" 'select(.commit==$c and .digest==$d)|.verifiedAt' "$state/dev.json")
  jq -ef scripts/howlong-approval.jq --arg host "$host" --arg digest "$digest" --arg commit "$commit" --arg deployed "$devdate" --arg verified "$devdate" "$approval" >/dev/null
  audit=releases/$tag/approval.json
  if ! aws s3api put-object --bucket "$bucket" --key "$audit" --if-none-match '*' --body "$approval" >/dev/null 2>"$work/err"; then
    grep -q PreconditionFailed "$work/err"
    aws s3api get-object --bucket "$bucket" --key "$audit" "$work/approval" >/dev/null
    cmp "$approval" "$work/approval"
  fi
fi
aws s3api get-object --bucket "$source" --key "$key" --version-id "$version" "$work/bundle.zip" >/dev/null
[[ $(openssl dgst -sha256 -binary "$work/bundle.zip"|base64) == "$hash" ]]
unzip -oq "$work/bundle.zip" 'services/howlong/*' -d "$work"
owner=$(tailscale whois --json "$(tailscale ip -4)" | jq -er '.UserProfile.LoginName')
export TF_DATA_DIR="$work/tofu"
tofu -chdir=infra/howlong-serverless init -lockfile=readonly -input=false -backend-config="key=howlong/serverless-$envname.tfstate" >/dev/null
tofu -chdir=infra/howlong-serverless apply -auto-approve -input=false -no-color -var="environment=$envname" -var="artifact_key=$key" -var="artifact_version=$version" -var="artifact_hash=$hash" -var="owner=$owner" -var="assets=$work/services/howlong"
domain=$(tofu -chdir=infra/howlong-serverless output -raw domain)
private=https://howlong-fn-$envname.tailbea63b.ts.net:8443
probe() {
  curl --silent --max-time 32 --connect-to "$host:443:$domain:443" -X POST -H "Origin: https://$host" "https://$host/api/wake" -o /dev/null &
  local wake=$!
  for _ in {1..18}; do
    if curl -fsS --max-time 2 "$private/healthz" 2>/dev/null | jq -e .ok >/dev/null; then wait "$wake"; return 0; fi
    sleep 1
  done
  wait "$wake" || true
  echo 'The private Lambda did not pass its owner health check.' >&2
  return 1
}
aws lambda invoke --function-name "howlong-serverless-$envname-owner" --cli-read-timeout 130 --cli-binary-format raw-in-base64-out \
  --payload '{"operation":"prepare-certificate"}' "$work/cert" | jq -e '.FunctionError==null' >/dev/null
jq -e '.prepared==true' "$work/cert" >/dev/null
probe
[[ $phase == deploy ]] || exit 0
bash scripts/migrate-howlong-serverless.sh "$envname" "$host" "$domain" "$work" "$bucket"
probe
# Rewrite the public snapshot with this release's projection before checking its shape.
aws lambda invoke --function-name "howlong-serverless-$envname-projection" --cli-read-timeout 70 "$work/projection" | jq -e '.FunctionError==null' >/dev/null
curl -fsS "https://$host/api/counter" | jq -e '.canReset==false and (keys|sort==["canReset","resetHistory","start"]) and (.resetHistory|has("past30Days")|not)' >/dev/null
jq -n --arg commit "$commit" --arg digest "$digest" --arg url "https://$host" --arg time "$(date -u +%FT%TZ)" \
  '{commit:$commit,digest:$digest,url:$url,verifiedAt:$time}' >"$work/result"
mv "$work/result" "$state/$envname.json"
