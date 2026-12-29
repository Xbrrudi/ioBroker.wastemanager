# ioBroker Waste Manager

[English migration guide](docs/en/README.md) · [Deutsch](docs/de/README.md)

Waste Manager processes local waste collection calendars. It combines iCalendar (ICS) files or subscribed calendars with manual entries and publishes collection dates and display states in ioBroker. It requires no vendor-specific hardware.

## Requirements and installation

The adapter requires Node.js 22.19.0 or later, js-controller 7.0.7 or later, and Admin 8.0.0 or later. The optional widget requires VIS 2. The package includes the built Admin components and their Module Federation manifest.

Install the published package from npm. The adapter is available in ioBroker Latest.

```sh
iobroker url iobroker.wastemanager
```

The existing [iobroker.abfallmanager 0.21.7](https://www.npmjs.com/package/iobroker.abfallmanager/v/0.21.7) remains available. Switching to the new name requires a new instance and explicit migration; follow [the migration guide](docs/en/README.md) to retain dates, settings and VIS-2 projects. Do not remove the old instance.

## Configure waste types and collection dates

1. Under **Waste types**, configure each type's ID, name, comma-separated matching keywords, color and enabled status. The built-in types are residual waste, recyclables, organic waste and paper. Residual waste and recyclables are enabled by default.
2. Under **General / ICS**, choose an ICS file and review the preview. Exact duplicates are skipped. Collections for the same bin on the same day or changed collections with the same UID can require a decision. Replace, skip or add the incoming entry, and optionally apply the same decision to the remaining conflicts. Confirm the import to add the entries to the draft. You can then import more files.
3. Under **Dates / Corrections**, review imported and manual entries in one chronological list with 25 entries per page. Add, edit, move or delete individual collections. Existing manual cancellations and rescheduling entries remain visible and take effect when the calendar is calculated.
4. Select **Save** or **Save and close** in Admin to persist the draft.

The ICS importer accepts individual `VEVENT` entries, all-day and timed `DTSTART` values, folded lines and escaped text. The date portion of `DTSTART` determines the pickup day. Export recurring events as individual occurrences before importing, since the importer rejects `RRULE`. The per-file limit is 5 MB.

### Calendar subscription (URL)

In **General / ICS**, select **ICS subscription (URL)** instead of **ICS file**. Enter the provider’s HTTPS URL (a `webcal://` URL is converted to HTTPS) and the update interval in minutes (15–10080, default 1440 = daily). Save to download immediately; later downloads replace only the remote snapshot, not the retained file or the manual entries. The URL may contain a private access token; do not share it. HTTP and embedded credentials are not supported. The same 5 MB limit and individual-event requirement apply as for file import. On HTTP, timeout or format errors, the last valid snapshot for the same URL is retained, including across restart. A successfully downloaded empty calendar is valid.

Under **Dates / Corrections**, select **Load subscribed dates** after saving the URL. Editing or deleting a subscribed event creates a local manual override (move or cancellation); the provider calendar is never changed. Downloading a new snapshot keeps these overrides. They apply by waste type and original date, not by provider UID. A different provider URL does not reuse the previous URL’s remote snapshot. Switch back to **ICS file** to use the retained file again.

## Remove expired collections

Automatic cleanup runs on startup and on the first minute tick after the local date changes. It permanently removes expired ICS and manual entries while preserving other settings. When a subscription is active, only manual rows are cleaned; the inactive local file and provider snapshots are retained unchanged. Past pickup dates are excluded from the display. The default retention is one day, so a collection is removed the following day. A value of 0 removes it on the collection day, and 7 removes it seven calendar days later. Set a retention period from 0 to 365 days or disable automatic cleanup. Set `cleanup.trigger` to `true` to run cleanup immediately, including when automatic cleanup is disabled.

## States and VIS 2

The adapter exposes these states under `wastemanager.N`, where `N` is the instance number.

| States | Contents |
| --- | --- |
| `schedule.json` | Resolved schedule from imported and manual entries |
| `next.date`, `next.daysLeft`, `next.types` | Next collection date, days until collection and waste types due |
| `display.visible`, `display.types`, `display.json`, `display.count` | Visibility, waste types, widget data and the number of bins displayed |
| `bins.<id>.visible`, `bins.<id>.date`, `bins.<id>.image`, `bins.<id>.color` | Visibility, next date, legacy image path and configured color for each bin |
| `status.imported`, `status.manual`, `status.warnings`, `status.error` | Import and manual-entry counts, parser warnings and startup configuration errors |
| `feed.lastAttempt`, `feed.lastSuccess`, `feed.error` | Subscription download status (only used in subscription mode) |
| `cleanup.trigger`, `cleanup.lastRun`, `cleanup.lastRemoved` | Manual cleanup control, last run and number of entries removed |

The visibility window applies separately to the next eligible pickup of every enabled bin. A bin appears at most once, even if several pickups fall in the window. Global `next.*` states continue to refer to the nearest collection day. In **Display in VIS 2**, set how many days in advance to display bins (0–30, default 2) and the local hour to hide them on pickup day (0–24, default 18).

Add the native **Waste Manager** widget in the VIS 2 editor. It reads `display.json` through the existing VIS connection. Choose the instance, bin width and height, spacing, shadow, display mode (all bins within the period or only the next collection day), language (automatic or one of eleven languages), and what to show when no bin is due. Enable labels and independently select the bin name, date and remaining days. The native widget uses the configured color; the legacy per-bin image URLs remain unchanged. The four transparent bin images appear from left to right in this order: residual waste, recyclables, organic waste and paper. Visible bins share a baseline and hidden bins take up no space.

The SVG scales proportionally inside the VIS frame. Width, height and spacing are relative dimensions. Resize the frame in the editor as needed. New widgets start at left/top 0%, width 60% and height 35%. Existing widgets retain their styles, including pixel-based positions and dimensions. For affected projects with a frame that jumps when using percentage dimensions, see the separate [VIS 2 compatibility notes](compat/README.md) and [test report](TESTBERICHT.md).

[Development and tests](DEVELOPMENT.md) · [Earlier releases](CHANGELOG_OLD.md)

## Changelog

### 0.21.11

- Fix #21 and #22: display each active bin with its own next date within the configured period, while keeping global next-date states and legacy widget options.
- Apply configured bin colors to the shaded native VIS 2 images and add independent label switches and explicit language selection.
- Support HTTPS/webcal ICS subscriptions with a refresh interval, validated persistent cache, error status and manual overrides. Keep imported files separate.

### 0.21.10 (2026-12-16)

- Localize Admin, import and correction dialogs and VIS 2 in eleven languages. Keep calendar titles and configured names unchanged.
- Use English default bin IDs. Existing IDs and image URLs continue to work. See the [migration guide](docs/en/README.md).
- Repair existing state metadata, add channels and correct the write-only cleanup button. Report invalid IDs and use locale-independent keyword matching.
- Update dependencies, linting, type checks, documentation and CI while retaining Trusted Publishing.

### 0.21.9

- Require js-controller 7.0.7 or later.
- Complete repository metadata and responsive Admin settings.
- Use compact-mode timers and verify npm provenance in the release workflow.

### 0.21.8

- Rename the adapter, package, Admin and VIS-2 registration to `wastemanager`, without changing functionality or widget layout.
- Document migration with retained calendars, manual entries, settings and a rollback path; keep the old package available.

## License

Copyright (c) 2026 Andre Rudat <xbrrudi@gmx.de> and Abfallmanager contributors

[MIT](LICENSE)
