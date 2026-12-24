# Watch Lens

**See inside every tick.** — [日本語](README.ja.md)

A browser-based learning tool for building a mechanical watch from parts, then stepping it forward and backward one beat at a time to see how force travels through it. It is a sibling of [Z80 Lens](https://github.com/rex0220/z80-lens), which does the same for a Z80 CPU, one instruction at a time.

> **Work in progress.** The project is in Phase 1 (the escapement and the screen). One sample watch runs on screen, forward and backward, one beat at a time. The screen is in Japanese only for now, and the physical values are placeholders, not measurements of a real watch.

## Goals

- Combine gears, a mainspring and an escapement freely, defined as parts and connections in JSON
- Move one beat forward with `Step` and one beat back with `Step Back`
- See the path the torque takes, with an explanation of what just happened
- Try faults such as a missing part or dried-out oil, and share them by URL

## Development

Requires Node.js 22.12 or later (except 23).

```sh
npm install
npm run dev        # development server
npm run typecheck
npm run lint
npm test
npm run build
```

Requirements are in [docs/requirements.md](docs/requirements.md) and the design is in [docs/architecture.md](docs/architecture.md), both in Japanese.

## License

[MIT](LICENSE)
