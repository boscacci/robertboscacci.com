#!/usr/bin/env bash
# Internal step of release-howlong-serverless.sh, under its environment lock and approval gate.
set -euo pipefail
envname=${1:?}; host=${2:?}; domain=${3:?}; work=${4:?}; bucket=${5:?}
[[ $envname == dev || $envname == production ]]
[[ $bucket == "robertboscacci-howlong-archive-$envname-062008221187" ]]
site=howlong-serverless-$envname-site-062008221187
gate=migration/serverless-writes.json
enabled=false
if aws s3api get-object --bucket "$bucket" --key "$gate" "$work/gate" >/dev/null 2>"$work/err"; then
  enabled=$(jq -er '.enabled|tostring' "$work/gate")
else
  grep -Eq 'NoSuchKey|\(404\)' "$work/err"
fi
if [[ $enabled != true ]]; then
  instance=$(aws ec2 describe-instances --filters Name=tag:Name,Values="howlong-cloud-$envname" Name=tag:Application,Values=howlong-cloud Name=instance-state-name,Values=running --output json |
    jq -er '[.Reservations[].Instances[].InstanceId]|select(length==1)|first')
  remote() {
    local id
    id=$(aws ssm send-command --instance-ids "$instance" --document-name AWS-RunShellScript --comment 'Reconcile the How Long SQLite migration' \
      --parameters "$(jq -nc --arg c "$1" '{commands:[$c]}')" --query Command.CommandId --output text)
    aws ssm wait command-executed --instance-id "$instance" --command-id "$id"
    aws ssm get-command-invocation --instance-id "$instance" --command-id "$id" --query StandardOutputContent --output text
  }
  fingerprint() {
    local js
    js=$( { cat scripts/howlong-migration.mjs; echo "console.log(counterFingerprint('/state/counter.sqlite'))"; } | base64 -w0)
    remote "echo '$js' | base64 -d | docker exec -i howlong-cloud node --input-type=module" | tr -d '[:space:]'
  }
  expected=$(fingerprint)
  [[ $expected =~ ^[0-9a-f]{64}$ ]]
  prefix=migration/serverless-seed/$expected
  for file in counter.json history.csv; do
    if aws s3api get-object --bucket "$bucket" --key "$prefix/$file" "$work/$file" >/dev/null 2>"$work/err"; then continue; fi
    grep -Eq 'NoSuchKey|\(404\)' "$work/err"
    path=counter
    if [[ $file == history.csv ]]; then path=reset-history.csv; fi
    curl -fsS --max-time 60 "https://howlong-$envname.tailbea63b.ts.net:8443/api/$path" -o "$work/$file"
  done
  [[ $(node scripts/howlong-serverless-seed.mjs fingerprint "$work" "$bucket" "$site") == "$expected" ]]
  for file in counter.json history.csv; do
    if ! aws s3api put-object --bucket "$bucket" --key "$prefix/$file" --body "$work/$file" --if-none-match '*' >/dev/null 2>"$work/err"; then
      grep -q PreconditionFailed "$work/err"
    fi
  done
  # Stop private ingress (including its boot service); keep the public Caddy route online.
  remote 'set -eu; systemctl disable --now howlong-cloud-tailnet.service; if tailscale serve status --json | jq -e ".TCP[\"8443\"]" >/dev/null; then tailscale serve --https=8443 off; fi; systemctl restart howlong-cloud.service' >/dev/null
  actual=$(fingerprint)
  if [[ $actual != "$expected" ]]; then
    remote 'systemctl enable --now howlong-cloud-tailnet.service' >/dev/null
    echo 'Legacy state changed during the export. The old writer was restored. Rerun migration.' >&2; exit 1
  fi
  volume=$(aws ec2 describe-volumes --filters Name=tag:Name,Values="howlong-cloud-$envname-state" Name=attachment.instance-id,Values="$instance" --query 'Volumes[?Encrypted].VolumeId' --output text)
  [[ $volume =~ ^vol-[a-f0-9]+$ ]]
  snap=$(aws ec2 describe-snapshots --owner-ids self --filters Name=volume-id,Values="$volume" Name=tag:HowLongFingerprint,Values="$expected" --query "Snapshots[?State!='error'].SnapshotId|[0]" --output text)
  if [[ $snap == None ]]; then
    snap=$(aws ec2 create-snapshot --volume-id "$volume" --description "How Long $envname serverless cutover" --tag-specifications "ResourceType=snapshot,Tags=[{Key=HowLongFingerprint,Value=$expected},{Key=Environment,Value=$envname},{Key=Application,Value=howlong-serverless}]" --query SnapshotId --output text)
  fi
  node scripts/howlong-serverless-seed.mjs seed "$work" "$bucket" "$site" "$expected"
  aws ec2 wait snapshot-completed --snapshot-ids "$snap"
fi
curl -fsS --connect-to "$host:443:$domain:443" "https://$host/api/counter" | jq -e '.canReset==false and (.start|type=="string")' >/dev/null
current_domain=$(aws route53 list-resource-record-sets --hosted-zone-id Z1BDNRWTPWQNUU |
  jq -r --arg name "$host." '.ResourceRecordSets[]|select(.Name==$name and .Type=="A")|.AliasTarget.DNSName // ""')
if [[ ${current_domain%.} != "$domain" ]]; then
export TF_DATA_DIR="$work/legacy-tofu"
tofu -chdir=infra/howlong-cloud init -lockfile=readonly -input=false -backend-config="key=howlong/cloud-$envname.tfstate" >/dev/null
# Plan only the DNS transition. The legacy EC2 and its data stay available for rollback.
tofu -chdir=infra/howlong-cloud plan -target='aws_route53_record.web' -out="$work/dns.plan" -var="environment=$envname" -var='public_web=true' -var="serverless_domain=$domain" >/dev/null
tofu -chdir=infra/howlong-cloud show -json "$work/dns.plan" | jq -e '[.resource_changes[]|select(.change.actions!=["no-op"])|.address]|all(.=="aws_route53_record.web[0]")' >/dev/null
tofu -chdir=infra/howlong-cloud apply "$work/dns.plan" >/dev/null
fi
for i in {1..45}; do
  if curl -fsS --max-time 4 "https://$host/runtime.json" | jq -e '.wake=="/api/wake"' >/dev/null; then break; fi
  [[ $i != 45 ]] || exit 1
  sleep 2
done
if [[ $enabled != true ]]; then
  echo '{"enabled":true}' >"$work/gate"
  aws s3api put-object --bucket "$bucket" --key "$gate" --body "$work/gate" >/dev/null
fi
