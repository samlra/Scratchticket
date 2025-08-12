# Itchy Fingers – Scratch Royale

A playful **scratchcard casino** for GitHub Pages. Pure HTML/CSS/JS – no backend, no build step. English UI. Uses **coins only** (no real money).

## Features
- 4 ticket types (fixed price, variable prizes):
  - **Classic Match 3** – 3 identical amounts under 9 fields wins
  - **Lucky Numbers** – match *your numbers* with *winning numbers*; prize beside each match
  - **Symbol Hunt** – reveal a target symbol multiple times to reach higher tiers
  - **Three in a Row** – 3 identical symbols in a line; each line pays
- **Scratch-to-reveal** canvas overlay, auto‑reveal at ~70% scratched
- **Sounds**, with mute toggle (WebAudio, no files)
- **Coin economy**: start balance 200; each ticket has a price; winnings add coins. If balance hits 0, it auto‑refills to start balance. Manual reset button included.
- **Local multiplayer**: add players, switch between them
- **Leaderboard & statistics**: games, win rate, spent, won, biggest win, net
- **Export/Import** JSON: share scores between browsers without a server
- Responsive, mobile‑friendly, dark‑green / wine‑red / gold casino look

## Deploy on GitHub Pages
1. Create or use your repo, e.g. `samlra/Scratchticket`.
2. Copy these files to the repository root:
   - `index.html`
   - `styles.css`
   - `script.js`
   - (optional) this `README.md`
3. In GitHub: **Settings → Pages → Build and deployment → Source**: select **Deploy from a branch**, then Branch `main`, Folder **/(root)**.
4. Wait a minute for the build, then open the Pages URL.

## Customize
Open `script.js`:
- `GAME.START_BALANCE` – start coins
- Ticket settings in the `TICKETS` array:
  - `price`
  - generator distributions (payout multipliers & weights) for each ticket
- Colors are CSS variables at the top of `styles.css`.

## Notes
- Data is stored in `localStorage` under key `ifsr_state_v1`.
- Leaderboard names are editable inside the modal.
- Import expects a file previously exported by the app.
- No external assets required; the scratch texture is generated in‑browser.
