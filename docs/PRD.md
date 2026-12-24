# PRD: Crane Site Planner

**In one line:** draw a site, pick real cranes, and watch the PPVC building get lifted into place, using the calculated schedule.

## Who it is for
- **Main user:** site and planning engineers doing early lifting studies for PPVC / precast blocks.
- **Second user:** visitors to JX's portfolio, who should understand the project in under a minute.

## Problems it solves
1. Crane and pickup positions are usually chosen by feel. This compares layouts by calculated time.
2. Load charts, truck access, crane clashes, worker time and weather sit in different documents. Here they are checked together.
3. A table of hours is hard to explain to others. The 3D playback shows it.

## What the user can do
| Step | Input | Output |
|---|---|---|
| Site | Boundary, truck gates, constraint areas | Checked site plan |
| Building | Footprint, floors, block size, weight | PPVC blocks laid out automatically, editable one by one |
| Cranes | Number of cranes and pickup bays, crane model, jib length | Live reach and load check |
| Conditions | Connection time, crews, trucks, hours, month, weather, wind limit | Work calendar |
| Optimise | One button | Best crane and bay positions found |
| Play | Speed, camera, timeline | 3D construction, waiting-time breakdown, CSV |

## Success measures
- A first-time user reaches Play in under 5 minutes from a preset.
- The crane cycle time matches the Python engine (`crane_opt/`) to 1e-6 s.
- A Clement Canopy-like case lands near its published 10-12 modules a day.
