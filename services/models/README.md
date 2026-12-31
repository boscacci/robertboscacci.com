# models.robertboscacci.com

EventBridge Scheduler starts the Lambda every six hours at 04:30, 10:30, 16:30, and 22:30 UTC. The Lambda combines five benchmarks, recalculates the picks, and writes `site/data.json` for the dashboard. The archive keeps the latest successful snapshot per UTC date. A setting is one model at one reasoning level.

| Source | Gives | Levels | Read from |
| --- | --- | --- | --- |
| [FrontierCode](https://cognition.com/frontiercode) | score, cost and output tokens per task | every level | the table embedded in its page |
| [CursorBench](https://cursor.com/cursorbench) | score, cost and tokens per task | every level, but Epoch's copy lags on new models | [Epoch AI's daily zip](https://epoch.ai/benchmarks/use-this-data) |
| [GameBench 2](https://benchmarks.duellab.org/) | score and cost per program | up to three per model | [its Hugging Face dataset](https://huggingface.co/datasets/DuelLab/gamebench-2-results) (CC BY 4.0) |
| [ARC-AGI-2](https://arcprize.org/leaderboard) | score | every level | the same zip |
| [LiveBench](https://livebench.ai) | score and minutes per task | one per model | its release files (CC BY 4.0) |

The dial, the groups, the chart and the main table use the average of FrontierCode and CursorBench. The two disagree a lot: on December 30, 2026, GPT-6.3 Astra Max was first on CursorBench and well behind Claude Opus 5.6 Low on FrontierCode. The other benchmarks are never mixed in; each has its own column or tab.

- **Average:** CursorBench scores higher and costs more throughout, so it is first put on FrontierCode's scale. Its scores are shifted and stretched to match FrontierCode's mean and spread over the settings both tested, and its costs are multiplied by one factor that makes the typical cost match. Scores are then averaged, and costs averaged on a log scale. A setting only one benchmark tested keeps that one's figures, on the same scale, so it is neither favoured nor penalised. The average is no fairer than the two tests behind it: each runs a model inside a particular coding tool.
- **Contenders:** settings within 10 points of the top score on a benchmark, and on ARC-AGI-2 too if it has been tested there. Each benchmark has its own contenders and picks.
- **Best balance:** the contender with the highest combined position on score and cost (cost on a log scale), among those no other contender beats.
- **Beaten:** another setting scores at least as high for no more money on the same benchmark, and is better on one of the two.
- **Shown:** the newest version in each Anthropic, Google, OpenAI and xAI family, if released in the last 180 days, plus other makers' contenders and anything showcased or on the dial. A model that only GameBench 2 lists needs a release date in Epoch's metadata.
- **Time:** LiveBench times each model at one level. The other levels are estimates, marked ~: LiveBench's minutes scaled by the tokens each level uses relative to the timed one, averaged over FrontierCode and CursorBench. On December 30, 2026, GameBench 2's timings showed a level's time per token typically within 16% of the same model's top level, and FrontierCode's and CursorBench's token ratios agreed within 17%. In both checks about one in ten was off by nearly double.
- **New models:** nothing is listed by hand. A model can appear on the next refresh after FrontierCode or Epoch’s copy of CursorBench includes its scores. A new version replaces the old one only once one of those two sources has scored it. Its maker comes from whichever source knows the family, or else the first word of its name. Until LiveBench times it, its times are rough guesses from the median time per token of its maker's other models, and a maker with no timed models has none.
- **Showcased:** three groups, each with the best setting from up to three makers. No setting is in two groups, filled in this order:
  - *Planning only:* the highest score, at any price. At least 60% of the top score.
  - *Everyday work:* the best value (score and log cost weighed equally). At least 60% of the top score, for no more than the median cost.
  - *Quick and cheap:* the lowest cost times minutes. At least a fifth of the top score, for no more than a fifth of the median cost, at or under the median time. A rough time doesn't count.

  Medians cover settings that reach a third of the top score. Every cut-off is relative, so it moves as models improve.
  Opening a group adds up to two more, five in all: the next best models from any maker, each once. These may also be picks in another group, and they do not affect the dial.
- **On the dial:** ten models: the showcased ones, then the best value. It shows every level estimated at 35 minutes or less, each as a coin sized by its average cost. The top two in each showcased group also show their price. Slower levels are only in the panel below it, and a model with no time, or no level that quick, can't be on it. A white ring marks showcased levels, or each other model's best-value level.

**Licensing:** GameBench 2 and LiveBench are CC BY 4.0. FrontierCode, CursorBench and ARC-AGI-2 publish no reuse licence for their scores; the page credits and links them. Epoch's own results are CC BY 4.0, but its hub says third-party results keep their original licensing. Cursor's and ARC Prize's own pages are not read, because their terms restrict automated access. Artificial Analysis results are deliberately not used.

If a run fails, the last good data stays online and the `models-leaderboard-failed` alarm notifies `NotifyMe`. A redesign of FrontierCode's page, a renamed column in Epoch's files or a change to LiveBench's page script are the likeliest causes.

Deploy a merged commit with `scripts/deploy-models.sh dev` (AWS CLI, OpenTofu, Node 22, and Python 3). Smoke test <https://models-dev.robertboscacci.com> before approving production.

For production, keep the exact Lambda ZIP tested in dev. Record the tag, commit, ZIP SHA-256, dev verification time, and production approval in `release.json`. Create an annotated `models/vX.Y.Z` tag on the dev-tested commit with a line reading `Release record SHA-256: <hex checksum>`. Publish both `updater.zip` and `release.json` on that GitHub release. From a clean, reviewed checkout, run `scripts/deploy-models.sh production models/vX.Y.Z` (also needs GitHub CLI and jq). It verifies the approval and ZIP, checks that dev serves the release, applies the tagged configuration, and refreshes production.

To roll back, test the prior release on dev and record a production approval for that deployment. Run `npm run test:models` for collector and release tests. The deployment script also checks the schedule with a mocked OpenTofu plan.
