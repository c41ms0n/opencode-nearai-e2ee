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

Run `/models` and pick a model from the [supported models](models.md). The sidebar shows the verification state and
`/nearai` shows the details:

```
NEAR AI ✓ encrypted
  z-ai/glm-5.3-flash · provider_tee
```

Attestation runs per model on the first request and is cached for 60 minutes (SDK default). With the
default policy, pick a Private TEE model such as `z-ai/glm-5.3-flash` or `moonshotai/kimi-k3.1-pro`.

### What is protected depends on the model's tier

NEAR AI serves models in three tiers (see [models.md](models.md) for every model):

| Tier | What the plugin does |
| --- | --- |
| **Private TEE** (11 chat models) | Attests the gateway and the model, encrypts message contents and tool fields on your machine to the attested model, and verifies each response signature before opencode sees it. This is the default. |
| **Private 3P TEE** (4) | **Refused by default.** Only the gateway is attested; there is no E2EE to the model and the third party's enclave is not verified. |
| **Incognito** (42, including all Claude, GPT, Gemini and Grok models) | **Refused by default.** Only the gateway is attested; the upstream provider receives your prompts in plaintext outside a TEE. |

To use the last two, opt in explicitly, for example `NEARAI_ALLOW_TIERS=tee,3p-tee`. The plugin then
verifies the gateway and each response signature, and the sidebar says "gateway only" or "not
confidential" instead of "encrypted". It never switches tiers on its own, and an unlisted model counts
as Incognito.

For every tier:

- Not encrypted: headers, the model name and request parameters. With `NEARAI_OHTTP=1` the gateway also does
  not see your network address.
- The plugin **fails closed**. If attestation or signature verification fails, nothing is sent (or released),
  including your API key, prompts and code. The error says why; opencode does not retry it.
- Requests to anything other than Chat Completions (images, embeddings, rerank, transcription) are refused.
- Because responses are verified before they are released, answers appear after the model finishes, not token
  by token. `NEARAI_RESPONSE_VERIFICATION=deferred` streams instead and verifies at the end; text shown before
  that check is not yet verified.

### Privacy

Requests are encrypted end-to-end only while a NEAR AI model is active. If you switch to
another provider's model mid-session, that provider receives the entire conversation. The
optional `/share` feature uploads the active conversation to opencode.ai; leave it off (or set
`"share": "disabled"` in `opencode.json`) to keep everything on-device.

### Settings

| Variable | Default | Purpose |
|---|---|---|
| `NEARAI_API_KEY` | none | Key for headless workflows; not needed after `opencode auth login` |
| `NEARAI_ALLOW_TIERS` | `tee` | Comma list of `tee`, `3p-tee`, `incognito`; anything not listed is refused before a prompt is sent |
| `NEARAI_OHTTP` | off | `1` to also encapsulate requests in OHTTP (Ed25519 only) |
| `NEARAI_RESPONSE_VERIFICATION` | `strict` | `deferred` to stream and verify at the end (weaker) |
| `NEARAI_DEBUG` | off | Log attestation and verification to stderr |

## Roadmap

- Kilo Code: it runs OpenCode plugins unchanged; needs the KILO-specific checks Tinfoil makes.
- Pi / omp: separate packages; omp should also refuse to run while request-body debug dumps are on.
- Generic agents: a local proxy on `127.0.0.1` backed by `InferenceClient.fetch`, like Tinfoil's proxy.
