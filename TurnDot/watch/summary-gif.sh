#!/usr/bin/env bash
# Selected SDK snapshots. Timing is condensed for review. The simulator clock is visible.
set -eu
cd "$(dirname "$0")/../build/journeys"
magick -delay 160 navigation/left.png -delay 135 navigation/eta.png -delay 125 navigation/new_eta.png -delay 120 navigation/closer.png -delay 100 navigation/near.png -delay 150 navigation/right.png -delay 125 navigation/reroute.png -delay 120 navigation/recovered.png -delay 170 connection/timeout.png -delay 125 connection/back.png -delay 125 all_modes/step_01.png -delay 95 all_modes/step_0{2,3,4}.png -delay 150 all_modes/step_{14,15,16,17}.png -loop 0 -layers optimize ../TurnDot-0.6.0-watch.gif
