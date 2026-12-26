# opencode-nearai-e2ee

NEAR AI confidential inference for [opencode](https://opencode.ai): attestation, end-to-end
encryption, optional OHTTP, and signature verification of every response. A provider plugin
(no core changes) modeled on `tinfoilsh/opencode-provider` and built on the official
`@nearai/inference-sdk`; no home-grown crypto.

Docs: [user guide](docs/coding-agents.md) (same shape as Tinfoil's coding-agents page),
[all supported models](docs/models.md), [review against issue #71548](docs/issue-71548-review.md).

## Setup

```bash
opencode plugin add opencode-nearai-e2ee        # OpenCode 2
opencode plugin opencode-nearai-e2ee --global   # OpenCode 1.x
opencode auth login                             # pick NEAR AI, paste the key (or set NEARAI_API_KEY)
opencode run --model nearai/<model> "explain this repo"
```

The sidebar shows a NEAR AI section; **`/nearai`** (or `ctrl+p` -> "NEAR AI: verification
details") shows the full report.

## Layout

| File | Role |
|---|---|
| `src/guard.ts` | Fail-closed transport: attest -> classify tier -> apply policy -> send -> verify -> release. Knows nothing about opencode |
| `src/tier.ts` | Privacy tiers (Private TEE / 3P TEE / Incognito) and the `NEARAI_ALLOW_TIERS` policy |
| `src/catalog.ts` | Snapshot of all 65 catalog models; `src/modelsdoc.ts` renders `docs/models.md` from it (`npm run docs`) |
| `src/status.ts` | Status tracker + report text; publishes `~/.local/state/opencode/nearai-status.json` |
| `src/index.ts` | Server half: OpenCode 2 `setup()` and a minimal 1.x hook set |
| `src/tui.ts` | TUI half: sidebar panel and `/nearai` (adapted from Tinfoil's, Apache-2.0) |
| `src/server.ts` | OpenCode 2 local-plugin entry |

Server and TUI run in different processes; the TUI only renders what the server published and
never attests by itself.

## Mapping to issue anomalyco/opencode#71548

| Requirement | Implementation |
|---|---|
| E2EE bound to attested model | Private TEE tier only (the SDK needs model attestation for E2EE). Other tiers are refused unless allowed with `NEARAI_ALLOW_TIERS`, and are never shown as encrypted |
| OHTTP independent of E2EE | `NEARAI_OHTTP=1` |
| TEE attestation before sending | `client.verify(model)` precedes every send |
| Response verification | `verifyResponse(id)` before the response is released |
| Official SDK, custom transport | `options.fetch` via the `sdk` hook; no `http.request`/`http.response` hooks needed |
| No silent downgrade | Sentinel base URL; `model.request` hook refuses the native route; foreign hosts and non-chat paths refused |
| No unverified response / tool calls | `strict` buffers, verifies, then releases |
| Fail closed | Errors surface as `NEAR AI: refusing ...`; the `retry` hook stops retries |

Not done here (belongs in models.dev): deployment capability metadata (issue sections 1 and 4).

## Verified vs. not verified

- `npm test`: 28 tests (guard with a stub client including tier policy, status tracker, catalog counts,
  generated-doc drift check). Passing.
- `tsc --noEmit` is clean against the real `@opencode-ai/plugin`, `@opencode/plugin`,
  `@opentui/*` and `@nearai/inference-sdk` 0.5.0 types, including `tui.ts`.
- **Not run** inside opencode or against the live NEAR AI gateway. Check on first run:
  1. models.dev model ids match the NEAR AI ids in `docs/models.md` (the provider id `nearai` is confirmed);
  2. `event.options.apiKey` is populated in the `sdk` hook for keys saved by `opencode auth login`;
  3. `client.fetch` accepts opencode's `AbortSignal` and the string body from `@ai-sdk/openai-compatible`;
  4. the sidebar and `/nearai` render (the TUI API usage is copied from Tinfoil's plugin);
  5. `engines.opencode` and the `@ai-sdk/openai-compatible` major (`^2`) are copied from Tinfoil's package.json.
- The model catalog is a snapshot of near.ai/models from 2026-12-21; the live source is `/v1/models`.
- The tier decision for gateway-only models relies on the SDK returning no model reports for them
  (`models` empty, per its docs). Not observed against the live gateway.
- Not implemented: live model discovery, an approved-measurements policy (`deploymentPolicy`),
  OAuth login, other agents.

Add a `LICENSE` (Apache-2.0) before publishing; see `NOTICE` for attribution.
