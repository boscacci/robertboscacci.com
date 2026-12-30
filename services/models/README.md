# models.robertboscacci.com

A Lambda runs daily at 8:30am Pacific. It combines three benchmarks, recalculates the picks and writes `site/data.json`, which the static page draws. A setting is one model at one reasoning level.

| Source | Gives | Levels | Read from |
| --- | --- | --- | --- |
| [CursorBench](https://cursor.com/cursorbench) | score, cost and tokens per task | every level | [Epoch AI's daily zip](https://epoch.ai/benchmarks/use-this-data) |
| [ARC-AGI-2](https://arcprize.org/leaderboard) | score | every level | the same zip |
| [LiveBench](https://livebench.ai) | score and minutes per task | one per model | its release files (CC BY 4.0) |

- **Contenders:** settings within 10 points of the top score on both CursorBench and ARC-AGI-2. One without an ARC-AGI-2 result can't be picked.
- **Best balance:** the contender with the highest combined position on CursorBench score and cost (cost on a log scale), among those no other contender beats.
- **Beaten:** another setting scores at least as high for no more money, and is better on one of the two.
- **Shown:** every Anthropic, Google, OpenAI and xAI model with CursorBench results, plus other makers' contenders. The footer names tracked models that LiveBench has tested but Epoch's CursorBench copy doesn't have yet.

No source publishes time at every level for current models, so the page shows tokens instead, and LiveBench's minutes at the level it tests.

**Licensing:** Epoch's own results are CC BY 4.0, but its hub says third-party results, such as CursorBench and ARC-AGI-2, keep their original licensing. Neither publishes a reuse licence for its scores. The page credits and links both. Artificial Analysis results in the same zip are deliberately not used.

If a run fails, the last good data stays online and the `models-leaderboard-failed` alarm notifies `NotifyMe`. A renamed column in Epoch's files or a redesign of LiveBench's page script are the likeliest causes.

Deploy with `scripts/deploy-models.sh` (needs AWS CLI, OpenTofu, Node 22 and Python 3). Test with `npm run test:models`.
