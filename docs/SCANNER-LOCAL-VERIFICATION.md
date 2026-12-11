# Isolated scanner verification

This setup runs on `DEV_BRANCH` using synthetic data only. It uses the existing scanner Lambda handler, extraction adapter, review, replacement and policy-cache logic with deterministic model responses and in-memory substitutes for AWS storage. The mock exercise verifies the FamilyKit code and browser interactions. It does not model Nova accuracy, live AWS latency, or all DynamoDB condition and transaction semantics.

## Start the mock scanner

From the repository root, prepare temporary Python dependencies in PowerShell.

```powershell
$scannerDeps = Join-Path $env:TEMP 'familykit-scanner-test-deps'
python -m pip install --target $scannerDeps -r backend/FamilyKit-DocumentScanner/src/requirements.txt botocore
$env:PYTHONPATH = $scannerDeps
python -B backend/FamilyKit-DocumentScanner/tests/local_scanner.py
```

In another terminal, start only the mock Vite configuration.

```powershell
npm.cmd exec vite -- --config vite.scanner-mock.config.js --mode scanner-mock
```

Open `http://127.0.0.1:5178/scanner-mock.html`. The frontend only uses the same-origin mock proxy to `127.0.0.1:8765`. It skips production dotenv files and uses synthetic profile context. The production Vite configuration is independent. Use a fresh browser context. If the mock server is unavailable, the test page reports an error. It has no hosted scanner fallback.

Synthetic two-page PDFs are available at `http://127.0.0.1:5178/__scanner_mock/fixture/pan`, with fixture keys listed in `local_scanner.py`. The browser tests supply these files directly to the existing upload dialog. Memory is cleared when the local scanner process exits.

## Automated verification

With the Python dependency path set, run the scanner suite, including its loopback HTTP tests.

```powershell
python -B -m unittest discover -s backend/FamilyKit-DocumentScanner/tests
npm.cmd run build
git diff --check
```

For browser verification, keep mock Vite running and stop any manually started mock backend first. The test starts and stops a fresh backend. Point the executable variable at the installed Chromium browser.

```powershell
$scannerBrowser = Join-Path $env:TEMP 'familykit-scanner-browser'
npm.cmd install --prefix $scannerBrowser playwright-core --no-audit --no-fund
$env:FAMILYKIT_PLAYWRIGHT = Join-Path $scannerBrowser 'node_modules/playwright-core'
$env:FAMILYKIT_CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:FAMILYKIT_SCANNER_START_BACKEND = '1'
$env:FAMILYKIT_SCANNER_SCREENSHOTS = Join-Path $env:TEMP 'familykit-scanner-shots'
node scripts/test-scanner-mock.cjs
```

The browser test disables service workers and aborts requests outside the exact mock frontend origin. It reports observed browser timing with a simulated model delay. The test-only proof endpoint returns synthetic run and revision identifiers without returning private extraction data.
