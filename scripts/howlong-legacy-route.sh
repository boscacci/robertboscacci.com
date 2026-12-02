# Fail closed if a legacy deployment would reclaim a migrated hostname.
check_legacy_route() {
  local dns_host=howlong-dev.robertboscacci.com
  if [[ $1 == production ]]; then dns_host=howlong.robertboscacci.com; fi
  aws route53 list-resource-record-sets --hosted-zone-id Z1BDNRWTPWQNUU |
    jq -e --arg host "$dns_host." '[.ResourceRecordSets[]|select(.Name==$host and .Type=="A" and .AliasTarget)]|length==0' >/dev/null || {
      echo 'The serverless release owns this hostname or DNS could not be verified.' >&2; return 1;
    }
}
