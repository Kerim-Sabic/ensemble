# Conversation and Gemini acceptance tests

20 December 2026. Record this before evaluating any changes. Scope is an attended desktop chat. No accounts, account probes, content from past chats, provider calls or media transfers. Use the real local Hub, synthetic sign-ins and an in-memory ACP peer.

## Bet

A narrow optional path for ordinary conversation will help more than a blanket reduction in effort. A progress question can be answered straight from local run state without stopping an active reply. A simple question can keep the person's chosen model with a lighter supported reasoning setting. A prompt asking for fewer words alone cannot guarantee less internal work. A model swap risks losing context. Max, goals, work instructions and media review should retain their intended route. Opt in for automatic handling or choose Quick explicitly for one message.

## Disproof

1. Automatic interception of even one action, approval, substantive correction, media task, goal or scheduled task in the exclusion set blocks this feature. Incorrectly claiming the remote worker is busy, done or making progress also blocks it. Count ambiguous cases missed as well as accidental interceptions. Reserve separate holdout strings before testing the implemented rule.
2. Compare provider contact, agent starts, prompts, front-loaded instruction characters and requested effort on the same messages and script across Claude, ChatGPT and Gemini. Record local status query latency across 100 calls. A status answer must require no model, no additional work, no interrupt and have p95 under 100 ms on this machine. Never infer time to a live provider's first word or the quality of an answer from this.
3. Check that a next ordinary turn gets its original model, effort, context, approval boundary and delegation tools back. Persistent remains explicit. The answer can be shorter without suppressing necessary checks. Keep normal conversation unchanged with the setting off.
4. Test Gemini sign-in, discovery, conversation resume, models and native effort values, streaming, prompts while busy, stop with an outstanding question, partial replies, offline revocation and quota exhaustion. Personally sent text must be accepted once or stay visible with its delivery state. A connection that dies between an effect and its acknowledgement must never cause an automatic duplicate. Stop cannot cause a spurious completion. Check the installed SDK's transport with a scripted peer as well as the app's provider interface. Account-side availability, quota, answer quality, real provider latency and live steering remain unknown until a separately approved trial.
5. Compare the paths through the composer in the isolated demo, with a small and a large window in both themes. Keep Quick easy to find. Flag the exact circumstances where it can take effect and when the original setting wins.

Reference on 20 December 2026 — [Google's Antigravity ACP server](https://antigravity.google/docs/ide/extensions/acp/) describes an extra prompt while one is active as steering. This is provider-specific. The [ACP prompt-turn contract](https://agentclientprotocol.com/protocol/prompt-turn) covers cancellation and terminal replies. [ACP content types](https://agentclientprotocol.com/protocol/content) have distinct capabilities for images, audio and embedded resources. Platform support for an attachment does not prove a particular model received its content.

## Public exclusion test

Freeze the implementation and score once on [CLINC150](https://aclanthology.org/D19-1131/) (November 2019, [dataset revision](https://github.com/clinc/oos-eval/tree/828f8093932c8fe6ca7936c3d2e52903b1c523de) 1 June 2021) and the reserved BFCL v4 single-turn inputs already pinned for the model study. The first developer-written examples remain a regression suite only. Neither public test is evidence that a reply is good. No model is run here.

For CLINC150, all 4,500 in-scope test messages should bypass local status. Only intents greeting, thank_you and calculator are acceptable matches for a lighter answer. Count and separately report matches among 1,000 out-of-scope messages because their intents are unknown. For BFCL use only the reserved replication inputs and reject both routes for every request. Any clear misdirected action blocks the automatic switch. Scoring the fixed rule on raw questions does not use any tool definitions or answers, and must not influence the independent sampling or scoring of function calls.
