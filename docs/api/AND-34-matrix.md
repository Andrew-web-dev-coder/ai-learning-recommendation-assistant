# AND-34 final acceptance matrix

**Scope** • PR #43, merge 2f489656bfa5716cad4b3b07b949362cad16f47f. Paths under logs/ are fresh local observations. GitHub results are separately inspected remote evidence.

| Criterion | Post-merge observation | Result and evidence |
|---|---|---|
| Merge and ancestry | Main has the expected two parents. Diff against approved head is empty. No dependency, configuration or application drift. | Pass · git.log, github.json |
| Original harness | Five metrics and six HTTP tests executed unchanged. Hashes match both source submissions and prior independent evidence. | Pass · metrics.log, http.log, provenance.txt |
| F1 startup | Direct and file-only model, tariff and thresholds match. Invalid or absent rates preserve known tokens with null cost. | Pass · http.log, permanent.log |
| F2 response | 24 required fields, eight nullable. Tested omission, wrong type and null for every key. Rejected 12 additional malformed variants. Real empty, unpriced, priced and mixed snapshots validate. | Pass · extra.log, permanent.log |
| Default deny and authorization | No settings or wrong issuer returned 403. Anonymous, expired, revoked or mismatched marker returned 401. Wrong subject with role header received 403 on GET and HEAD. Designated session received 200 with no-store. | Pass · http.log, permanent.log |
| Origin, quota and parser | Cross-origin authenticated GET had no CORS allow-origin header. Wrong-origin write denied. Monitoring quota returned no-store 429 with no aggregate. Malformed, oversized and limited POSTs counted once each. | Pass · http.log, extra.log |
| Redaction and correlation | Synthetic header, cookie, identity, query, learner and provider canaries absent on exercised paths. Nine distinct generated IDs. Failed log writer did not interrupt counters. | Pass · http.log, metrics.log, permanent.log, extra.log |
| Counts and error paths | Nine closures, two successes, seven failures, four dispatches, five without dispatch. Abort and timeout included. Pending request, PATCH and reads excluded. Retry adds one send. | Pass · http.log, metrics.log, extra.log |
| Tokens and price | Mixed window had one known, three unknown and five unattempted. Two input tokens and one output gave USD 0.000004 at fixture rates. Free, invalid, asymmetric and maximum tariffs exercised. | Pass · metrics.log, http.log |
| Popularity, latency and retention | Resolved Python topic counted twice. Independent oracle checked mean, nearest ranks, sums and 1,000-row rolling window over 1,321 states. | Pass · metrics.log, http.log |
| Alerts | Both fired at equality at 25% errors and 25 ms p95, then cleared as healthy samples arrived. | Pass · metrics.log |
| Documentation | Pricing source and date, USD units, operator escalation and capture procedure present. Estimates exclude unmeasured usage. | Pass · docs/api/MONITORING.md lines 20–46 |
| Deterministic behavior | Both languages returned official next topics without inference. Four business modules fully covered. | Pass · permanent.log, coverage.log |
| Browser journeys | Python and Lithuanian diagnostic, recommendation and retry flows passed on desktop and mobile, including a corrected Lithuanian explanation. | Pass · learning.log, 6/6 |
| Post-merge gates | CI #117 and Azure container #52 passed. Four matching checkouts. Production skipped. | Pass · github.json, checkout.json |
| Live acceptance | Billing reconciliation, deployed monitoring evidence and delivery confirmation remain open. | Outside offline scope · linear.json, related.json |
