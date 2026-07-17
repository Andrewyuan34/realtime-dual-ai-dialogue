import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary"],
      include: [
        "src/domain/**/*.ts",
        "src/performance/**/*.ts",
        "src/buffer/**/*.ts",
        "src/audio/**/*.ts",
        "src/web/experience-store.ts",
        "src/web/audio-clock-event-queue.ts",
        "src/web/pcm-playback-engine.ts",
        "src/web/rolling-playback-coordinator.ts",
        "src/web/remote-batch-source.ts",
        "src/server/live-batch-assembler.ts",
        "src/server/prototype-api.ts",
        "src/providers/**/*.ts"
      ],
      thresholds: {
        branches: 95,
        functions: 95,
        lines: 95,
        statements: 95
      }
    }
  }
});
