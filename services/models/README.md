# models.robertboscacci.com

A Lambda runs daily at 8:30am Pacific. It reads the newest [LiveBench](https://livebench.ai) release (CC BY 4.0), recalculates the picks and writes `site/data.json`, which the static page draws.

- **Score:** LiveBench's overall score, using its suite weights.
- **Cost and minutes per task:** the plain mean of the five agentic suites. Minutes match LiveBench's "Inference time per task"; the cost average is calculated here.
- **Contenders:** models within 10 points of the top score.
- **Best balance:** the contender with the highest average position on score, cost and time (cost and time on log scales).
- **Shown:** every Anthropic, Google, OpenAI and xAI model, plus other makers' contenders.

If a run fails, the last good data stays online and the `models-leaderboard-failed` alarm notifies `NotifyMe`. The release date and model names come from LiveBench's page script, so a redesign there is the likeliest cause.

Deploy with `scripts/deploy-models.sh` (needs AWS CLI, OpenTofu, Node 22 and Python 3). Test with `npm run test:models`.
