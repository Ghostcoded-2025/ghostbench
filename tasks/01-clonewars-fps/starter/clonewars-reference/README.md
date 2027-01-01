# Clone Wars reference (read-only)

Vendored snapshot from `clonewars-game/` on [Ghostcoded](https://github.com/tannerwoodrum/Ghostcoded) at commit **`fbb1d9b14712177c558ea25aef6c7ee25d632bf0`**. For **benchmark task 01** only—use for mechanics and feel, not as a starter scaffold.

- **2D canvas multiplayer game** (client + `server/`). Multiplayer server code is **context only**; the benchmark asks for a **new single-player 3D FPS**.
- **Deployment / env values** in this tree use placeholders (`YOUR_*`). Do not commit real keys or project URLs.
- **33 PNG sprites** are not included; see [ASSETS-NOT-INCLUDED.md](./ASSETS-NOT-INCLUDED.md). Build **new 3D assets via Blender** per the task prompt.

Upstream layout: `shared/` simulation, `client/` Vite canvas UI, `server/` Socket.io rooms. See original [DEPLOY.md](./DEPLOY.md) for how production was wired (scrubbed).