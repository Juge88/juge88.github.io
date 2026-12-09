# Nub Score Bug updates

The score bug checks `version.json` here every 6 hours. When `build` is
bigger than the build it's running, it downloads `url`, checks the MD5,
installs it and restarts (never during a game or race). If a new version
crashes before it has run for 90 seconds, the bug goes back to the old one.
