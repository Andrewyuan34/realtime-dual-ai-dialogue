# Project Rules: AI-Native Debuggability

This realtime AI experience must explain how it behaved, not only whether it ran.

## Required evidence

- Every user-visible run has a stable `sessionId`.
- Every generated unit keeps its causal IDs (`generationId`, `batchId`, `eventId`, actor).
- Realtime and provider boundaries emit structured, timestamped events with measured durations.
- State changes are recorded as data: relationship, intensity, voices, retries, buffer state,
  silence, overlap, pause/resume, failure, and stop reason.
- A run writes append-only JSONL while active and a compact machine-readable summary when closed.
- Debug records must be directly usable by an agent without scraping prose or the visual UI.

## Storage contract

- Local runtime evidence lives under `work/runtime/sessions/`.
- `<sessionId>.jsonl` is the ordered event stream.
- `<sessionId>.summary.json` is the end-of-run aggregate.
- Schemas are versioned. New fields should be additive whenever possible.

## Safety and signal quality

- Never log API keys, authorization headers, access tokens, raw PCM, or Base64 audio.
- Provider errors must retain stable error codes and causal stage, with secrets redacted.
- Record measurements and identifiers rather than vague messages such as "something was slow".
- Do not claim a metric that was not measured. Missing evidence must be represented as missing.
- Diagnostic logging must not be allowed to break playback; failures are best-effort and isolated.

## Change acceptance

Any material change to generation, TTS, buffering, playback, relationship switching, or voice
switching must either preserve the existing telemetry contract or extend it with tests. A realtime
feature is not complete if an agent cannot later determine what configuration ran, what failed,
where time was spent, and whether the user heard continuous audio.
