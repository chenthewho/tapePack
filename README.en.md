# TapePack

On-chain front-end compression for DeWEB (the TapeOut ecosystem): pack a static site into a self-extracting artifact and cut upload gas — **compression ratio ≈ savings ratio**.

[中文](README.md) · [Docs](docs/README.md)

- **How it works**: deck sites are stored byte-for-byte on-chain (SiteRegistry, 24 KB chunked contract code), and existing shells have no decoding convention. A TapePack artifact is a tiny loader (using the browser-native `DecompressionStream`) plus gzip archives (`.tpk`), running under the **unmodified** TapeKit kernel / viewer / SW gateway — neither the site nor the shell needs code changes.
- **Three ways to use it**: web app (drag in a folder, compress, connect wallet and upload), CLI, and MCP (hand it to an AI coding tool).
- **Chains**: BNB Smart Chain / X Layer / Base (same contracts; fees modeled per chain, including L1 data fees on L2s).
- **License**: [MIT](LICENSE).

## Features

- **Lossless by default**: HTML / JS / CSS merged with gzip/brotli pick, images recompressed losslessly per type (PNG via oxipng, WebP lossless re-encode); files never grow. `max` preset optionally allows lossy WebP.
- **Reference-graph pruning**: follows references from HTML / CSS / JS to drop READMEs, sources and orphan assets, with guards for dynamically constructed paths.
- **Archive volumes**: text / stored / first-screen / deferred volumes, files over 8.4 MB split into parts and reassembled in the browser.
- **Automatic loading strategy**: first-screen volume splitting and embedding, chosen per site (small sites favor savings, image-heavy sites favor speed).
- **Incremental updates**: only changed files are packed into delta volumes against the on-chain archive; automatic full repack when stale content exceeds half or there are more than 8 deltas.
- **Real-site compatibility**: dedicated handling for CSP, SRI, script execution order, `<html>` attributes, import maps, dynamically inserted HTML and more (see [development notes](docs/DEVELOPMENT.md)).
- **No private key needed to deploy**: the site holder confirms two transactions in the browser wallet (fund a temporary wallet, authorize it for 2 hours); the temporary wallet writes each file and the leftover balance is refunded automatically.

## Quick start

Requires Node.js ≥ 20.

```bash
npm install          # install dependencies (npm workspaces)
npm test             # unit / integration tests
npm run pack:fixture # compress the sample site → test/out-fixture
npm run sim          # sandbox simulator (real TapeKit frame.html)
npm run check:sandbox # sandbox regression (needs a local headless Chrome)
```

Web app:

```bash
npm run dev:web      # local dev (Vite, 127.0.0.1:5173)
npm run build:web    # build → packages/web/dist (this folder is what gets uploaded)
```

## CLI

Run from source (`packages/core/src/cli.mjs`):

```bash
node packages/core/src/cli.mjs pack <site-dir> <out-dir> [--preset fast|balanced|max] [--single] [--strategy auto|speed|gas]
node packages/core/src/cli.mjs pack <site-dir> <out-dir> --base 1.2.344       # incremental, against the on-chain archive
node packages/core/src/cli.mjs pack <site-dir> <out-dir> --base-dir <prev-out> # incremental, against a previous output
node packages/core/src/cli.mjs estimate <dir> --chain all                     # compare fees across three chains
node packages/core/src/cli.mjs inspect <site-name|container>                  # list an on-chain site
node packages/core/src/cli.mjs diff <out-dir> --site <site-name|container>    # minimal update plan
node packages/core/src/cli.mjs plan <out-dir> --container 0x...               # calldata for a full deploy
node packages/core/src/cli.mjs deploy <site-dir> --site 1.2.344               # pack → diff → quote → wallet auth → upload
node packages/core/src/cli.mjs refund --chain xlayer                           # recover a leftover temporary-wallet balance
```

Once published to npm: `npx -p @tapepack/core tapepack deploy ./dist --site 1.2.344`. See [packages/core/README.md](packages/core/README.md) and [docs/UPLOAD.md](docs/UPLOAD.md).

## MCP (for AI coding tools)

Add to Claude Code, Cursor, Codex or any MCP-compatible tool:

```json
{ "mcpServers": { "tapepack": { "command": "npx", "args": ["-y", "@tapepack/mcp"] } } }
```

