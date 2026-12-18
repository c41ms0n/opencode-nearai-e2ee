# Using coding agents with NEAR AI confidential inference

> Install the plugin for your agent. It verifies the NEAR AI deployment itself and
> encrypts every request before it leaves your machine, so there is nothing else to run.

Currently supported: **OpenCode**. Planned: Kilo Code (runs OpenCode plugins), Pi, omp, and a
local OpenAI-compatible proxy for every other agent (see [Roadmap](#roadmap)).

## OpenCode

**1. Install OpenCode and the NEAR AI provider**

[Install OpenCode](https://opencode.ai/docs/), then add the plugin:

```bash
opencode plugin add opencode-nearai-e2ee
```

On OpenCode 1.x:

```bash
opencode plugin opencode-nearai-e2ee --global
```

**2. Log in with your NEAR AI API key**

Run `opencode auth login`, pick **NEAR AI**, and paste your key from NEAR AI Cloud.
For headless workflows set `NEARAI_API_KEY` instead.

**3. Pick a model and verify**

Run `/models` and pick a NEAR AI model. The sidebar shows the verification state and
`/nearai` shows the details:

```
NEAR AI ✓ encrypted
  z-ai/glm-5.3-flash · provider_tee
```

Attestation runs per model on the first request and is cached for 60 minutes (SDK default).

### What is protected

- Message contents and tool fields are encrypted on your machine to the **attested model
  deployment**; every response signature is verified before OpenCode sees it, so no tool call
  runs on an unverified response.
- Not encrypted: headers, the model name and request parameters. With `NEARAI_OHTTP=1` the
  gateway also does not see your network address.
- The plugin **fails closed**. If attestation or signature verification fails, nothing is sent
  (or nothing is released), including your API key, prompts and code. The error says why;
  OpenCode does not retry it.
- Models without model attestation (the SDK's "Incognito" flow) are refused rather than sent
  without E2EE.
- Because responses are verified before they are released, answers appear after the model
  finishes, not token by token. `NEARAI_RESPONSE_VERIFICATION=deferred` streams instead and
  verifies at the end; text shown before that check is not yet verified.

### Privacy

Requests are encrypted end-to-end only while a NEAR AI model is active. If you switch to
another provider's model mid-session, that provider receives the entire conversation. The
optional `/share` feature uploads the active conversation to opencode.ai; leave it off (or set
`"share": "disabled"` in `opencode.json`) to keep everything on-device.

### Settings

| Variable | Default | Purpose |
|---|---|---|
| `NEARAI_API_KEY` | none | Key for headless workflows; not needed after `opencode auth login` |
| `NEARAI_OHTTP` | off | `1` to also encapsulate requests in OHTTP (Ed25519 only) |
| `NEARAI_RESPONSE_VERIFICATION` | `strict` | `deferred` to stream and verify at the end (weaker) |
| `NEARAI_DEBUG` | off | Log attestation and verification to stderr |

## Roadmap

- Kilo Code: it runs OpenCode plugins unchanged; needs the KILO-specific checks Tinfoil makes.
- Pi / omp: separate packages; omp should also refuse to run while request-body debug dumps are on.
- Generic agents: a local proxy on `127.0.0.1` backed by `InferenceClient.fetch`, like Tinfoil's proxy.
