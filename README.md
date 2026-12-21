# Report Desk (.odt → edit → PDF)

A small web app that replaces slow, heavy `.odt` report files for audit reports.
Everything runs **in the browser**. There is no server, no login and nothing is uploaded.

## What it does

- **Open an .odt report.** Big photos are made smaller automatically when the file is opened
  (for example a 38 MB report becomes a few MB), so the report opens fast and scrolls smoothly.
- **Fast and smooth.** Photos are shrunk several at a time, a progress bar shows opening, long reports only draw the pages you can see, and the app works offline once opened (and can be installed from the browser menu).
- **Bold, italic, underline.** Select words, then press **B / I / U** (or Ctrl+B / I / U).
- **Find & replace** (Ctrl+H) changes a word everywhere, for example the store name. It finds words typed in one piece; a name split by different formatting may be missed. Undo brings the old text back.
- **Photos:** ▲ ▼ move a photo up or down, **Smaller / Bigger** resize it.
- **Shortcuts.** Ctrl+S downloads the .odt, Ctrl+P saves the PDF, Ctrl+Z undoes.
- **Add photos anywhere.** Click where the photos should go, then press **Add photos** (or select a photo and press it to add below).
- **Edit HVAC charts.** Select a chart and press **Edit chart** to change the title and High / Medium / Low numbers; the chart is redrawn.
- **Edit it.** Click in any text or table cell and type. Replace a photo, add several photos at once,
  remove a photo, add or delete table rows, or copy a whole observation table.
- **Auto-save.** Work is saved in the browser every couple of seconds and listed under "Your reports".
- **Save as PDF.** The report is laid out on real pages, then printed to PDF with the browser.
- **Download .odt.** The edited report can be downloaded again as a normal `.odt` that opens in OpenOffice or LibreOffice.

## How to use

1. Open the site and choose an `.odt` file (or drop it on the page).
2. Edit. Use the toolbar for photos and tables.
3. **Save as PDF**: in the print window choose *Save as PDF*, set *Margins* to **None** and tick **Background graphics**.
4. **Download .odt** to keep a copy of the report or move it to another computer.

## Run or host it

It is a plain static site: `index.html`, `app.css` and the files in `js/`. No build step.

- **Vercel / Netlify / Cloudflare Pages:** import this repository, framework preset *Other*, no build command, output directory `/`.
- **Locally:** serve the folder with any static server, e.g. `python3 -m http.server`, then open `http://localhost:8000`.

The zip library (JSZip 3.10.1) is included in `vendor/`, so the app has no outside dependencies.

## Good to know

- Reports are saved **in the browser on that computer**. Clearing browser data removes them. Use **Download .odt** for backups.
- Page backgrounds that an `.odt` links from another computer (for example `C:\Report Manager\modelbg1crop.png`) are not inside the file.
  The app asks for that picture once, embeds it in the report and remembers it for later reports.
- Other charts and icons stored as LibreOffice-only pictures (`.svm` / `.wmf`) cannot be drawn in a browser. They are shown as grey boxes and are kept unchanged in the downloaded `.odt`.
- The "Table of contents" page numbers are recalculated from the page layout shown in the app.
- A damaged `.odt` (for example one cut short while saving) cannot be opened. The app says so instead of failing silently.

## Files

| File | Purpose |
|---|---|
| `js/1-util.js` | helpers |
| `js/2-styles.js` | reads ODF styles and turns them into CSS |
| `js/3-render.js` | draws paragraphs, tables, lists, photos |
| `js/4-paginate.js` | splits the report into pages, page numbers, table of contents |
| `js/7-chart.js` | redraws the HVAC bar and pie charts |
| `js/5-edit.js` | typing, photos, table changes, undo |
| `js/6-main.js` | open, auto-save, export, screens |
