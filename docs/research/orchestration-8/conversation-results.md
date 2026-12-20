# What a short message costs before the model sees it

Measured on 20 December 2026. [Design, failure threshold and test split](conversation-design.md). Test harness frozen at 258b6fc1. This is a local interface experiment with demo accounts.

## Decision

Keep Auto unchanged until someone turns on **Settings → Team → Quick replies**. Make **Quick** a first-level choice for one message. Offer **/progress** as an explicit local activity check. Ordinary questions still use the same provider and model. The light path requests low effort only when advertised, respects explicit Persistent, and restores normal settings and team tools for the next task. Work arriving during a short conversational turn waits with the original instructions. It cannot be swallowed by a context without tools.

## Evidence

In the scripted run each of three providers received three messages with the switch off, then the same three with it on. Each message used a new demo session with high effort selected. Counts are JavaScript string lengths of the Ensemble briefing plus the text handed to the adapter on that first turn. They exclude provider instructions, tool schemas, conversation history and billing. The baseline used the same code for measurement with the original app from Git. With the switch off an ordinary greeting retained exactly the old context. No conclusion about provider latency or answer quality follows.

| Provider | Greeting, before → on | Explicit Quick, before → now | Work, before → on |
| --- | ---: | ---: | ---: |
| ChatGPT | 22,688 → 152 | 22,997 → 169 | 9,288 → 9,288 |
| Claude | 21,033 → 149 | 21,342 → 166 | 9,229 → 9,229 |
| Gemini | 21,137 → 156 | 21,446 → 173 | 9,215 → 9,215 |

The greeting and Quick example each used the chosen model at low with zero team tools. The work example retained high effort, 32 tools and the option to delegate. A broader explicit Quick request keeps ordinary tools it might need to verify facts, with no team delegation.

On 100 identical progress polls during an open reply, the baseline entered the runtime's steering method 100 times. The candidate answered 100 locally with zero steers, extra turns or queue entries. Measured p95 of the method call on this machine was 0.021 ms. This is an in-process state lookup, excluding rendering, network, IPC and model work. The app reports what it has open. It cannot deduce whether a provider is thinking or whether a test passed.

## Failure, correction and limits

The first rule matched 25 of 30 short prompts and 25 of 30 status prompts in the developer suite. It rejected all 300 deliberate exclusions. It then **failed** on the independent CLINC test split, interpreting an acknowledgment as arithmetic. No match occurred on the 600 reserved BFCL questions or 1,000 out-of-scope examples. We removed all bare arithmetic pairs from automatic classification. The regression suite now recognizes 22 of 30 short prompts and 25 of 30 status prompts. Rechecking a known failure supplies regression coverage only.

With the revised rule fixed at d66b7f6a, 2,993 distinct CLINC validation queries and 3,074 Banking77 queries remained after cross-round normalization and deduplication. The rule recognized three greetings out of 58 potentially eligible examples. It triggered on **zero of 6,009 excluded inputs**. A purely illustrative one-sided 95% binomial upper bound is 0.050% per excluded example, assuming independent draws. The examples share intents and the distribution differs from coding, production and private assistant work. False positives are still possible. There is little evidence for broad automatic coverage. That is why a visible Quick choice matters.

The demo checks use the actual composer, store and Hub. The one-message selection action is intercepted in the demo store. The status send goes to the demo Hub. An additional in-process test verifies account selection, conversation identity, effort, queued work, media exclusions and restoration on all three providers. No credentials, videos, private conversations or provider endpoints.

## Repeat

Run `pnpm proof:conversation` in a checkout with the baseline commit and installed dependencies. For public challenges set ENS_LAB to an external writable experiment directory, run `python -B scripts/replay/lab8/pace_holdout.py` once and `pnpm proof:conversation --public`. The first command downloads only the pinned public text data if absent. Run `node scripts/visual/conversation8.mjs` on Windows for the six demo interactions. The published data descriptions are [Larson et al., November 2019](https://aclanthology.org/D19-1131/) and [Casanueva et al., July 2020](https://aclanthology.org/2020.nlp4convai-1.5/).
