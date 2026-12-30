Follow [the shared agent instructions](../AGENTS.md) and [contribution rules](../CONTRIBUTING.md) for Ensemble.

For implementation, trace the user request to the actual effect. Reproduce the failure, make a focused change and add a regression test. Use demo data. Preserve user control, project boundaries and existing model and tool choices.

For review, look for one realistic counterexample. Check whether the agent still understands changed wording, stops on refusal, preserves failed checks in handoffs and requires independent approval of the current work. Flag tests that only match a phrase, mock an unverified provider response or hide a failure. Tie each finding to an affected user action and a way to reproduce it.
