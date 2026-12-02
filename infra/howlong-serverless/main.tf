terraform {
  required_version = ">= 1.10.0"
  backend "s3" {
    bucket       = "robertboscacci-com-state-062008221187"
    region       = "us-west-2"
    encrypt      = true
    use_lockfile = true
  }
  required_providers {
    aws = { source = "hashicorp/aws", version = "~> 5.0" }
  }
}
provider "aws" {
  region              = "us-west-2"
  allowed_account_ids = ["062008221187"]
}
provider "aws" {
  alias               = "east"
  region              = "us-east-1"
  allowed_account_ids = ["062008221187"]
}
variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "production"], var.environment)
    error_message = "Invalid environment."
  }
}
variable "artifact_key" { type = string }
variable "artifact_version" { type = string }
variable "artifact_hash" { type = string }
variable "assets" { type = string }
variable "owner" { type = string }
locals {
  account      = "062008221187"
  env          = var.environment
  name         = "howlong-serverless-${local.env}"
  host         = local.env == "dev" ? "howlong-dev.robertboscacci.com" : "howlong.robertboscacci.com"
  private_host = "howlong-fn-${local.env}.tailbea63b.ts.net"
  bucket       = "robertboscacci-howlong-archive-${local.env}-${local.account}"
  arn          = "arn:aws:s3:::${local.bucket}"
  tags         = { Application = "howlong-serverless", Environment = local.env }
  functions    = { owner = "lambda.wake", projection = "lambda.projection", alerts = "alerts.notify" }
  assets       = { "index.html" = "text/html", "app.mjs" = "text/javascript", "owner-window.mjs" = "text/javascript", "calendar.mjs" = "text/javascript", "style.css" = "text/css" }
}
data "aws_secretsmanager_secret" "node" { name = "howlong/serverless/${local.env}/node" }
resource "aws_iam_role" "function" {
  for_each           = local.functions
  name               = "${local.name}-${each.key}"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "sts:AssumeRole", Principal = { Service = "lambda.amazonaws.com" } }] })
  tags               = local.tags
}
resource "aws_cloudwatch_log_group" "function" {
  for_each          = local.functions
  name              = "/aws/lambda/${local.name}-${each.key}"
  retention_in_days = 14
  tags              = local.tags
}
locals {
  read_archive = [
    { Effect = "Allow", Action = "s3:ListBucket", Resource = local.arn },
    { Effect = "Allow", Action = "s3:GetObject", Resource = ["${local.arn}/resets/*", "${local.arn}/migration/serverless-baseline.json", "${local.arn}/migration/serverless-writes.json"] }
  ]
  permissions = {
    owner = concat(local.read_archive, [
      { Effect = "Allow", Action = ["secretsmanager:GetSecretValue", "secretsmanager:PutSecretValue"], Resource = data.aws_secretsmanager_secret.node.arn },
      { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${local.arn}/confirmations/*" },
    { Effect = "Allow", Action = "s3:PutObject", Resource = "${local.arn}/resets/*", Condition = { StringEquals = { "s3:if-none-match" = "*" } } }])
    projection = concat(local.read_archive, [
      { Effect = "Allow", Action = "s3:ListBucket", Resource = aws_s3_bucket.site.arn },
    { Effect = "Allow", Action = ["s3:GetObject", "s3:PutObject"], Resource = "${aws_s3_bucket.site.arn}/site/api/counter" }])
    alerts = [{ Effect = "Allow", Action = "sns:Publish", Resource = "arn:aws:sns:us-east-1:${local.account}:NotifyMe" }]
  }
}
resource "aws_iam_role_policy" "function" {
  for_each = local.functions
  role     = aws_iam_role.function[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = concat([
  { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.function[each.key].arn}:*" }], local.permissions[each.key]) })
}
resource "aws_lambda_function" "service" {
  for_each                       = local.functions
  function_name                  = "${local.name}-${each.key}"
  role                           = aws_iam_role.function[each.key].arn
  handler                        = "services/howlong/serverless/${each.value}"
  runtime                        = "nodejs22.x"
  timeout                        = each.key == "owner" ? 120 : 30
  memory_size                    = each.key == "owner" ? 768 : 192
  reserved_concurrent_executions = each.key == "owner" ? 1 : -1
  s3_bucket                      = "robertboscacci-howlong-archive-dev-${local.account}"
  s3_key                         = var.artifact_key
  s3_object_version              = var.artifact_version
  source_code_hash               = var.artifact_hash
  environment {
    variables = { BUCKET = local.bucket, SITE_BUCKET = aws_s3_bucket.site.id, OWNER = var.owner, ORIGIN = "https://${local.host}", PRIVATE_HOST = local.private_host,
    NODE_SECRET = data.aws_secretsmanager_secret.node.arn, ENVIRONMENT = local.env, ALARM_PREFIX = "${local.name}-", TOPIC = "arn:aws:sns:us-east-1:${local.account}:NotifyMe" }
  }
  depends_on = [aws_iam_role_policy.function]
  tags       = local.tags
}
resource "aws_apigatewayv2_api" "wake" {
  name          = "${local.name}-wake"
  protocol_type = "HTTP"
  tags          = local.tags
}
resource "aws_apigatewayv2_integration" "wake" {
  api_id                 = aws_apigatewayv2_api.wake.id
  integration_type       = "AWS_PROXY"
  integration_uri        = aws_lambda_function.service["owner"].invoke_arn
  payload_format_version = "2.0"
  timeout_milliseconds   = 30000
}
resource "aws_apigatewayv2_route" "wake" {
  api_id    = aws_apigatewayv2_api.wake.id
  route_key = "POST /api/wake"
  target    = "integrations/${aws_apigatewayv2_integration.wake.id}"
}
resource "aws_apigatewayv2_stage" "wake" {
  api_id      = aws_apigatewayv2_api.wake.id
  name        = "$default"
  auto_deploy = true
  default_route_settings {
    throttling_burst_limit = 4
    throttling_rate_limit  = 1
  }
}
resource "aws_lambda_permission" "wake" {
  function_name = aws_lambda_function.service["owner"].function_name
  action        = "lambda:InvokeFunction"
  principal     = "apigateway.amazonaws.com"
  source_arn    = "${aws_apigatewayv2_api.wake.execution_arn}/*/POST/api/wake"
}
resource "aws_lambda_permission" "projection" {
  function_name  = aws_lambda_function.service["projection"].function_name
  action         = "lambda:InvokeFunction"
  principal      = "s3.amazonaws.com"
  source_arn     = local.arn
  source_account = local.account
}
resource "aws_s3_bucket_notification" "resets" {
  bucket = local.bucket
  lambda_function {
    lambda_function_arn = aws_lambda_function.service["projection"].arn
    events              = ["s3:ObjectCreated:*"]
    filter_prefix       = "resets/"
  }
  depends_on = [aws_lambda_permission.projection]
}
resource "aws_s3_bucket_lifecycle_configuration" "confirmations" {
  bucket = local.bucket
  rule {
    id     = "expire-confirmations"
    status = "Enabled"
    filter { prefix = "confirmations/" }
    expiration { days = 1 }
    noncurrent_version_expiration { noncurrent_days = 1 }
  }
}
resource "aws_s3_object" "assets" {
  for_each      = local.assets
  bucket        = aws_s3_bucket.site.id
  key           = "site/${each.key}"
  source        = "${var.assets}/${each.key}"
  source_hash   = filesha256("${var.assets}/${each.key}")
  content_type  = each.value
  cache_control = "public, max-age=0, s-maxage=120"
}
resource "aws_s3_object" "runtime" {
  bucket        = aws_s3_bucket.site.id
  key           = "site/runtime.json"
  content       = jsonencode({ apiOrigin = "", ownerOrigin = "https://${local.private_host}:8443", wake = "/api/wake" })
  content_type  = "application/json"
  cache_control = "no-store"
}
