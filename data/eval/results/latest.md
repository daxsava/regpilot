Evaluation on 5 questions (3 answerable, 2 unanswerable), 2026-12-21, gpt-5.4 + gpt-5.4-mini.

| Metric                           | First draft | After repair loop | Shown to user |
| -------------------------------- | ----------- | ----------------- | ------------- |
| Answers with all citations valid | 80%         | 100%              | 100%          |

| Metric                                             | Value           |
| -------------------------------------------------- | --------------- |
| Retrieval hit rate (expected clause in top 8)      | 100%            |
| Correct refusals (unanswerable questions declined) | 100%            |
| Answer rate (answerable questions answered)        | 100%            |
| Average repair attempts                            | 0.20            |
| Average unverified statements removed              | 0.00            |
| Average / p95 latency                              | 42.5 s / 76.7 s |
| Average cost per answer                            | $0.0280         |
| Errors                                             | 0               |
