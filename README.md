# Letter League Move Finder

A React web app for exploring high-scoring Discord Letter League plays. Enter the board, add your rack, choose Classic or Wild scoring, and select a ranked move to preview or apply it.

## Run locally

On Windows, double-click `start-app.bat`, which starts Vite and opens the app in your browser. Or run:

```sh
npm.cmd install
npm.cmd run dev
```

Vite prints a local URL to open in your browser. Build a production bundle with `npm run build`.

## Deploy to Vercel

Import this project into Vercel. The included `vercel.json` builds the Vite app into `dist` and routes SPA paths to `index.html`. Production builds hide word removal and multiplier layout editing; those controls and file-writing endpoints are available only with `npm run dev`.

## Notes

- Move totals include the main word and each crossing word. The seven-tile bonus requires seven newly placed tiles in one consecutive run; it is 50 points, or 10 if one of those tiles is a blank.

- The board starts with the 27×19 opening multiplier layout and grows with neutral squares beyond it.
- In the Vite development app, use **Edit multipliers** to set or clear any square. Edits save to `public/custom-premiums.json`, mirror across the center by default, and feed directly into move scoring. The file is included in production builds and shared with users of that deployment.
- When opening an older project, edits saved in the browser are copied into the shared multiplier file if it is empty.
- Classic scoring uses the printed value for old tiles and applies premiums only to newly placed tiles. Wild scoring carries letter and word boosts forward to the affected tiles' displayed values.
- The bundled word list is from [vike256/Wordbot](https://github.com/vike256/Wordbot), whose README attributes it to [wordnik/wordlist](https://github.com/wordnik/wordlist). Word acceptance can differ from Discord's in-game dictionary.
- In the Vite development app, use the **×** beside a suggested word or one of its secondary words to remove it from `public/words.txt`, or type any word into the manual removal field. Removed words are excluded from future searches. The untouched original list is backed up as `words.txt.original.bak`.
- Board, rack, and scoring mode are saved in local browser storage. Dictionary lookups run on-device.
