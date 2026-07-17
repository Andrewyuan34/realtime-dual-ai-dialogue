# Realtime Dual AI Dialogue

A local-first TypeScript research prototype for continuous two-character AI
dialogue, rolling generation, dual streaming TTS connections, buffered PCM
playback, and interruption-aware performance scheduling.

一个本地优先的 TypeScript/H5 研究原型：使用火山方舟生成双角色连续对白，
通过豆包双向流式 TTS 合成两条声线，并在浏览器中进行滚动缓冲和 PCM 播放。

> **Status:** experimental prototype. The real provider protocol and two-actor
> PCM pipeline have been exercised, but production hardening, a 10-minute
> continuity run, and blind listening validation are not complete.

## What it demonstrates

- Two characters generated from one constrained dialogue context.
- Separate long-lived TTS connections for the two actors.
- Rolling script generation and exchange-sized batches.
- A startup inventory gate before browser playback begins.
- Deterministic emotion, performance, timeline, buffering, and retry rules.
- A restrained H5 stage plus an optional live debugging panel.
- Provider credentials kept on the local server rather than in browser code.

This is a technical prototype, not a general-purpose autonomous-agent framework
and not a production-ready public API.

## Architecture

```text
Browser / Web Audio
        |
        | same-origin /api requests
        v
Local Node.js API (127.0.0.1:8787)
        |                         |
        | dialogue generation     | two TTS WebSockets
        v                         v
Volcengine Ark              Doubao Speech TTS v3
```

The browser never receives provider credentials. The local API returns generated
batch metadata and Base64-encoded PCM to the local browser for playback.

## Requirements

- Node.js `20.19+` or `22.12+`
- A Volcengine account with access to:
  - an Ark chat-completions model;
  - Doubao Speech bidirectional TTS using the `seed-tts-2.0` resource.
- Valid provider credentials. API calls may incur charges.

Provider products, model IDs, voice IDs, quotas, and prices can change. Check the
current official Volcengine documentation and console before running live calls.

## Setup

```bash
git clone https://github.com/Andrewyuan34/realtime-dual-ai-dialogue.git
cd realtime-dual-ai-dialogue
npm ci
```

Create a local environment file from the public template.

PowerShell:

```powershell
Copy-Item .env.example .env
```

macOS/Linux:

```bash
cp .env.example .env
```

Fill in the two required credentials in `.env`:

```dotenv
DOUBAO_API_KEY=your_doubao_api_key
ARK_API_KEY=your_ark_api_key
```

Do not commit `.env`. It is ignored by Git.

Start the local API and web client:

```bash
npm run dev
```

Then open <http://127.0.0.1:5173>.

## Configuration

| Variable | Required | Purpose |
|---|---:|---|
| `DOUBAO_API_KEY` | Yes | Server-side credential for Doubao streaming TTS |
| `ARK_API_KEY` | Yes | Server-side credential for Ark dialogue generation |
| `ARK_MODEL` | No | Ark model endpoint/model ID |
| `DOUBAO_TTS_SPEAKER_A` | No | Provider voice ID for actor A |
| `DOUBAO_TTS_SPEAKER_B` | No | Provider voice ID for actor B |
| `RUN_DOUBAO_CONTRACT_TESTS` | No | Set to `1` only when intentionally making a live, billable TTS test call |

## Verification

The normal verification path is provider-free:

```bash
npm run verify
npm run build
npm audit
```

The live provider contract test is opt-in because it requires credentials,
network access, active provider entitlements, and may incur charges:

```powershell
$env:RUN_DOUBAO_CONTRACT_TESTS = "1"
npm run test:contract
```

Never enable the live test in a pull request from an untrusted fork, and never
place provider credentials in repository variables exposed to forked workflows.

## Current evidence and limits

The latest local verification before the initial open-source publication produced:

- TypeScript type-check: pass.
- Unit/property tests: 155 passed.
- Live provider contract test: skipped in the normal suite by design.
- Production build: pass.
- Dependency audit: 0 known vulnerabilities.
- Exact local credential-value matches in source and build output: 0.

Recorded real-provider evidence is summarized in
[`outputs/05-真实豆包联调记录.md`](outputs/05-%E7%9C%9F%E5%AE%9E%E8%B1%86%E5%8C%85%E8%81%94%E8%B0%83%E8%AE%B0%E5%BD%95.md).
That record demonstrates the protocol and two-actor PCM path; it does **not**
claim that the planned 10-minute continuous run or subjective listening gates
have passed.

The live debug UI is implemented, but the append-only per-session JSONL evidence
contract described in [`AGENTS.md`](AGENTS.md) is not yet complete.

## Project documents

- [`outputs/01-完整设计计划.md`](outputs/01-%E5%AE%8C%E6%95%B4%E8%AE%BE%E8%AE%A1%E8%AE%A1%E5%88%92.md)
- [`outputs/02-严格验收标准.md`](outputs/02-%E4%B8%A5%E6%A0%BC%E9%AA%8C%E6%94%B6%E6%A0%87%E5%87%86.md)
- [`outputs/03-TDD实施计划.md`](outputs/03-TDD%E5%AE%9E%E6%96%BD%E8%AE%A1%E5%88%92.md)
- [`outputs/04-H5产品体验与UI验收补充.md`](outputs/04-H5%E4%BA%A7%E5%93%81%E4%BD%93%E9%AA%8C%E4%B8%8EUI%E9%AA%8C%E6%94%B6%E8%A1%A5%E5%85%85.md)
- [`outputs/05-真实豆包联调记录.md`](outputs/05-%E7%9C%9F%E5%AE%9E%E8%B1%86%E5%8C%85%E8%81%94%E8%B0%83%E8%AE%B0%E5%BD%95.md)

## Security

This prototype is designed for local use and binds its API to `127.0.0.1`.
Do not expose it directly to a network. See [`SECURITY.md`](SECURITY.md) before
adapting it for deployment.

## License

Released under the [MIT License](LICENSE).

Volcengine, Doubao, and Ark are trademarks or services of their respective
owners. This repository is an independent prototype and is not an official
Volcengine project.
