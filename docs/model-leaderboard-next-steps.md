# Model leaderboard: next steps

As of December 30, 2026, the updater, page and AWS setup are built and tested on `feat/model-leaderboard`. Nothing is deployed.

## Launch

- [ ] Review and merge `feat/model-leaderboard`.
- [ ] On a machine with AWS CLI credentials, OpenTofu, Node 22 and Python 3, run `scripts/deploy-models.sh`. It shows the plan and waits for a yes before changing anything.
- [ ] Open <https://models.robertboscacci.com> and check that the date in the footer is today's.
- [ ] The next morning, check that the 8:30am Pacific run updated that date.
- [ ] Confirm that the `NotifyMe` topic reaches you, since failed runs alert through it.

## Decide: reasoning levels

The page should compare every reasoning level, but its current source, LiveBench, tests each model at one level, usually the highest. No free, reusable source found so far has score, cost and time at every level for current models.

- **Launch as is (suggested):** add levels later if an open source appears.
- **Pay for Artificial Analysis Pro:** listed at $416 a month. First ask them to confirm that the API returns every level, with time per task, and that the results can be published daily.

## Later

- [ ] If the page moves to a source with every level, bring back the effort-level charts and rework the picks to choose a model and level together.
- [ ] Link the page from the main site.

See [the findings](model-leaderboard.md) and [how the updater works](../services/models/README.md).
