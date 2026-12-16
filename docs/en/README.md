# Upgrading Waste Manager

See the [user guide](../../README.md) for installation, import, cleanup and display settings.

## Bin IDs from 0.21.10

| Existing ID | New default |
| --- | --- |
| rest | residual |
| gelb | yellow |
| bio | organic |
| papier | paper |

Back up the instance and any visualizations first. Upgrading an existing instance keeps saved IDs, names, calendar files, corrections and JSON output types intact. Each start publishes additional English state paths for legacy bins. If both IDs already exist, each remains independent. Exact IDs win when resolving calendar and manual records. The widget and image paths accept either spelling.

To switch completely, check the new states, update bindings and scripts that compare JSON types, then change the configured IDs. Old paths stop updating when their ID is removed. Restore the original IDs to resume updates. No history is transferred or deleted.

## Moving from abfallmanager

Keep the old instance and project for rollback. Stop both instances. Copy only the old instance’s complete native settings to the new instance and disable automatic cleanup before starting it. Verify the dates and settings. In a copy of the VIS project, change the widget template to `tplWastemanagerBin`, the set to `wastemanager` and the instance, data bindings and image URLs to the new namespace. Preserve widget styles. Check the [migration checklist in German](../../MIGRATION.md) for all identifiers. Re-enable cleanup only when the retention period is appropriate.
