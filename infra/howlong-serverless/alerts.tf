resource "aws_cloudwatch_metric_alarm" "errors" {
  for_each            = toset(["owner", "projection"])
  alarm_name          = "${local.name}-${each.key}-failed"
  alarm_description   = "Check the corresponding Lambda log group. Verify Tailscale enrollment for owner failures and S3 revisions for projection failures."
  namespace           = "AWS/Lambda"
  metric_name         = "Errors"
  dimensions          = { FunctionName = aws_lambda_function.service[each.key].function_name }
  statistic           = "Sum"
  period              = 60
  evaluation_periods  = 1
  threshold           = 1
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  tags                = local.tags
}
resource "aws_cloudwatch_event_rule" "alert" {
  name = "${local.name}-notify"
  event_pattern = jsonencode({ source = ["aws.cloudwatch"], "detail-type" = ["CloudWatch Alarm State Change"], detail = {
  alarmName = [for alarm in aws_cloudwatch_metric_alarm.errors : alarm.alarm_name], state = { value = ["ALARM"] } } })
}
resource "aws_cloudwatch_event_target" "alert" {
  rule = aws_cloudwatch_event_rule.alert.name
  arn  = aws_lambda_function.service["alerts"].arn
}
resource "aws_lambda_permission" "notify" {
  function_name = aws_lambda_function.service["alerts"].function_name
  action        = "lambda:InvokeFunction"
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.alert.arn
}
