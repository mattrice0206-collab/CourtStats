# CourtStats — Basketball Stat Tracker

A real desktop application (not a website) for fast single-game basketball tracking.

Built with **JavaScript + Electron**. Produces a proper Windows `.exe`.

## Features

- Fast input: select player number → tap court location → choose action
- Auto detects 2PT vs 3PT from where you clicked
- Make / Miss → Assist or Rebound flow
- Full box score, play-by-play, shot chart, quarter scores, scoring runs
- Looks and feels like a broadcast tool


## NFHS Rules Applied

- **Timeouts**: 3 Full (60s) + 2 Thirty-second per team in regulation.  
  One additional full timeout is given to each team when overtime starts.
- **Fouls**: Players foul out after **5 personal fouls**. Box score highlights players with 4 fouls (warning) and 5+ (OUT).
- **3-Point Line**: High school distance (19'9") is used for automatic 2PT/3PT detection.
- **Starters / Substitutions**: Select 5 starters before the game. Only on-court players appear for live tracking. Use the Sub button to swap players.


## How to get the .exe (Windows)

### Option A — Quick (recommended)

1. Install [Node.js](https://nodejs.org/) (LTS version) if you don’t have it.
2. Open a terminal / PowerShell **inside this folder**.
3. Run:

```bash
npm install
npm start
```

This launches the real desktop app immediately.

To build the installable `.exe` and portable version:

```bash
npm run dist
```

After it finishes, look in the `dist` folder:
- `CourtStats Setup x.x.x.exe` → full installer
- `CourtStats x.x.x.exe` → portable (no install needed)

### Option B — Just run without building

```bash
npm install
npm start
```

## Project Structure

```
CourtStats-App/
├── main.js          ← Electron main process (the actual app window)
├── package.json     ← Dependencies + build config for .exe
├── src/
│   ├── index.html
│   ├── styles.css
│   ├── app.js       ← All tracking + stats logic (pure JS)
│   └── preload.js
└── assets/          ← Put an icon.ico here if you want a custom icon
```

## Notes

- This is a real desktop application. Electron is the same technology used by VS Code, Discord, Slack, Notion, etc.
- Data is saved automatically in the app’s local storage.
- You can export the full game as JSON from the “More” tab.

---

If you want changes (clock, substitutions, better 3-point geometry, season mode, etc.), just tell me.

## App icon (.exe icon)

1. Create a square image (256×256 or 512×512 PNG) of your logo.
2. Convert it to `icon.ico` (use https://convertio.co/png-ico/ or similar).
3. Put the file at: `assets/icon.ico`
4. Run `npm run dist` again.

A starter SVG is in `assets/icon.svg` if you want to design from that.

## Team logos (in the app)

On the setup screen, click the **Logo** box next to each team name and pick an image file (PNG/JPG). Logos show on the scoreboard during the game and are saved with the game data.
