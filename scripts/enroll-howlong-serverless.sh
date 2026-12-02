#!/usr/bin/env bash
set -euo pipefail
umask 077
export AWS_REGION=us-west-2
envname=${1:?dev or production}
[[ $envname == dev || $envname == production ]]
[[ $(aws sts get-caller-identity --query Account --output text) == 062008221187 ]]
name=howlong/serverless/$envname/node
work=$(mktemp -d "${XDG_RUNTIME_DIR:?}/howlong-enroll.XXXXXXXX")
daemon=
cleanup() {
  if [[ -n $daemon ]]; then kill "$daemon" 2>/dev/null || true; wait "$daemon" || true; fi
  find "$work" -depth -delete
}
trap cleanup EXIT
if aws secretsmanager describe-secret --secret-id "$name" >/dev/null 2>"$work/error"; then exit 0; fi
grep -q ResourceNotFoundException "$work/error"
tailscaled --tun=userspace-networking --port=0 --no-logs-no-support --encrypt-state=false --statedir="$work" --socket="$work/socket" >"$work/daemon.log" 2>&1 &
daemon=$!
for _ in {1..50}; do [[ -S $work/socket ]] && break; sleep .2; done
tailscale --socket="$work/socket" up --hostname="howlong-fn-$envname" --accept-dns=false --accept-routes=false
tailscale --socket="$work/socket" status --json | jq -e --arg host "howlong-fn-$envname.tailbea63b.ts.net." '.Self.DNSName==$host and .BackendState=="Running"' >/dev/null
kill "$daemon"; wait "$daemon" || true; daemon=
jq -Rs '{"tailscaled.state":@base64}' "$work/tailscaled.state" | aws secretsmanager create-secret --name "$name" --secret-string file:///dev/stdin --query Name --output text
