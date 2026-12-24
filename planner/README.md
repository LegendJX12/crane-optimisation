# Crane Site Planner

Draw a site, choose real tower cranes, and watch the PPVC building go up.

![The 3D playback](../docs/images/site-planner-build.jpg)

## Open it (no installation)

1. On GitHub, open `planner/CraneSitePlanner.html`.
2. Press the **Download raw file** button (the arrow at the top right of the file).
3. Double-click the downloaded file. It opens in your browser and works without internet.

You need a normal computer with Chrome, Edge, Firefox or Safari from the last two years.

## Use it, step by step

| Step | What to do |
|---|---|
| **1. Site** | Press **Draw the boundary** and click each corner on the ground. Click the first corner again to finish. You can also type a width and depth, or a list of corners. Add truck gates and areas to avoid. |
| **2. Building** | Draw the footprint and set the number of floors. It fills with PPVC units. **Remove or add single units** lets you click units in and out. |
| **3. Cranes** | Choose how many cranes and pickup bays. **Change model** opens the crane garage. Green units can be lifted, red ones cannot. |
| **4. Conditions** | Joining time, crews, trucks, working hours, rain and wind. |
| **5. Best spot** | Press **Find the best positions**, or drag cranes and bays yourself. Lock the ones that must not move. |
| **6. Build** | The job plays by itself. Change the speed, drag the timeline, or switch the camera to a crane cab or a truck. |

**Mouse:** drag to move the view, right-drag to turn it, scroll to zoom.
**Keys:** `Enter` closes a shape, `Backspace` removes the last corner, `Esc` cancels, `Ctrl+Z` undoes, `Space` plays or pauses.
**Saving:** your site is kept in the browser. Press **Save** to keep a file you can open on another computer.

![The crane garage](../docs/images/site-planner-garage.jpg)

## What is calculated, and what is assumed

The 3D view replays a calculated schedule. It is not a separate animation.

| Part | How | Source |
|---|---|---|
| Crane cycle time | Same formulas as the FYP Python engine (Zhang et al., 1999) | Tested equal to `crane_opt/` |
| Load charts | Published tables, or a curve through published points. The garage says which for every crane | Maker data sheets, linked in the garage |
| Crane clashes | A load stays 7 m from any other crane's jib, checked every second | Rule set for this app |
| Truck routes | Shortest drive that keeps clear of buildings, cranes and keep-out areas | Calculated |
| Rain | Monthly rain days 1991 to 2020 | Meteorological Service Singapore |
| Lightning | Lifting stops, plus 30 minutes to clear | **Assumed** 30 min |
| Placing time, 45 min a unit | Chosen so a Clement Canopy-size job gives its reported 10 to 12 units a day (the app gives 11.4) | **Calibrated**, BCA case study |
| Wind limit, 11 m/s gust | Lower than a crane's own limit because a PPVC unit catches the wind | **Assumed**, check the lifting plan |

**For planning studies only.** A real lift needs the maker's load chart, a lifting plan and a qualified lifting engineer.

## Put it on your website

1. On GitHub, open the repository's **Settings**, then **Pages**.
2. Under **Branch**, choose `main` and `/ (root)`, then press **Save**.
3. Wait about two minutes. The planner is then at
   `https://legendjx12.github.io/crane-optimisation/planner/CraneSitePlanner.html`

## Change the code

You only need this to edit the app. Install [Node.js](https://nodejs.org) (the LTS version) first.

```
cd planner
npm install
npm test
npm run build
```

`npm test` checks the calculations. `npm run build` writes a new `CraneSitePlanner.html`.

| Folder | What is in it |
|---|---|
| `src/engine/` | All calculations: units, cranes, routes, weather, schedule, search. No graphics |
| `src/scene/` | The 3D city, cranes, trucks and playback |
| `src/ui/` | Panels, drawing tools and the crane garage |
| `test/` | Checks for the engine |

To add a crane, copy one block in `src/engine/catalogue.js`, change the numbers, and build again.
