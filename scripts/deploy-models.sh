#!/usr/bin/env bash
# Deploy models.robertboscacci.com: shows the plan, asks, applies it, then runs the first update.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
export AWS_REGION=us-east-1
[[ -z $(git status --porcelain) ]] || { echo 'Commit your changes first.' >&2; exit 1; }
[[ $(aws sts get-caller-identity --query Account --output text) == 062008221187 ]] || { echo 'Wrong AWS account.' >&2; exit 1; }
tf=$(command -v tofu) || { echo 'OpenTofu (tofu) is required.' >&2; exit 1; }
node --test tests/models.test.mjs
work=$(mktemp -d)
trap 'find "$work" -depth -delete' EXIT
python3 - "$work/updater.zip" <<'PY'
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
with ZipFile(sys.argv[1], 'w') as z:
    for name in ('lambda.mjs', 'leaderboard.mjs'):
        info = ZipInfo(name)
        info.compress_type, info.external_attr = ZIP_DEFLATED, 0o100644 << 16
        z.writestr(info, open(f'services/models/{name}', 'rb').read())
PY
export TF_DATA_DIR="$work/tofu"
"$tf" -chdir=infra/models init -input=false -lockfile=readonly >/dev/null
"$tf" -chdir=infra/models plan -input=false -var="package=$work/updater.zip" -out="$work/plan"
read -rp 'Apply this plan? Type yes: ' answer
[[ $answer == yes ]] || exit 1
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
