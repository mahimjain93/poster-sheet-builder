# Poster Sheet Builder

Turn a pile of downloaded Pinterest pins into print-ready poster sheets.

- Drop in images of any size and shape
- Pick how they'll be seen (up close / on a wall / across the room) and a Sharpest ↔ Biggest slider
- Each image is sized as large as it can print without pixelating, then packed onto A3 (or A2/A4/A5, 12×18 in, 13×19 in) sheets with white gaps
- Drag images within a sheet, across sheets, to a parking area or onto a new sheet; cm rulers on every sheet
- Click an image for a floating toolbar (exact width in cm, presets, turn, move, crop reset); Ctrl/Shift-click or tick several to change them together
- **Collage**: pick images, set your wall space, and get suggested wall layouts (grid, hero + sides, masonry, gallery rows, in a line) sized to each image's resolution; preview on a wall before applying — posters stay separate prints, with a wall map page in the PDF
- Download a print PDF, an editable .pptx (PowerPoint / Google Slides / import into Canva), or save the project to continue later

Everything runs in the browser — images never leave your computer. It's a single `index.html` with no build step.

**Printing tip:** ask the print shop to print at actual size / 100%, not "fit to page".

## Import from Pinterest (optional)

The **Import from Pinterest** button lets you pick pins from your own boards and imports the full-size images. It uses small server functions in `api/pinterest/` (Vercel serverless) so the app secret never reaches the browser. Your login is kept only in an encrypted cookie in your own browser.

Setup on Vercel (Project → Settings → Environment Variables), then redeploy:

| Name | Value |
|---|---|
| `PINTEREST_CLIENT_ID` | Your Pinterest App ID |
| `PINTEREST_CLIENT_SECRET` | Your Pinterest App secret key |
| `SESSION_SECRET` | Any long random string (encrypts the login cookie) |

In the Pinterest developer portal, add this redirect URI to the app: `https://poster-sheet-builder.vercel.app/api/pinterest/callback`

Without these settings, or when the page is opened as a plain file, the button stays hidden and the rest of the tool works as before.
