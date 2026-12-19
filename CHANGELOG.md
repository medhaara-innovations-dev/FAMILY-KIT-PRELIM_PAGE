# Changelog

Last verified: 2026-11-22.

## Unreleased

- Identity & Personal now shows title-only cards for All Family and available document summaries for individual profiles.

- Added the developer and AI contributor documentation set, covering architecture, contracts, AWS resources, design, and operating procedures.
- Documentation milestone: completed the PIN and Family Members source comparison, verified executable parity, and recorded Git commit `6e8eb4303e84bf057dbe6da250442d146cc7cf58` as the approved development baseline. Closed both formatting-only discrepancies. Recorded the open security backlog, code rollback limits and future testing requirements. See [AWS infrastructure](docs/07-AWS-INFRASTRUCTURE.md#lambda-source-reconciliation) and the [roadmap](docs/14-ROADMAP.md#security-remediation-backlog).

## Observed repository baseline

- `da84351` — Headers semi bold. Amplify reported a successful build for this commit.
- `8c54d56` — Log profile pictures Lambda initialization.
- `fc69402` — Track FamilyKit Lambda backend source and dependencies.

Needs verification: formal version and release history. These commit references identify the observed baseline. See the [deployment guide](docs/11-DEPLOYMENT-GUIDE.md).
