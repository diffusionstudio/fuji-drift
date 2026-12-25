# Fuji Drift · North Shore

![A blue Skyline GT-R drifting above the lake at Mount Fuji](public/og.jpg)

Take a Nissan Skyline GT-R R34 around a 3.56 km dirt circuit at the foot of Mount Fuji. Climb the cedar switchbacks, slide through the rice terraces and follow the cherry trees back to the lake.

## Play

Open the game in a desktop browser and press **Enter** to start at the yellow marker. To practice a corner, click the road just before it and hold **W** to drive.

| Action | Keyboard | Gamepad |
| --- | --- | --- |
| Accelerate | W or ↑ | Right trigger |
| Steer | A / D or ← / → | Left stick |
| Brake or reverse | S or ↓ | Left trigger |
| Handbrake | Space | Bottom face button |
| Nitro | Shift | Right bumper |

**Try a drift.** Turn in, tap **Space** and steer against the slide. Ease back onto the throttle as the car lines up with the exit.

Press **R** to recover, **Shift + R** to retry from your start or **M** to return to the map.

## Leaderboard

Finish a full clockwise lap from your chosen start within 10 minutes. The first clock starts on throttle, brake or nitro. Keep driving through the finish for a flying start on the next lap. Resetting the car starts a fresh run.

**Drift** ranks your highest score. Slide at 9° or more above 6 m/s to score each new metre of road once. Speed and angle increase the points per metre. After at least 8 metres of drifting, switch sides within 2 seconds for another 0.5×, up to 3×. Contact or a long gap breaks the combo. Faster times break ties.

**Time Attack** ranks your fastest lap, with drift points breaking ties. A lap without points enters Time Attack only.

If multiple drivers finish with identical points, drift distance and lap time, they share one rank. The public board shows one name for that result. Your personal best still shows your own name.

Laps post automatically under a generated public name. Open **Leaderboard** on the map, select the pencil beside your name and choose **Save** to update both boards. The server replays your inputs to verify each lap and keeps your best result per board. A browser cookie identifies the driver, so clearing cookies or switching devices starts a new driver.

## Development

Built with TypeScript and Three.js. The driving simulation runs at 120 Hz and samples the road under each tire.

To play locally, clone the [GitHub repository](https://github.com/diffusionstudio/fuji-drift). With Node.js 22.18+ installed, run `npm ci` and `npm run dev`, then open [Fuji Drift](http://127.0.0.1:5173/).

[Development notes](DEVELOPMENT.md) · [MIT License](LICENSE) © 2026 Diffusion Studio Inc.
