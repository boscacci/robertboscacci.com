#!/usr/bin/env bash
# Preview the exact legacy resources removed after migration. Apply only after the production promotion.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
export AWS_REGION=us-west-2
envname=${1:?dev or production}
mode=${2:-plan}
[[ $envname == dev || $envname == production ]]
[[ $mode == plan || $mode == apply ]]
[[ -z $(git status --porcelain) && $(git remote get-url origin) == git@github.com:boscacci/robertboscacci.com.git ]]
if [[ $mode == apply ]]; then git merge-base --is-ancestor HEAD origin/main; fi
account=062008221187
[[ $(aws sts get-caller-identity --query Account --output text) == "$account" ]]
host=howlong-dev.robertboscacci.com
if [[ $envname == production ]]; then host=howlong.robertboscacci.com; fi
work=$(mktemp -d "${XDG_RUNTIME_DIR:?}/howlong-retire.XXXXXXXX")
trap 'find "$work" -depth -delete' EXIT
state=${XDG_DATA_HOME:-$HOME/.local/share}/howlong/serverless
exec 9>"$state/$envname.lock"
flock -n 9
bucket=robertboscacci-howlong-archive-$envname-$account
domain=$(aws cloudfront list-distributions --output json | jq -er --arg host "$host" \
  '[.DistributionList.Items[]|select(.Status=="Deployed" and (.Aliases.Items // []|index($host)))|.DomainName]|select(length==1)|first')
aws route53 list-resource-record-sets --hosted-zone-id Z1BDNRWTPWQNUU | jq -e --arg name "$host." --arg domain "$domain." \
  'any(.ResourceRecordSets[];.Type=="A" and .Name==$name and .AliasTarget.DNSName==$domain)' >/dev/null
aws s3api get-object --bucket "$bucket" --key migration/serverless-writes.json "$work/gate" >/dev/null
jq -e '.enabled==true' "$work/gate" >/dev/null
curl -fsS "https://$host/runtime.json" | jq -e '.wake=="/api/wake"' >/dev/null
if [[ $mode == apply ]]; then
  # A dev cutover alone cannot retire either legacy host.
  approval=${3:?Pass the recorded serverless production approval}
  commit=$(jq -er .commit "$state/production.json")
  digest=$(jq -er .digest "$state/production.json")
  tag=$(jq -er '.releaseTag|select(test("^howlong/v[0-9]+\\.[0-9]+\\.[0-9]+$"))' "$approval")
  [[ $(git rev-parse "$tag^{commit}") == "$commit" ]]
  jq -e --arg digest "$digest" --arg commit "$commit" '.artifact==$digest and .commit==$commit and .target=="howlong.robertboscacci.com"' "$approval" >/dev/null
  aws s3api get-object --bucket "robertboscacci-howlong-archive-production-$account" --key "releases/$tag/approval.json" "$work/approval" >/dev/null
  cmp "$approval" "$work/approval"
  curl -fsS https://howlong.robertboscacci.com/runtime.json | jq -e '.wake=="/api/wake"' >/dev/null
fi
export TF_DATA_DIR="$work/tofu"
tf() { tofu -chdir=infra/howlong-retired "$@"; }
tf init -input=false -lockfile=readonly -backend-config="key=howlong/cloud-$envname.tfstate" >/dev/null
tf plan -input=false -out="$work/retire.plan" -var="environment=$envname" -var="domain=$domain" >/dev/null
tf show -json "$work/retire.plan" >"$work/plan.json"
# Accept only deletions of the original, named EC2 stack. Reject replacements,
# changes to DNS, archives, registries, or changes in unrelated infrastructure.
jq -e 'all(.resource_changes[]|select(.change.actions != ["no-op"]);
  .change.actions==["delete"] and (.address|test("^aws_(instance\\.host|ebs_volume\\.counter|volume_attachment\\.counter|eip(_association)?\\.web\\[0\\]|vpc\\.host|internet_gateway\\.host|subnet\\.host|route_table(_association)?\\.host|security_group\\.host|iam_(role\\.host|role_policy\\.(runtime|web\\[0\\])|role_policy_attachment\\.ssm|instance_profile\\.host))$")))' "$work/plan.json" >/dev/null
volume=$(jq -r '.resource_changes[]|select(.address=="aws_ebs_volume.counter")|.change.before.id' "$work/plan.json")
if [[ -n $volume ]]; then
  [[ $volume =~ ^vol-[a-f0-9]+$ ]]
  aws ec2 describe-snapshots --owner-ids self --filters "Name=volume-id,Values=$volume" Name=tag:Application,Values=howlong-serverless \
    "Name=tag:Environment,Values=$envname" Name=status,Values=completed | jq -e 'any(.Snapshots[];.Encrypted and any(.Tags[];.Key=="HowLongFingerprint"))' >/dev/null
fi
jq -r '.resource_changes[]|select(.change.actions==["delete"])|.address' "$work/plan.json"
if [[ $mode == apply ]]; then
  tf apply "$work/retire.plan"
  aws ec2 describe-addresses --filters Name=tag:Application,Values=howlong-cloud "Name=tag:Environment,Values=$envname" | jq -e '.Addresses|length==0' >/dev/null
  aws ec2 describe-instances --filters Name=tag:Application,Values=howlong-cloud "Name=tag:Environment,Values=$envname" Name=instance-state-name,Values=running,pending,stopped |
    jq -e '[.Reservations[].Instances[]]|length==0' >/dev/null
fi

if [[ $mode == apply ]]; then
  export TF_DATA_DIR="$work/archive-tofu"
  archive() { tofu -chdir=infra/howlong-archive "$@"; }
  archive init -input=false -lockfile=readonly -backend-config="key=howlong/archive-$envname.tfstate" >/dev/null
  archive plan -input=false -out="$work/archive.plan" -var="environment=$envname" -var='cloud_runtime=true' -var='legacy_heartbeat=false' >/dev/null
  archive show -json "$work/archive.plan" | jq -e 'all(.resource_changes[]|select(.change.actions!=["no-op"]);
    (.address=="aws_cloudwatch_metric_alarm.archive[0]" or .address=="aws_cloudwatch_metric_alarm.archive") and .change.actions==["delete"])' >/dev/null
  archive apply "$work/archive.plan"
fi
