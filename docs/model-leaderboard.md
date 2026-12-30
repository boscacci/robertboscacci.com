# Model leaderboard: findings and plan

Snapshot from December 30, 2026, covering 48 settings (a model at one effort level) across ten Anthropic, Google and OpenAI models. Grok was not in this snapshot.

Source: [Artificial Analysis](https://artificialanalysis.ai/). Scores are from its Intelligence Index; cost and time are averages per benchmark task.

## Picks

The goal was a fairly high score (50 or more) balanced against cost and time per task.

- **Best balance: Claude Opus 5.6 on Low.** It scores 59 for $1.44 and 4.4 minutes a task, and matches or beats 19 other settings on all three measures, more than any other.
- **Fastest: GPT-6.3 Astra on Medium.** It scores 54 in 2.9 minutes, for $1.20.
- **Cheapest: GPT-6.2 Sol on High.** It scores 51 for $0.65, in 5.1 minutes.
- **More score: Claude Opus 5.6 on High.** It scores 61 for $2.20 and 6.3 minutes.
- **Highest score under 10 minutes: Claude Opus 5.6 on Xhigh.** It scores 62 for $3.48 and 9.7 minutes.

## What stood out

- **Top effort is expensive.** Opus 5.6 on Max has the highest score, 65, but costs 8 times as much as Low and takes 6 times as long for 6 more points.
- **Opus 5.6 leads from 55 up.** For any minimum score from 55 to 65, one of its settings is both the cheapest and the fastest. Only the effort level changes.
- **Most settings are beaten.** For 29 of the 48, another setting is at least as good on score, cost and time, and better on at least one.
- **No Google setting makes the cut.** Every one scoring 50 or more is beaten. The same is true of Claude Fable 5.2 and Claude Sonnet 5.6.

## Planned page

Nothing is built or deployed yet.

- **Address:** `models.robertboscacci.com` (proposed).
- **Schedule:** every day at 8:30am Pacific, year-round.
- **Models:** always Google, OpenAI, Grok and Claude; others only when they earn a pick.
- **Picks:** recalculated each day by a fixed rule. The ones above were chosen by hand.
- **Hosting:** Lambda, S3, CloudFront and Route 53, following `infra/howlong-serverless`.
- **Failures:** keep the last good page online and send an alert.
