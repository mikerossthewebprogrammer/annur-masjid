# Restore drill evidence

Copy this template for each quarterly drill. Store it outside the primary database and redact account numbers, personal information, credentials, data keys, tokens, object contents, and detailed financial records.

## Authorization and scope

- Drill date/time (UTC):
- Operator and approver:
- Incident/change reference:
- Environment:
- Recovery-role ARN from `aws sts get-caller-identity` (account ID may be redacted):
- Snapshot tier and recovery date:
- Artifact prefix/run ID (redact if required by policy):
- KMS key alias or approved identifier (never key material):

## Restore evidence

- Restore tool/version or commit:
- Artifact format version:
- Target was new, outside `/data`, and non-symlinked: yes/no
- `COMMITTED.json` checked before artifact processing: pass/fail
- Manifest, KMS context, SHA-256, and AES-GCM authentication: pass/fail
- SQLite `integrity_check`: pass/fail
- Foreign-key violations: 0 / other
- Schema version:
- Critical counts reconciled with encrypted source report: pass/fail
- Accounting income/expense/balance reconciled: pass/fail
- Approved read-only spot checks: pass/fail/not performed
- Sanitization performed on evidence artifact: **must be no**
- Sanitization test performed on separate disposable copy: pass/fail/not performed
- Start/end time and measured RTO:
- Snapshot time, drill time, and measured RPO:

Attach redacted command output or immutable log references. Do not attach the database, manifest, validation report, or decrypted values.

## Exceptions and disposition

- Alerts or failures:
- Remediation owner and deadline:
- RPO/RTO policy met: yes/no
- Evidence artifact deletion deadline:
- Deletion verified by/date:
- Operator sign-off:
- Approver sign-off:
