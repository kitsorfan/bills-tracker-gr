# Bills Tracker

[Ελληνικά](README.el.md)

A desktop app for Windows and Linux that keeps track of Greek household bills: electricity, water, fuel, internet and mobile. It reads electricity bill PDFs, shows what you use and what it costs, and keeps everything in **one JSON file that you choose**. The interface is in Greek and English.

![Overview](docs/overview-en.png)
![Electricity](docs/electricity-en.png)

## Privacy

There is no account and no server, and the app does not upload your data. Bills are read on your computer. The example data in `demo/` is made up.

## Using it

- **First run:** create a new data file, or choose "Try it with examples" to look around first. The language follows your system; change it on the first screen or in *File & settings*.
- **Electricity:** drop bill PDFs anywhere on the window. Each bill opens in a review form with consistency checks, and nothing is saved until you click "Add". Bills you already have are detected and skipped.
- **Water, internet, mobile:** entered by hand. Past months of a fixed-price connection can be filled in all at once.
- **Fuel:** enter each refuel. The trip-counter km you enter are saved on the previous refuel, which gives the consumption.
- **Excel:** tables with recognisable Greek headers can be imported from the settings.
- **Saving:** automatic. Before a save, the previous version is copied to `<name>-backups/`, at most once an hour. If another program changes the file, saving stops and you choose which version to keep.

## Supported electricity bills

| Supplier | Layouts checked |
|---|---|
| Volton | 2024, 2025 |
| Ζενίθ (Zenith) | 2025, settled and estimated bills |
| Elpedison | 2025 |
| Eunice | 2025–2026 |
| nrg | 2026 |
| any other, e.g. ΔΕΗ (PPC) | generic reader: a best guess, so always check the values |

## Development

Needs Node.js 22 or newer.

```bash
npm install
npm run dev          # app with hot reload
npm run typecheck
npm test
npm run dist:win     # installer and portable .exe, in dist/
npm run dist:linux   # AppImage and .deb; run it on Linux
```

- `src/core/`: data model, statistics, PDF parsers, Excel import and translations. Plain TypeScript, no Electron.
- `src/main/`, `src/preload/`: Electron: files, dialogs, reading PDF and Excel.
- `src/renderer/`: the React interface, with ECharts.

Set `BILLS_TRACKER_USER_DATA=<folder>` to run with separate settings.

### Adding a supplier

1. See what the PDF contains: `npm run dump-pdf -- "<bill.pdf>" "<output folder>"`.
2. Copy a parser from `src/core/pdf/parsers/` and register it in `src/core/pdf/index.ts`.
3. Run the tests against your own bills. `BILLS_DATA_FILE` is optional: a data file with those bills already imported and checked.

```bash
BILLS_PDF_DIR="<folder with PDFs>" BILLS_DATA_FILE="<data file>" npm test
```

**Never commit real bills, or text dumped from them.** They contain names, addresses, supply numbers and payment codes. `.gitignore` blocks PDF, Excel and CSV files, but not text dumps.

### Translations

The Greek text is the key: `tr('Πάγιο')`. The English is in `src/core/en.ts`, and a test fails when a translation is missing.

## How the numbers are counted

- **Electricity cost** is the sum of the charges. Deposits and carried balances are left out.
- **Estimated (ΕΝΑΝΤΙ) bills** are not counted in the statistics, because the next settled bill covers the same period.
- **Monthly charts** spread each bill over the days it covers. Months with partial data are faded.
- **Fuel consumption** is the litres of a refuel divided by the km until the next one. A top-up without km counts together with the refuel before it.

## License

[MIT](LICENSE) © Kitsos Orfanopoulos, [www.kitsorfan.com](https://www.kitsorfan.com)
