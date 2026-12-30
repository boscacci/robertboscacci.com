# Model leaderboard: next steps

As of December 30, 2026, the updater, page and AWS setup are built and tested on `feat/model-leaderboard`. Nothing is deployed.

## Launch

- [ ] Review and merge `feat/model-leaderboard`.
- [ ] On a machine with AWS CLI credentials, OpenTofu, Node 22 and Python 3, run `scripts/deploy-models.sh`. It shows the plan and waits for a yes before changing anything.
- [ ] Open <https://models.robertboscacci.com> and check that the date in the footer is today's.
- [ ] The next morning, check that the 8:30am Pacific run updated that date.
- [ ] Confirm that the `NotifyMe` topic reaches you, since failed runs alert through it.

## Reasoning levels

The page compares every reasoning level by combining CursorBench and ARC-AGI-2, with LiveBench as a third check at one level per model.

- [ ] Before launch, confirm you're comfortable republishing CursorBench and ARC-AGI-2 results with credit. Neither publishes a reuse licence; asking Cursor and ARC Prize would settle it.

## Later

- [ ] Add time per level if a reusable source publishes it for current models.
- [ ] Link the page from the main site.

See [the findings](model-leaderboard.md) and [how the updater works](../services/models/README.md).
