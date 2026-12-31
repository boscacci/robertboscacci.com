mock_provider "aws" {
  mock_resource "aws_iam_role" {
    defaults = { arn = "arn:aws:iam::000000000000:role/models-test" }
  }

  mock_resource "aws_lambda_function" {
    defaults = { arn = "arn:aws:lambda:us-east-1:000000000000:function:models-test" }
  }
}

variables {
  environment = "dev"
  package     = "main.tf" # The mock only needs an existing file to hash.
}

run "model_updater_runs_every_six_hours_in_utc" {
  command = plan

  plan_options {
    target = [aws_scheduler_schedule.daily]
  }

  assert {
    condition = (
      aws_scheduler_schedule.daily.schedule_expression_timezone == "Etc/UTC" &&
      aws_scheduler_schedule.daily.schedule_expression == "cron(30 4,10,16,22 * * ? *)"
    )
    error_message = "The leaderboard must run at 04:30, 10:30, 16:30, and 22:30 UTC every day."
  }
}
