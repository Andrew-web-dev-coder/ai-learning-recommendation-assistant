# Cloud assessment checklist

Source is the official three-page **Cloud – Diploma Project Knowledge Base** PDF supplied for AND-13. Page numbers refer to the printed PDF pages. Mark an item complete only after collecting the cited evidence. Repository preparation establishes the implementation path. Live deployment and results remain pending.

| Criterion | Work and completion evidence |
| --- | --- |
| M1 · p. 1 · Deploy, configure and operate in cloud | Deploy the approved Linux B1 release. Capture resource inventory, deployment record, operator verification and recovery timestamps. |
| M2 · p. 1 · Cloud component reachable at a public URL or IP | Test same-origin UI and API from an independent network. Capture HTTPS, generic readiness, anonymous API denial and invited assessor access. |
| M3 · p. 1 · Reproducible deployment and configuration documentation | Replay the [release guide](AZURE_CONTAINER_RELEASE.md) with a second operator or from a clean authorized environment. Record any manual inputs without their values. |
| M4 · p. 1 · At least one managed cloud service | Show Flexible Server inventory and verify the application actually persists attempts and decisions there. |
| M5 · p. 1 · Cloud-native sensitive configuration and no committed credentials | Show Key Vault runtime references and managed-identity authorization. Review repository and CI evidence for secret exposure. |
| M6 · p. 2 · Visible Git history and all cloud architecture/resources documented | Link the merged commit, architecture diagram and complete Azure resource inventory. |
| M7 · p. 2 · Secure availability during evaluation | Verify external availability for the assessment window, private PostgreSQL, minimum TLS, site access settings and protected deployment access. |
| M8 · p. 2 · No unnecessary paid resources during or after evaluation | Compare usage and inventory to the approved cost model. Obtain and document an owner-approved retain/teardown decision. |
| X1 · p. 2 · Full-stack containers or orchestration and reliable CI/CD | Show the Node 24 image build, container browser checks, protected release approval, immutable digest, smoke test and rollback procedure. |
| X2 · p. 2 · At least two different managed services | Demonstrate active use of PostgreSQL and Key Vault. Include ACR managed identity pull evidence as supporting material. |
| X3 · p. 2 · IaC provisioning and configuration | Review Bicep and a redacted `what-if`. Record the authorized apply and prove a repeat run converges against the same approved inputs. |
| X4 · p. 2 · Cloud monitoring/logging, appropriate automatic restart or autoscaling, and fault tests | Capture metrics and sanitized logs, automatic app process recovery, isolated readiness degradation, persistence and a test restore. Record the single-instance interruption and re-login behavior. |
| X5 · p. 2 · IAM, least privilege, cost optimization and security documentation | Show separate operator, runtime and release roles, private verified TLS, runtime SQL permission denials, rate/ownership checks and actual billable meters. |
| X6 · p. 2 · Redacted cloud evidence | Index screenshots and equivalent records by date and release digest. Remove credential values, callback queries, tokens, cookies, connection strings and assessment data. |
| X7 · p. 2 · Scripts/configuration for full reproducibility | Record a clean environment replay from Bicep, the tested image digest, ordered SQL, reference seed and documented secret/identity bootstrap. |

The penalties on pp. 2–3 cover unreachable deployments, absence of managed services, missing setup documentation, exposed credentials, unsupported technology, failure after restart or deploy, hardcoded local paths or missing environment configuration, and avoidable cost. Check each before submitting evidence. Neither a proposed design nor local CI establishes the final grade.
