#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
[[ -z $(git status --porcelain) && $(git remote get-url origin) == git@github.com:boscacci/robertboscacci.com.git ]]
export AWS_REGION=us-west-2
account=062008221187
[[ $(aws sts get-caller-identity --query Account --output text) == "$account" ]]
commit=$(git rev-parse HEAD)
git merge-base --is-ancestor "$commit" origin/main
bucket=robertboscacci-howlong-archive-dev-$account
key=releases/serverless/$commit/bundle.zip
work=$(mktemp -d)
trap 'find "$work" -depth -delete' EXIT
npm run test:howlong
if aws s3api head-object --bucket "$bucket" --key "$key" --checksum-mode ENABLED > "$work/head" 2>"$work/error"; then
  jq -e '.VersionId and .ChecksumSHA256' "$work/head" >/dev/null
  exit
fi
grep -q '(404)' "$work/error"
version=1.104.7
curl -fsSL --retry 2 "https://pkgs.tailscale.com/stable/tailscale_${version}_amd64.tgz" -o "$work/tailscale.tgz"
(cd "$work" && echo 'e56693ff74a64f2591b7e819c280635a100aae1ddfb0ef058fcd052b7cd8d16c  tailscale.tgz' | sha256sum -c -)
tar -xzf "$work/tailscale.tgz" -C "$work" --strip-components=1 "tailscale_${version}_amd64/tailscale" "tailscale_${version}_amd64/tailscaled"
git archive "$commit" services/howlong | tar -x -C "$work"
NODE_PATH="$PWD/node_modules" ./node_modules/.bin/esbuild "$work/services/howlong/serverless/lambda.mjs" "$work/services/howlong/serverless/alerts.mjs" --bundle --platform=node --target=node22 --format=cjs --outdir="$work/compiled"
python - "$work" <<'PY'
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import sys
root = Path(sys.argv[1])
site = root / 'services/howlong'
files = [root/'tailscale', root/'tailscaled', *(root/'compiled').glob('*.js')]
files += [site/f for f in ['index.html','app.mjs','owner-window.mjs','calendar.mjs','style.css']]
with ZipFile(root/'bundle.zip','w') as z:
    for file in sorted(files):
        name = 'services/howlong/serverless/' + file.name if file.parent.name == 'compiled' else str(file.relative_to(root))
        info = ZipInfo(name)
        info.compress_type = ZIP_DEFLATED
        info.external_attr = (0o100755 if file.parent == root else 0o100644) << 16
        z.writestr(info,file.read_bytes())
PY
aws s3api put-object --bucket "$bucket" --key "$key" --body "$work/bundle.zip" --if-none-match '*' --checksum-algorithm SHA256 --query VersionId --output text
