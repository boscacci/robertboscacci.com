terraform {
  required_version = ">= 1.10.0"
  backend "s3" { # scripts/deploy-models.sh passes key = models/<environment>.tfstate
    bucket       = "robertboscacci-com-state-062008221187"
    region       = "us-west-2"
    encrypt      = true
    use_lockfile = true
  }
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}
# Everything is in us-east-1, which CloudFront certificates and the NotifyMe topic need.
provider "aws" {
  region              = "us-east-1"
  allowed_account_ids = ["062008221187"]
}
variable "package" { type = string }
variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "production"], var.environment)
    error_message = "Use dev or production."
  }
}
locals {
  account = "062008221187"
  dev     = var.environment == "dev"
  name    = local.dev ? "models-leaderboard-dev" : "models-leaderboard"
  host    = local.dev ? "models-dev.robertboscacci.com" : "models.robertboscacci.com"
  zone    = "Z1BDNRWTPWQNUU"
  site    = "${path.module}/../../services/models/site"
  assets  = { "index.html" = "text/html; charset=utf-8", "app.mjs" = "text/javascript", "style.css" = "text/css", "icon.svg" = "image/svg+xml", "icon.png" = "image/png" }
  tags    = { Application = "models-leaderboard", Environment = var.environment }
}

# Updater
resource "aws_iam_role" "updater" {
  name               = "${local.name}-updater"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
  tags               = local.tags
}
resource "aws_cloudwatch_log_group" "updater" {
  name              = "/aws/lambda/${local.name}-updater"
  retention_in_days = 14
  tags              = local.tags
}
resource "aws_iam_role_policy" "updater" {
  role = aws_iam_role.updater.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.updater.arn}:*" },
    { Effect = "Allow", Action = "s3:PutObject", Resource = ["${aws_s3_bucket.site.arn}/site/data.json", "${aws_s3_bucket.site.arn}/snapshots/*"] }
  ] })
}
resource "aws_lambda_function" "updater" {
  function_name    = "${local.name}-updater"
  role             = aws_iam_role.updater.arn
  handler          = "lambda.handler"
  runtime          = "nodejs22.x"
  timeout          = 90
  memory_size      = 256
  filename         = var.package
  source_code_hash = filebase64sha256(var.package)
  environment {
    variables = { BUCKET = aws_s3_bucket.site.id }
  }
  depends_on = [aws_iam_role_policy.updater]
  tags       = local.tags
}

# Every six hours in UTC, including through daylight saving changes.
resource "aws_iam_role" "schedule" {
  name               = "${local.name}-schedule"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "scheduler.amazonaws.com" }, Condition = { StringEquals = { "aws:SourceAccount" = local.account } } }] })
  tags               = local.tags
}
resource "aws_iam_role_policy" "schedule" {
  role   = aws_iam_role.schedule.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "lambda:InvokeFunction", Resource = aws_lambda_function.updater.arn }] })
}
resource "aws_scheduler_schedule" "daily" {
  name                         = "${local.name}-daily"
  schedule_expression          = "cron(30 4,10,16,22 * * ? *)"
  schedule_expression_timezone = "Etc/UTC"
  flexible_time_window { mode = "OFF" }
  target {
    arn      = aws_lambda_function.updater.arn
    role_arn = aws_iam_role.schedule.arn
  }
  depends_on = [aws_iam_role_policy.schedule]
}
resource "aws_cloudwatch_metric_alarm" "failed" {
  alarm_name          = "${local.name}-failed"
  alarm_description   = "A scheduled model update failed. The last good page is still online. Check the updater's log group."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.updater.function_name }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = ["arn:aws:sns:us-east-1:${local.account}:NotifyMe"]
  tags                = local.tags
}

