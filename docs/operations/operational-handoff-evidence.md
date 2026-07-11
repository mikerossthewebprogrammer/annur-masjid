# Backup and security operational handoff evidence

Copy this template for production go-live or a material recovery/security rollout. Store the completed copy outside the primary database. Include references to protected evidence, not credentials, object contents, personal information, detailed financial values, or decrypted artifacts.

## Release identity

- Date/time UTC:
- Environment/project/service:
- Deployment commit:
- Change/incident reference:
- Operator:
- Independent approver:

## Required owner inputs

- External alert destination: **UNRESOLVED / value**
- Alert acknowledgement and escalation deadline: **UNRESOLVED / value**
- Primary recovery custodian: **UNRESOLVED / name and role**
- Backup recovery custodian: **UNRESOLVED / name and role**
- Session/MFA maintenance window: **UNRESOLVED / UTC window**
- Secret inventory owners and rotation dates: **UNRESOLVED / protected reference**
- Annual retention decision: **UNRESOLVED / approved value**

Any unresolved required owner input is a go-live blocker. Compliance Object Lock remains blocked until retention approval and a successful drill.

## Stop/go gates

| Gate | Result: GO/STOP | Sanitized evidence reference | Owner/remediation deadline |
|---|---|---|---|
| Node/SQLite/runtime preflight | | | |
| Railway volume identity and three schedules | | | |
| Deployment/import/migration snapshot gate | | | |
| Snapshot IAM/KMS/Object Lock boundary | | | |
| Seven daily committed snapshots | | | |
| Snapshot restore and reconciliation | | | |
| Explicit failure and dead-man alerts | | | |
| Litestream soak/latest/timestamp restore, if eligible | | | |
| Cookie/CSRF/PWA cutover rehearsal | | | |
| Dual-hash rollback compatibility | | | |
| Administrator MFA/recovery readiness | | | |
| CSP report review, if enforcing | | | |

## Recovery objectives

- Snapshot recovery point and measured RPO:
- Snapshot restore start/end and measured RTO:
- Litestream recovery point/RPO, if eligible:
- Litestream restore RTO, if eligible:
- Snapshot RPO ≤24 hours: pass/fail
- Litestream RPO ≤5 minutes when enabled: pass/fail/not eligible
- Initial RTO ≤2 hours: pass/fail

## Rollback readiness

- Prior compatible application artifact retained: yes/no
- Recovery infrastructure protected from application rollback: yes/no
- Pre-change Railway backup ID/reference:
- Independent off-site artifact reference:
- Layer-specific disable/rollback owner:
- Data rollback requires write freeze and two approvals: acknowledged yes/no
- Secret replacement verified before old-secret revocation: yes/no/not applicable

## Exceptions and sign-off

- Open exception:
- Risk and affected gate:
- Owner and deadline:
- Production acceptance: GO/STOP
- Operator signature/date:
- Independent approver signature/date:
- Next quarterly drill date and source:
- Decrypted evidence destruction deadline and verification:
- Phase Two PostgreSQL/PITR status: deferred / separate plan reference
