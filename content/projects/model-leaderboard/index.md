---
title: "AI Model Leaderboard by Score, Cost, and Time"
showTableofcontents: true
date: 2026-12-30T00:00:00-08:00
lastmod: 2026-12-30T00:00:00-08:00
draft: false
description: "A dashboard that compares AI coding models by benchmark score, cost per task, and time per task at every reasoning level. It refreshes four times a day."
summary: "A comparison of AI coding models at every reasoning level by score, cost, and time, refreshed four times a day."
featureUrl: "https://media.robertboscacci.com/photos/model-leaderboard/leaderboard-desktop.png"
featureAlt: "Screenshot of the model leaderboard showing a clock-style chart of models beside a table of picks."
keywords:
 - Robert Boscacci
 - Software engineering
 - AI models
 - LLM benchmarks
 - Coding agents
 - AWS Lambda
 - CloudFront
 - OpenTofu
tags:
  - AI and Computer Vision
  - Data Engineering
  - AWS
  - Product and Web Development
---

This project is a web page that compares current AI coding models by score, cost, and time. It covers each model at each reasoning level that has been tested, because one model can vary widely between its lowest and highest levels. The data refreshes four times a day.

- Live page: [models.robertboscacci.com](https://models.robertboscacci.com/)
- Source: [services/models](https://github.com/boscacci/robertboscacci.com/tree/main/services/models)

I built it with Claude Code. Claude is made by Anthropic, whose models are among those compared.

## Screenshots

_Captured December 30, 2026. The numbers and picks change as new results come out._

<div class="project-screenshot-gallery">
  <figure>
    <img src="https://media.robertboscacci.com/photos/model-leaderboard/leaderboard-desktop.png" alt="Desktop screenshot of the model leaderboard with a clock-style chart on the left and three groups of models on the right.">
    <figcaption>Clock and model groups.</figcaption>
  </figure>
  <figure>
    <img src="https://media.robertboscacci.com/photos/model-leaderboard/leaderboard-chart.png" alt="Scatter chart of model score against cost per task, with one line per model joining its reasoning levels.">
    <figcaption>Score against cost. Up and to the right is better.</figcaption>
  </figure>
</div>

<div class="project-screenshot-gallery project-screenshot-gallery--mobile">
  <figure>
    <img src="https://media.robertboscacci.com/photos/model-leaderboard/leaderboard-mobile.png" alt="Mobile screenshot of the clock chart and the panel showing one model's score, cost, and time.">
    <figcaption>Mobile layout.</figcaption>
  </figure>
</div>

## Data Sources

| Source | Used for |
| --- | --- |
| [FrontierCode](https://cognition.com/frontiercode) | Score, cost, and tokens per task |
| [CursorBench](https://cursor.com/cursorbench) | Score, cost, and tokens per task |
| [LiveBench](https://livebench.ai) | Minutes per task |
| [GameBench 2](https://benchmarks.duellab.org/) | Separate comparison |
| [ARC-AGI-2](https://arcprize.org/leaderboard) | Separate comparison |

CursorBench and ARC-AGI-2 results come from [Epoch AI's benchmarking hub](https://epoch.ai/benchmarks).

## How The Numbers Work

- **Score** is the average of FrontierCode and CursorBench. CursorBench's scores run higher, so they are converted to FrontierCode's scale first.
- **Cost** is the average cost per task on the same two benchmarks, adjusted the same way.
- **Time** is minutes per LiveBench task. LiveBench times one reasoning level per model. The other levels are estimated from the number of tokens they use, and are marked with a ~.

If only one of the two main benchmarks has tested a model, the page uses that result alone and labels it.

## Model Groups

The page sorts models into three groups:

- **Planning only:** the highest scores, at any price
- **Everyday work:** the best mix of score and cost
- **Quick and cheap:** the lowest cost and time, among models that cost at most a fifth of the median

Each group shows up to three models from different companies and expands to five. The limits are relative to the current results, so they move as models change. New models are picked up from the sources without being added by hand.

## Interface

- A clock places each reasoning level at the minutes it takes per task. Dragging the hand greys out anything slower.
- Three charts compare speed with score, speed with cost, and score with cost.
- A table lists every reasoning level for each measure.
- Models can be marked with a heart. Hearts are stored in the browser tab and clear when it closes.

## Architecture

- An AWS Lambda function runs every six hours, downloads the results, and writes one JSON file.
- A static HTML, CSS, and JavaScript page draws everything from that file, without a framework or chart library.
- The files are in a private S3 bucket behind CloudFront.
- Infrastructure is managed with OpenTofu, with separate development and production deployments.

If an update fails, the page keeps the last good data and an alarm sends a notification.

## Limits

- The two main benchmarks often disagree. Each runs models inside a particular coding tool, which affects the results.
- Most times are estimates. In a check against another benchmark's timings, about one in ten was off by nearly a factor of two.
- Costs are for benchmark tasks. They are useful for comparing models, not for predicting a bill.