| Tool | Purpose |
|---|---|
| `tapepack_compress` | Compress and return a report (supports incremental baselines) |
| `tapepack_estimate` | Estimate upload fees on BNB / X Layer / Base |
| `tapepack_inspect` | List files and current gas estimate of an on-chain site |
| `tapepack_diff` | Minimal update plan with ready-to-send calldata |
| `tapepack_sites` | List sites held by a wallet address |
| `tapepack_deploy` | Compress and deploy: quote first (incremental / full), then open the browser authorization page |
| `tapepack_deploy_status` | Follow deploy progress and results (cost, service fee, on-chain verification) |
| `tapepack_refund` | Recover a leftover temporary-wallet balance |

No private key is required: the site name comes from the user, the browser only authorizes, and the upload runs in the background. The repo-level `.mcp.json` makes sessions opened in this project pick up the TapePack MCP automatically. See [packages/mcp/README.md](packages/mcp/README.md).

## Web app

`packages/web` is a fully static app (everything happens in the browser; the UI follows the mockups in `design/`): drop a site folder / zip → pre-compression analysis (pruning is selectable, optional lossy images) → staged compression → estimated savings on three chains → “connect wallet & upload”: pick chain and container, review the plan, upload, done — only changed files are sent. You can also enter a site name / container already on-chain to read its files, estimate savings and re-upload.

Optionally configure a WalletConnect projectId for mobile wallet QR login by writing `VITE_WC_PROJECT_ID=...` into `packages/web/.env.local` (see [packages/web/.env.example](packages/web/.env.example)); without it only browser extension wallets are available.

## Artifact shape

| Mode | Files | Use case |
|---|---|---|
| Single page (default) | `index.html` (loader bootstrap ~3.5 KB; rendering section inside the archive) + first-screen volume `g0.tpk` (gzip text) / `g1.tpk` (stored, optional) + deferred volumes `g2.tpk` (lazy routes) / `g3.tpk` (images / media) | Single-page sites |
| Multi-page (automatic) | `tpk-loader.js` (shared bootstrap) + a ~350 B entry per HTML page + archive volumes (embedded first-screen volume in `tpk-base.js`) | Multi-page sites: every page URL opens directly |
| `--single` | A single `index.html` (base64-embedded archive) | Fallback when fetches are unavailable |

See [docs/BENCHMARK.md](docs/BENCHMARK.md) and [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) for loading-strategy details.

## Repository layout

```
packages/
  core/   @tapepack/core — compression / volumes / pruning / deploy plans / chain I/O / CLI (shared by Node and browser)
  mcp/    @tapepack/mcp  — MCP server (stdio) exposing core to AI coding tools
  web/    @tapepack/web  — web app (static, deployable to DeWEB itself)
design/   UI mockups (HTML)
docs/     technical docs (upload guide, benchmarks, development notes)
scripts/  benchmark / sandbox regression / forked-chain end-to-end scripts
test/     tests and fixture sites
```

## Service fee

Compression, analysis and estimation are free. Deploying through the **official flow** (web app / CLI / MCP `deploy`) charges **20% of the on-chain fees that upload saves you (capped at $2)**; free when savings are under $0.10 or no live price is available. The fee only ever comes out of what you save, is included in the “fund temporary wallet” transaction, and is sent only after every file is written — nothing is charged when an upload is interrupted. Sending calldata yourself (`plan` / `diff`) or forking the code to deploy does not incur this fee.

## Development & testing

- Unit / integration tests: `npm test` (`node:test`, no external services; cases that need public RPC skip themselves when the network is unreachable).
- Sandbox regression: `npm run check:sandbox` (headless Chrome against the real TapeKit frame and several site types).
- Benchmarks: `node scripts/gen-fixtures.mjs && node scripts/benchmark.mjs`; load timing via `node scripts/loadtime.mjs`.
- Forked-chain end-to-end: `node scripts/fork-cli-deploy-test.mjs` (needs a local fork node).
- Development notes and compatibility details: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Contributing

Issues and PRs are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) (environment, tests, commit conventions, security rules) and the [Code of Conduct](CODE_OF_CONDUCT.md) first. Report security issues privately as described in [SECURITY.md](SECURITY.md) — please do not open a public issue.

## Related projects

- [TapeOut / TapeKit](https://github.com/TapeOutProtocol/TapeKit) — DeWEB on-chain site kernel and gateways (TapePack artifacts run under the unmodified kernel)
- [TAPs](https://github.com/TapeOutProtocol/TAPs) — DeWEB protocol proposals (TAP-10 defines the access and messaging layers)
- [TapeCode](https://tapecode.ai) — security-upgrade / build tooling for DeWEB apps

## License

[MIT](LICENSE) © 2026 thewho

Third-party components and font licenses: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
