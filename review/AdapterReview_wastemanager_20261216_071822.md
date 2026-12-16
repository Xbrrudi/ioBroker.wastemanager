# Adapter Review: ioBroker.wastemanager

**Report generated:** 2026-12-16 07:18:22 CET
**Adapter:** ioBroker.wastemanager
**Version reviewed:** 0.21.10
**Repository:** https://github.com/Xbrrudi/ioBroker.wastemanager (release candidate, branch release/0.21.10)
**Previous review:** [0.21.9 review of 8 December 2026](https://github.com/ioBroker/ioBroker.repositories/pull/7288)
**Checklist version:** ioBroker Adapter Checklist V3.5
**Skill version:** 1.30.2
**Reviewer:** OpenAI Codex / automated review

## 1. Status of Previous Review Findings

- [x] Development and release instructions moved to DEVELOPMENT.md. English and German guides are linked in common.docs.
- [x] Admin JSON, custom components, manual source, validation feedback and VIS labels use eleven languages. User data is preserved.
- [x] Logs, internal errors and object definitions use English.
- [x] New default IDs are residual, yellow, organic and paper. See the compatibility exception below.
- [x] cleanup.trigger is a write-only boolean button. Existing definitions are reconciled on startup.
- [x] Visibility states are read-only boolean indicators under channels. Invalid bin IDs produce warnings.
- [x] Keyword matching uses NFC and locale-independent lowercasing.
- [x] dataSource is none. ICS data is imported into local settings. The minute timer recalculates visibility. There is no periodic file read, and local describes connectionType.
- [x] Export generated from a running test instance. Attachment to the upstream PR is a separate step.

## 2. Full Re-Review Results (Checklist V3.5)

#### ✅ PASS items

- [x] English README, user instructions, MIT license, adapter icon and localized metadata.
- [x] Adapter-core and testing updated. Lint, TypeScript, release preparation, schema associations and Dependabot configured. Existing OIDC tag deployment and nine matrix combinations retained.
- [x] Admin schema and responsive layout checks at 360, 768 and 1440 px. Import, duplicate detection, conflict choices, edit, delete, save and pagination verified in Admin 8.3.5.
- [x] Widget registration, relative sizing, live updates and layout verified in the VIS 2.20.19 editor and runtime DOM.
- [x] Local processing with no external device, credentials, discovery or network polling. No foreign project edits or object deletion. The adapter writes its own instance settings during explicit edits and cleanup.
- [x] Acknowledged updates, explicit cleanup request handling and adapter-managed timer disposal.
- [x] Isolated js-controller 7.2.5 installation with all four bins, six ICS events, one manual addition, one move and one cancellation. The export contains 37 objects including 27 states. The official objectStructure validator returned zero errors and zero warnings.
- [x] Legacy IDs, conflicting IDs, historical JSON strings, old ICS type assignments, user titles and image paths covered by regression tests.

#### 🔴 ACTIONABLE FINDINGS

#### Release verification and upstream attachment

- [ ] Verify the release tag, registry publication and live checker results after CI. Attach wastemanager.0.json to the existing LATEST PR before requesting re-review.

#### ⚠️ OBSERVATIONS

- Existing configurations retain their original type strings and bindings. Additional English paths are published unless a separate bin already owns that ID. Rewriting old paths would break saved visualizations. Migration details and rollback are in MIGRATION.md.
- VIS reported no local license. The browser test checked actual DOM geometry and widget behavior. Licensed operation was outside this test.
- The official 5.24.4 checker received HTTP 403 for download.iobroker.net. A diagnostic run with upstream repository source lists reached the other checks. Those source lists lack live version fields, causing E4035. The pre-release run also references the previous remote tree and publication (E3032, W2002, W2004, W6020). CHANGELOG_OLD.md is in this branch. W4001 is expected during admission. Historical Actions log retrieval and MX lookup were unavailable. Dependabot changes remain subject to review.
