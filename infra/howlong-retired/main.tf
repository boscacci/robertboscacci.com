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

variable "environment" {
  type = string
  validation {
    condition     = contains(["dev", "production"], var.environment)
    error_message = "Use dev or production."
  }
}

# Final desired configuration for the legacy cloud-ENV state after migration.
# Preserve the historical release registry and the live DNS record at their original addresses.
variable "domain" {
  type = string
  validation {
    condition     = can(regex("^d[a-z0-9]+\\.cloudfront\\.net$", var.domain))
    error_message = "Expected a CloudFront distribution domain."
  }
}
locals {
  host = var.environment == "dev" ? "howlong-dev.robertboscacci.com" : "howlong.robertboscacci.com"
  tags = { Application = "howlong-cloud", Environment = var.environment, ManagedBy = "opentofu" }
}
resource "aws_route53_record" "web" {
  count   = 1
  zone_id = "Z1BDNRWTPWQNUU"
  name    = local.host
  type    = "A"
  alias {
    name                   = var.domain
    zone_id                = "Z2FDTNDATAQYW2"
    evaluate_target_health = false
  }
  lifecycle { prevent_destroy = true }
}
resource "aws_ecr_repository" "release" {
  count                = var.environment == "dev" ? 1 : 0
  name                 = "robertboscacci-howlong"
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
  tags = local.tags
}
