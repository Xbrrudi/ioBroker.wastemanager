# Development and tests

```sh
npm ci
npm ci --prefix src-admin
npm run build:admin
npm ci --prefix src-widgets-jsvite
npm run build:widgets
npm run lint
npm run typecheck
npm test
npm run check
npm run test:package
npm run test:integration
# Optional standalone visual check (requires Chromium):
npm run test:widget-render
npm run preflight:widgets
npm pack
```

The GitHub Actions test workflow validates the package and tests installation, startup and shutdown with js-controller 7.2.5 on Node.js 22, 24 and 26 across Ubuntu, Windows and macOS. The additional `npm run test:browser` and `npm run test:controller` checks use a separate installation pointed to by `IOBROKER_TEST_ROOT`, with Admin 8.3.5 on `127.0.0.1:18081`, js-controller 7.2.5 and a Waste Manager test instance. These checks modify the test instance configuration. Reports go to `TEST_OUTPUT_DIR` or `test-results/`. `test:widget-render` independently renders the widget in Chromium and checks screenshot pixels, dates and labels. Set `CHROMIUM_PATH` to an installed executable and optionally `TEST_OUTPUT_DIR` to retain the screenshot. See the [test report](TESTBERICHT.md) for previous results.

## Releases

See the [release procedure](RENAME-RELEASE.md). Keep `release.yml` disabled in GitHub Actions. Releases use `test-and-release.yml`.


The tag-triggered release workflow checks version metadata, tests, builds, schemas and package contents before publishing the verified archive through npm Trusted Publishing and attaching it to the GitHub release. For a partial workflow failure, use **Re-run failed jobs** to reuse the verified archive from that run. If the npm version already exists, the workflow checks its integrity against the archive.


Use the adapter-dev translation command to maintain the Admin dictionaries. Review the separate VIS dictionaries and run the language tests before building. The release-script dependency supports local release preparation only. The tag workflow is the sole publisher.
