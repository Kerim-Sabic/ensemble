# Additional roles failed the main test

20 December 2026 · [Registered test](protocol.md) · [Inference](inference.md) · [Decisions](decisions.md) · [Recorded measurements](../../../scripts/replay/observations)

**Decision. Keep the single-worker option and do not turn automatic fan-out on.** An observable failure was a good reason to try again. The evidence does not justify paying for specialists on ordinary tasks. Getting a reliable check is more valuable here than increasing the default number of voices.

## The primary comparison

We used the [Berkeley Function Calling Leaderboard v4](https://gorilla.cs.berkeley.edu/leaderboard.html), a pinned [four-family subset](https://github.com/ShishirPatil/gorilla/tree/6ea57973c7a6097fd7c5915698c54c17c5b1b6c8/berkeley-function-call-leaderboard/bfcl_eval/data) and its [Python AST checker](https://github.com/ShishirPatil/gorilla/blob/6ea57973c7a6097fd7c5915698c54c17c5b1b6c8/berkeley-function-call-leaderboard/bfcl_eval/eval_checker/ast_eval/ast_checker.py), all accessed 20 December. A correct result passed the reference values and operation-count checks via the local adapter. No external operation was executed. The testing unit was a unique question. We reserved 80 cases for development and 320 for this test, equally divided among one or many available tools and one or many calls. Zero exact development duplicates, zero duplicate test signatures. Near duplicates and training contamination remain possible.

The two local GGUFs made 1,600 development and 6,400 test proposals using fixed prompts, seeds and sampling settings. We ran no subscription account. Each model had its own policy selection. Freeze b30982c5 selected the 8B model with thinking enabled and a solo strategy that takes a second sample on apparent schema failure. The alternative uses up to four additional specialized proposals **in sequence**, stopping on the first apparent success. The [separate concurrency trial](parallel-design.md) measures elapsed performance. All rows below share a ceiling of 8,192 tokens per task. Spans include the full repeated prompt and all output, including failed attempts. Codes in the ledger allow the same attempts to be used by several policies.

| 8B policy | Passed of 320 | Requests | Tokens consumed | Correct answer available | Correct answer discarded |
| --- | ---: | ---: | ---: | ---: | ---: |
| First attempt | 277 | 320 | 253,119 | 277 | 0 |
| Solo with one retry, chosen in advance | 290 | 346 | 275,009 | 290 | 0 |
| Adaptive roles, chosen in advance | 296 | 358 | 286,157 | 296 | 0 |
| Solo with up to four retries, chosen afterward | 298 | 363 | 290,378 | 298 | 0 |
| Independent roles up to 2 | 291 | 640 | 509,012 | 294 | 3 |
| Independent roles up to 3 | 294 | 946 | 740,978 | 304 | 10 |
| Independent roles up to 4 | 297 | 1,205 | 923,425 | 304 | 7 |
| Independent roles up to 5 | 299 | 1,390 | 1,042,984 | 304 | 5 |
| Independent samples up to 5 | 296 | 1,415 | 1,026,882 | 302 | 6 |

* The adaptive strategy passed 92.50% (Wilson 95% interval 89.08–94.91%), versus 90.63% (86.93–93.35%) for the preselected solo. Eight wins, two losses and 310 ties. The difference was +1.875 percentage points, paired interval 0.00 to +3.75, exact two-sided p = 0.1094. This missed the 3-point minimum and the significance gate.
* It consumed **4.05% more** tokens than the preselected solo (paired ratio 95% interval 1.017–1.068). It lost two net tasks to the best observed solo, with one win and three losses. Selection on the test set makes the latter an optimistic comparison. Equal ceilings do not make these equal expenses.
* Against the fixed trio it passed two more cases for 38.62% of the tokens (36.56–40.89%). This met the prespecified aggregate cheaper-at-similar-quality criterion for that comparator only. The comparison against the strongest single-worker alternative did not.
* By family, wins versus losses against the preselected solo were 0–0 for simple, 2–1 for multiple tools, 2–1 for parallel calls and 4–0 for parallel calls with multiple tools. Simultaneous lower bounds were −6.15, −8.49, −8.49 and −5.24 points. **No family cleared the −5-point safety margin**, even the one with zero disagreements. An absence of detected harm is insufficient.
* These are stratified, paired 10,000-draw percentile intervals. For fewer than five discordances in either direction, the decision also uses a conservative exact lower bound, described in [statistics8.py](../../../scripts/replay/lab8/statistics8.py). The secondary comparisons are exploratory. Twelve of 3,200 8B test generations hit their output limit and were kept as failures.

## Where the extra work went

Adaptive 8B stopped at one request on 294 cases, two on 17, three on seven, four on one and five on one. Its 358 attempts included 43 visible schema failures. On **19 of 320** tasks the selected answer passed the visible check but failed the hidden one. A schema check cannot certify a correct target or value.

With the fixed trio, 514 of 946 attempts repeated a parsed proposal. Those repeats used 383,863 tokens. With up to five roles, 920 of 1,390 repeated a proposal for 657,564 tokens. Independent votes sometimes gave useful confirmation. The counts measure repeated results and cost, not the counterfactual number of avoidable edits. Mean pairwise error correlation was 0.483 across the ten 8B role pairs, range 0.363–0.602. With a full 25,600-token cap, expanding from three to five raised the available correct answers from 306 to 308, and the delivered count from 295 to 300. It cost 760,057 versus 1,290,326 tokens.

The 4B model behaved differently. Its adaptive policy passed 275 of 320 (Wilson 81.70–89.32%) with 175,954 tokens. Its development-selected solo passed 267 with 647,990. Ten gains and two losses give +2.5 points (0.625–4.69), exact p = 0.0386. That, too, was below the required effect. The best hindsight solo also passed 267, using 271,811 tokens. Mean role-pair error correlation was 0.763. A favorable result on this smaller model cannot justify automatic swarming on stronger providers.

## Reproduce

For a quick offline recomputation run `pnpm proof:bfcl`. The second implementation in Node verified all four ledgers, 8,000 measurements, 165 policy and budget combinations and 21 paired comparisons. It did not regenerate labels. An independent human or second model-family review remains outstanding.

For a fresh run use Python 3.12, [pinned requirements](../../../scripts/replay/lab8/requirements.txt) and llama.cpp server b49650adb on PATH. Use a new external folder, enough room for the two weights and at least 8 GB of headroom. The example uses Windows and one Vulkan device. Match the NVIDIA index to that device, or omit both variables for CPU. Resource and deadline checks can stop an experiment. Keep partial records. Do not count an incomplete run.

```powershell
$env:ENS_LAB = Join-Path $env:LOCALAPPDATA "EnsemblePublicRun"
$env:ENS_LAB_DEVICE = "Vulkan1"
$env:ENS_LAB_NVIDIA = "1"
$env:PYTHONUTF8 = "1"
$root = "scripts/replay/lab8"
python -m pip install -r "$root/requirements.txt"
python -B "$root/assets.py" inputs scorer 4b 8b
python -B "$root/test_design.py"
foreach ($split in "dev", "test") {
  foreach ($m in "4b", "8b") {
    python -B "$root/collect.py" $m $split
    if ($LASTEXITCODE) { throw "Collection failed" }
  }
  python -B "$root/analyze.py" $split
  if ($LASTEXITCODE) { throw "Scoring failed" }
  node scripts/replay/crosscheck-bfcl.mjs $split
  if ($LASTEXITCODE) { throw "Cross-check failed" }
}
```

This is a controlled, local test of structured tool selection. It cannot establish a universal advantage, compare commercial assistants, or certify the price, quality or speed of a live provider. Model cards checked on 20 December 2026 are [Qwen3-8B-GGUF](https://huggingface.co/Qwen/Qwen3-8B-GGUF) and [Qwen3-4B-Instruct-2507](https://huggingface.co/Qwen/Qwen3-4B-Instruct-2507). The smaller model used [Unsloth’s Q6_K conversion](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF).
