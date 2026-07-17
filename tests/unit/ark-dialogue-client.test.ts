import { describe, expect, it, vi } from "vitest";
import { ArkDialogueClient } from "../../src/providers/doubao/ark-dialogue-client.js";

describe("ArkDialogueClient", () => {
  it("calls the Volcengine Ark chat-completions endpoint with its own bearer credential", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      response(200, {
        choices: [{ message: { role: "assistant", content: "{\"turns\":[]}" } }]
      })
    );
    const client = new ArkDialogueClient({
      apiKey: "ark-secret",
      model: "doubao-seed-test",
      fetcher
    });

    await expect(
      client.complete([
        { role: "system", content: "system rules" },
        { role: "user", content: "generate" }
      ])
    ).resolves.toBe('{"turns":[]}');

    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]?.[0]).toBe(
      "https://ark.cn-beijing.volces.com/api/v3/chat/completions"
    );
    const init = fetcher.mock.calls[0]?.[1] as RequestInit;
    expect(init.headers).toMatchObject({
      Authorization: "Bearer ark-secret",
      "Content-Type": "application/json"
    });
    expect(JSON.parse(String(init.body))).toMatchObject({
      model: "doubao-seed-test",
      stream: false,
      thinking: { type: "disabled" },
      messages: [
        { role: "system", content: "system rules" },
        { role: "user", content: "generate" }
      ]
    });
  });

  it("fails explicitly on an upstream rejection without leaking the API key", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      response(401, { error: { code: "AuthenticationError", message: "bad key" } })
    );
    const client = new ArkDialogueClient({
      apiKey: "must-not-leak",
      model: "model-id",
      fetcher
    });

    const error = await client.complete([{ role: "user", content: "generate" }]).catch(
      (reason: unknown) => reason
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("ARK_HTTP_401");
    expect((error as Error).message).toContain("AuthenticationError");
    expect((error as Error).message).not.toContain("must-not-leak");
  });

  it("rejects malformed success responses instead of inventing dialogue", async () => {
    const client = new ArkDialogueClient({
      apiKey: "key",
      model: "model-id",
      fetcher: vi.fn().mockResolvedValue(response(200, { choices: [] }))
    });

    await expect(client.complete([{ role: "user", content: "generate" }])).rejects.toThrow(
      "ARK_INVALID_RESPONSE"
    );
  });

  it("yields chat-completion content deltas as they arrive from Ark SSE", async () => {
    const fetcher = vi.fn().mockResolvedValue(
      streamResponse([
        'data: {"choices":[{"delta":{"content":"[\\\"A\\\",\\\"第一句\\\"]\\n"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":"[\\\"B\\\",\\\"第二句\\\"]\\n"}}]}\n\n',
        "data: [DONE]\n\n"
      ])
    );
    const client = new ArkDialogueClient({
      apiKey: "stream-key",
      model: "stream-model",
      fetcher
    });

    const deltas: string[] = [];
    for await (const delta of client.stream([{ role: "user", content: "stream" }])) {
      deltas.push(delta);
    }

    expect(deltas).toEqual(['["A","第一句"]\n', '["B","第二句"]\n']);
    expect(JSON.parse(String((fetcher.mock.calls[0]?.[1] as RequestInit).body))).toMatchObject({
      model: "stream-model",
      stream: true,
      thinking: { type: "disabled" }
    });
  });
});

function response(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body
  } as Response;
}

function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  return {
    ok: true,
    status: 200,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      }
    })
  } as Response;
}
