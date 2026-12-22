<p align="center">
  <img src="assets/icon.png" alt="CourtStats logo" width="360">
</p>

# CourtStats

Fast, single-game basketball stat tracking for Windows. Pick a player, tap what happened, and tap the court for shots.

> **Coming soon:** CourtStats for **football** and **baseball/softball**.

## New in 1.1

- **Live on the web.** Sign in, click **Go online** and your game appears on the MRP website.
- **Gamecast.** A 3D-style court with shot arcs, the latest plays, team stats and a box score.
- **Multiple live games.** Each matchup gets its own page.
- **Automatic cleanup.** Ending a game while online removes it from the site.
- **Automatic updates.** The app downloads new versions and installs them when you close it.

Going online needs an invited account. Offline tracking works without one.

## Features

- High school court with a 19′9″ three-point line and automatic 2PT/3PT detection
- Makes, misses, assists, rebounds, free throws, steals, blocks, turnovers and fouls
- Substitutions, timeouts and undo
- Team numbers shown on the side each team is attacking
- Live stats window with box score, team stats, play-by-play, shot charts and scoring runs
- Printable game report (or save as PDF) with box score, team stats and shot charts
- Queue a second game for doubleheaders

## Install

1. Download the latest `.exe` from the **Releases** page.
2. Run it. If Windows shows “Windows protected your PC”, click **More info → Run anyway** (the installer is not code-signed).

## How to use

1. Enter both rosters, mark five starters per team and click **Start Game**.
2. Tap a player number, then choose what happened.
3. For a shot, tap the court, then choose **Make** or **Miss**.
4. Click **Save / Transition** to print the report or move to the next game.

## Run from source

Requires [Node.js](https://nodejs.org/) (LTS).

```bash
npm install
npm start
```

## Built with

JavaScript and Electron.
