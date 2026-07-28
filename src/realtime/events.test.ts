import { describe, expect, it } from "vitest";
import { interpretServerEvent } from "./events";

describe("interpretServerEvent", () => {
  it("maps speech lifecycle events to UI phases", () => {
    expect(
      interpretServerEvent({ type: "input_audio_buffer.speech_started" }),
    ).toEqual({ phase: "listening" });
    expect(interpretServerEvent({ type: "response.created" })).toEqual({
      phase: "thinking",
    });
    expect(
      interpretServerEvent({
        type: "response.output_audio_transcript.delta",
        delta: "こんにちは",
      }),
    ).toEqual({ phase: "speaking", assistantDelta: "こんにちは" });
  });

  it("creates a user transcript message", () => {
    expect(
      interpretServerEvent({
        type: "conversation.item.input_audio_transcription.completed",
        item_id: "item-1",
        transcript: "今日はいい天気ですね",
      }),
    ).toEqual({
      completedMessage: {
        id: "item-1",
        role: "user",
        text: "今日はいい天気ですね",
      },
    });
  });

  it("surfaces API errors without leaking unrelated payload fields", () => {
    expect(
      interpretServerEvent({
        type: "error",
        error: { message: "rate limit exceeded" },
      }),
    ).toEqual({
      phase: "error",
      error: "rate limit exceeded",
    });
  });
});
