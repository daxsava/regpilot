Evaluation on 42 questions (36 answerable, 6 unanswerable), 2026-12-21, gpt-5.4 + gpt-5.4-mini.

| Metric                           | First draft | After repair loop | Shown to user |
| -------------------------------- | ----------- | ----------------- | ------------- |
| Answers with all citations valid | 95%         | 100%              | 100%          |

| Metric                                             | Value           |
| -------------------------------------------------- | --------------- |
| Retrieval hit rate (expected clause in top 8)      | 81%             |
| Correct refusals (unanswerable questions declined) | 83%             |
| Answer rate (answerable questions answered)        | 97%             |
| Average repair attempts                            | 0.05            |
| Average unverified statements removed              | 0.00            |
| Average / p95 latency                              | 20.3 s / 32.9 s |
| Average cost per answer                            | $0.0176         |
| Errors                                             | 0               |
