# Assessor handoff · unsent

The supplied Office email of 2 December 2026 identifies **id23cat** as the GitHub account requiring repository read access. It permits a private repository. It does not specify an application username or grant monitoring access. The named expert and address below come from that message. No account or delivery is implied.

## Before handoff

- [x] Check GitHub repository permission. On 24 December 2026 `gh api repos/Andrew-web-dev-coder/ai-learning-recommendation-assistant/collaborators/id23cat/permission --jq .permission` returned `read`. Recheck at handoff and confirm the recipient can open the reviewed revision.
- [ ] Confirm submission arrangements with the owner. The Office deadline was Friday 4 December 2026, review 11–23 December, with late materials excluded. [AND-27](https://linear.app/andrei-yeudakimau/issue/AND-27) reports an initial submission on 3 December. Receipt and acceptance are unverified. A teacher arranges any required meeting.
- [ ] Confirm full name, official diploma title and supervisor. Keep Containerization in a separate message. Include the repository, reviewed README table, deployed application link and safe access instructions. Never include credentials.
- [ ] Complete AND-36 before replacing placeholders. Confirm externally reachable HTTPS, exact deployed SHA and individual approved OIDC access with a mapped synthetic learner. Verify anonymous denial, both course journeys and sign-out. Do not equate GitHub read access with sign-in.
- [ ] Attach redacted monitoring evidence and clearly separate mock dialogues, authorized live evidence and pending human review. Review for secrets and personal data before any owner-led delivery.

## Email draft for owner review

```text
To: Aliaksei Dzemidchuk <aliaksei.dzemidchuk@esdc.lt>
Subject: Diplom [AI assistant] [Фамилия] [Имя]

Здравствуйте!

Направляю материалы по критерию AI assistant, этап 4.

ФИО: [ФИО]
Тема диплома: [официальная тема]
Руководитель: [ФИО руководителя]

Репозиторий: https://github.com/Andrew-web-dev-coder/ai-learning-recommendation-assistant
Проверяемая версия и README с таблицей критериев: [ссылка на согласованную ревизию]
Приложение: [внешний HTTPS-адрес после AND-36]
Вход: [подтверждённый порядок входа без паролей и токенов]

В README есть ссылки на руководство, архитектуру, промпты, API и примеры диалогов.
В качестве расширенной функции представлен мониторинг запросов, задержек,
ошибок и расчётной стоимости. Результаты тестов с имитацией провайдера
отмечены отдельно.
[Добавить подтверждённые результаты внешней проверки и оставшиеся ограничения.]

С уважением,
[ФИО]
```

## Live evidence still needed

[AND-36](https://linear.app/andrei-yeudakimau/issue/AND-36) covers release, access and monitoring generally. [Render](../RENDER_DEPLOYMENT.md) and [Azure](../AZURE_CONTAINER_RELEASE.md) are runbooks. Neither proves availability. Proposed acceptance additions for owner review only:

- Capture the deployed revision, time and replica, effective tariff and alert thresholds without secrets. Exercise monitoring with anonymous, ordinary and designated sessions (401, 403, 200 no-store), inspect redaction and correlate a synthetic request. Document separate windows across replicas and reset after an authorized restart.
- Assign an operator and destination for external alerts. Require a synthetic breach, receipt timestamp, acknowledgment and recovery evidence. External delivery is absent today. Keep this blocked until an approved integration exists.

[AND-38](https://linear.app/andrei-yeudakimau/issue/AND-38) already requires separate written approval, safety review, pricing, token guarantees including failures and retries, independent real-model assessment for both courses, qualified Lithuanian review, ten overlapping externally hosted users and actual charges. Keep the retired runner disabled. Proposed clarification:

- Fix model revision, tariff source/date, reconciliation period, tolerances, approved ceilings and stop rules before testing. Separate known, missing, retried and cancelled usage. Require provider-side evidence for uncertain charges or mark reconciliation blocked.
- Record each duration, overlap, percentiles, errors and each standard response against the strict under-ten-second target. Pair results with [educational review criteria](TUTOR_EVALUATION.md#educational-review-criteria-for-a-future-authorized-assessment), reviewer qualifications and unresolved issues.

## After authorized acceptance

- [ ] Record URL, revision, release and rollback references, verification date, access steps and redacted results in README and the [matrix](ASSESSMENT.md).
- [ ] Reconcile the deployed prompt version, model, limitations and accounting coverage with the reviewed source. Leave failed or untested rows open.
- [ ] Retest links and permissions, regenerate the evidence manifest, replace draft placeholders and obtain owner review. No automatic email.
