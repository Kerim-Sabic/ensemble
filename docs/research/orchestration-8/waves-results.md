# More hands for different jobs

20 December 2026. Keep a planner for explicit, separately checkable work. **Do not grow every team.** Four of 640 held-out schedules lost time against three workers even before startup. With large startup costs the pooled result reversed. The experiment passed the [precommitted preview threshold](waves-design.md) only for simulated work. It did not establish that independent models actually finish faster or achieve better answers. The [quality test](bfcl-results.md) remains negative.

## Results

The unit of comparison is a complete 32-job schedule. There are 128 new schedules per family. Total work and acceptance were identical in all nominal arms, 20,480 starts and 20,480 verified results per arm. The sizes hide independent 0.5 to 1.5 duration multipliers. Times below are relative units. Savings use paired ratios of total times, with 95% percentile intervals from 10,000 stratified resamples of whole workloads, seed 81220. Per-family intervals are descriptive.

| Family | Mean peak | Time chosen | Saved against three at the same priority | Saved against width 32 |
| --- | ---: | ---: | ---: | ---: |
| Independent | 19.25 | 12.97 | 78.28% [77.82, 78.73] | −0.11% |
| Chain | 1.00 | 173.31 | 0% in every case | 0% |
| Joins | 6.91 | 45.39 | 35.55% [34.55, 36.55] | −2.99% |
| Contended file | 3.70 | 122.39 | 2.15% [1.73, 2.58] | −2.23% |
| Mixed | 4.90 | 52.61 | 16.51% [14.58, 18.48] | −2.41% |
| Equal family mix | 7.15 | 81.34 | **17.27% [16.88, 17.66]** | −1.31% [−1.49, −1.13] |

| Available width | 1 | 2 | 3 | 4 | 8 | 16 | 32 | Selected |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mean finish | 176.13 | 116.07 | 98.32 | 90.72 | 82.45 | 80.41 | 80.29 | 81.34 |

Three workers in arrival order took 100.07 units. The chosen policy saved 18.72% [18.35, 19.11]. Replacing estimates with equal sizes gave 81.30 units. The difference of −0.04% [−0.27, 0.20] does **not** justify asking a model for precise estimates. The cheap rule is to leave sizes equal unless there is a clear reason to distinguish them. We did not measure a perfect-duration oracle. Selection forecasts require no new model call. They assign each job to a worker assumed equally capable and predict the cost of a schedule with instant replenishment. A person reviewing each group, a slow checkout or a slow sign-in may add considerable time.

Startup added on the serial path once per extra worker at peak concurrency, assuming reuse.

| Assumed cost as a fraction of the median job | Saved vs three | Saved vs maximum width |
| --- | ---: | ---: |
| 0.1 | 14.67% [14.34, 15.01] | 2.30% [2.13, 2.47] |
| 1.0 | **−6.89% [−7.50, −6.27]** | 20.47% [20.14, 20.80] |

A real contention check used 88 earlier nonmerge Git changes in 11 consecutive groups of eight. There were 111 same-file precedence pairs. Equal unit costs yielded totals of 88, 64, 59 and 58 units at widths one through four, then **no further improvement**. Charging each unit by its number of files up to ten gave 570, 456, 448, 448. With equal sizes the selected width was one twice, two four times, three four times and four once. Weighting by file count never chose above three. Dependencies between different files, edits before a commit, runtime, accuracy and real billing are unobserved. This is a ceiling from one repository, with no independent generalization claim.

## What broke

* Development initially had 12 starts against 18 in another ordering. An exhausted harmless failure silently kept its files locked. Separate retirement and uncertainty fixed it before confirmation. The 80 development schedules are excluded.
* With independent damage to one in four attempts, the selected policy made 21,594 starts, 5,372 failed checks and 16,222 verified results. When jobs in groups of four shared a failure that survived retries, 19,790 starts produced only 12,860 verified results. The solo and small team had the **same** counts and cost in both cases. More workers did not fix shared errors.
* Losing one acknowledgement per plan left 640 uncertain units alone and 11,635 verified. New starts respected a shrinking ceiling of four, then one, then three, with existing work allowed to finish. All 20,480 pressure cases at job level were delivered. Stopping at the first boundary after four starts cancelled 3,917 of 5,016 started jobs under the planner, versus 1,022 of 2,564 for width three. A wider team can lose more in-flight work. Time, cost and coordination of cancelled model work are real risks.
* No scheduled overlap on the declared files, duplicated accepted job or false pass was seen in the guarded simulation. Disabling checks detected 48,199 conflicting pairs and 5,089 false passes in the two negative controls. The verifier compares a sorted list and the multiplicities of its inputs. Real criteria are often incomplete. A job can be wrong while a test passes.
* This simulation cannot check staleness of real workers, sign-in limits, usable disk space or actual edit isolation. Those are separate integration requirements. Branch separation alone is no sandbox.

## Repeat

From a checkout including the history of `0af96f85`, install the repository dependencies, use Python with NumPy and set `ENS_LAB` to a fresh directory outside the checkout. Run `pnpm proof:waves`. The two programs at `a4a80c19` follow the registered design at `6b776c24`. TypeScript generates the schedules, runs the workload and injects faults. Python regenerates inputs, checks the nominal answers with a separate placement algorithm, checks fault accounting, rebuilds Git constraints using a separate Git command and produces `waves-test-summary.json`. These are two implementations by one author. Independent human or other-model replication remains outstanding.
