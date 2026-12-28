# Connecting other software to CourtStats

CourtStats writes the current game to:

    Documents\CourtStats\live.json

It is rewritten after plays, substitutions, undo, timeouts, quarter changes and game start.
Read it about once a second. If a read fails to parse, keep the last data and try again.

## Format

- `version`, `updatedAt`, `quarter` ("1" to "4" or "OT")
- `shots`: `team` (`home`/`away`), `number`, `x`, `y` (court is 860 by 520, 10 units = 1 ft), `made`, `three`, `quarter`
- `home` and `away`:
  - `name`, `color`, `logo` (data URL, if set), `score`
  - `timeouts`: `full`, `thirty`
  - `players`, in jersey number order:
    - `number`, `name`, `classYear`, `height`, `weight`, `seasonStats`
    - `isStarter`, `isOnCourt` (false means on the bench)
    - `stats`: `pts`, `fgm`, `fga`, `tpm`, `tpa`, `ftm`, `fta`, `oreb`, `dreb`, `reb`, `ast`, `stl`, `blk`, `to`, `pf`

The file is for reading only. Changes made to it are not loaded back into CourtStats.