# Site
resource "aws_s3_bucket" "site" {
  bucket = "${local.name}-${local.account}"
  tags   = local.tags
}
resource "aws_s3_bucket_public_access_block" "site" {
  bucket                  = aws_s3_bucket.site.id
  block_public_acls       = true
  ignore_public_acls      = true
  block_public_policy     = true
  restrict_public_buckets = true
}
resource "aws_s3_object" "assets" {
  for_each      = local.assets
  bucket        = aws_s3_bucket.site.id
  key           = "site/${each.key}"
  source        = "${local.site}/${each.key}"
  source_hash   = filesha256("${local.site}/${each.key}")
  content_type  = each.value
  cache_control = "public, max-age=300"
}
resource "aws_acm_certificate" "site" {
  domain_name       = local.host
  validation_method = "DNS"
  tags              = local.tags
  lifecycle { create_before_destroy = true }
}
resource "aws_route53_record" "validation" {
  zone_id = local.zone
  name    = one(aws_acm_certificate.site.domain_validation_options).resource_record_name
  type    = one(aws_acm_certificate.site.domain_validation_options).resource_record_type
  ttl     = 60
  records = [one(aws_acm_certificate.site.domain_validation_options).resource_record_value]
}
resource "aws_acm_certificate_validation" "site" {
  certificate_arn         = aws_acm_certificate.site.arn
  validation_record_fqdns = [aws_route53_record.validation.fqdn]
}
resource "aws_cloudfront_origin_access_control" "site" {
  name                              = local.name
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}
resource "aws_cloudfront_response_headers_policy" "site" {
  name = local.name
  dynamic "custom_headers_config" {
    for_each = local.dev ? [1] : [] # keep dev out of search results
    content {
      items {
        header   = "X-Robots-Tag"
        value    = "noindex, nofollow"
        override = true
      }
    }
  }
  security_headers_config {
    content_type_options { override = true }
    content_security_policy {
      content_security_policy = "default-src 'none'; img-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
      override                = true
    }
    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = true
    }
    strict_transport_security {
      access_control_max_age_sec = 31536000
      override                   = true
    }
  }
}
resource "aws_cloudfront_distribution" "site" {
  enabled             = true
  is_ipv6_enabled     = true
  aliases             = [local.host]
  price_class         = "PriceClass_100"
  default_root_object = "index.html"
  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = "site"
    origin_path              = "/site"
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }
  default_cache_behavior {
    target_origin_id           = "site"
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD"]
    cached_methods             = ["GET", "HEAD"]
    cache_policy_id            = "658327ea-f89d-4fab-a63d-7e88639e58f6" # AWS managed CachingOptimized
    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id
    compress                   = true
  }
  restrictions {
    geo_restriction { restriction_type = "none" }
  }
  viewer_certificate {
    acm_certificate_arn      = aws_acm_certificate_validation.site.certificate_arn
    minimum_protocol_version = "TLSv1.2_2021"
    ssl_support_method       = "sni-only"
  }
  tags = local.tags
}
resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = "s3:GetObject", Resource = "${aws_s3_bucket.site.arn}/site/*",
    Principal = { Service = "cloudfront.amazonaws.com" }, Condition = { StringEquals = { "AWS:SourceArn" = aws_cloudfront_distribution.site.arn } } },
    { Effect = "Deny", Action = "s3:*", Resource = [aws_s3_bucket.site.arn, "${aws_s3_bucket.site.arn}/*"], Principal = "*", Condition = { Bool = { "aws:SecureTransport" = "false" } } }
  ] })
  depends_on = [aws_s3_bucket_public_access_block.site]
}
resource "aws_route53_record" "web" {
  for_each = toset(["A", "AAAA"])
  zone_id  = local.zone
  name     = local.host
  type     = each.key
  alias {
    name                   = aws_cloudfront_distribution.site.domain_name
    zone_id                = aws_cloudfront_distribution.site.hosted_zone_id
    evaluate_target_health = false
  }
}
output "function" { value = aws_lambda_function.updater.function_name }
output "distribution" { value = aws_cloudfront_distribution.site.id }
output "url" { value = "https://${local.host}" }
