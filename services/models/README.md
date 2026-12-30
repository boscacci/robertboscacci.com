# models.robertboscacci.com

A Lambda runs daily at 8:30am Pacific. It combines five benchmarks, recalculates the picks and writes `site/data.json`, which the static page draws. A setting is one model at one reasoning level.

| Source | Gives | Levels | Read from |
| --- | --- | --- | --- |
| [FrontierCode](https://cognition.com/frontiercode) | score, cost and output tokens per task | every level | the table embedded in its page |
| [CursorBench](https://cursor.com/cursorbench) | score, cost and tokens per task | every level, but Epoch's copy lags on new models | [Epoch AI's daily zip](https://epoch.ai/benchmarks/use-this-data) |
| [GameBench 2](https://benchmarks.duellab.org/) | score and cost per program | up to three per model | [its Hugging Face dataset](https://huggingface.co/datasets/DuelLab/gamebench-2-results) (CC BY 4.0) |
| [ARC-AGI-2](https://arcprize.org/leaderboard) | score | every level | the same zip |
| [LiveBench](https://livebench.ai) | score and minutes per task | one per model | its release files (CC BY 4.0) |

FrontierCode supplies the chart, the picks and the main table because it adds new models within days, at every level. Scores from different benchmarks are never mixed: each has its own column or tab.

- **Contenders:** settings within 10 points of the top score on a benchmark, and on ARC-AGI-2 too if it has been tested there. Each benchmark has its own contenders and picks.
- **Best balance:** the contender with the highest combined position on score and cost (cost on a log scale), among those no other contender beats.
- **Beaten:** another setting scores at least as high for no more money on the same benchmark, and is better on one of the two.
- **Shown:** the newest version in each Anthropic, Google, OpenAI and xAI family, if released in the last 180 days, plus other makers' contenders. A model that only GameBench 2 lists needs a release date in Epoch's metadata.

The dial shows LiveBench's minutes per task for each model at the level LiveBench tests, with a coin sized by FrontierCode's cost at that same level.

No source publishes time at every level for current models, so the page shows tokens instead, and LiveBench's minutes at the level it tests.

**Licensing:** GameBench 2 and LiveBench are CC BY 4.0. FrontierCode, CursorBench and ARC-AGI-2 publish no reuse licence for their scores; the page credits and links them. Epoch's own results are CC BY 4.0, but its hub says third-party results keep their original licensing. Cursor's and ARC Prize's own pages are not read, because their terms restrict automated access. Artificial Analysis results are deliberately not used.

If a run fails, the last good data stays online and the `models-leaderboard-failed` alarm notifies `NotifyMe`. A redesign of FrontierCode's page, a renamed column in Epoch's files or a change to LiveBench's page script are the likeliest causes.

Deploy with `scripts/deploy-models.sh` (needs AWS CLI, OpenTofu, Node 22 and Python 3). Test with `npm run test:models`.
