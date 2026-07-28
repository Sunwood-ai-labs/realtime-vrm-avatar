export const DEFAULT_REALTIME_MODEL = "gpt-realtime-2.1";

export function createRealtimeSession(model = DEFAULT_REALTIME_MODEL) {
  return {
    type: "realtime",
    model,
    output_modalities: ["audio"],
    instructions:
      "あなたは目の前のユーザーと会話する親しみやすいVRMアバターです。原則として自然で簡潔な日本語で話してください。相手の言葉を遮らず、機械的な箇条書きは避け、会話らしく応答してください。",
    audio: {
      input: {
        noise_reduction: { type: "near_field" },
        transcription: {
          model: "gpt-4o-mini-transcribe",
          language: "ja",
        },
        turn_detection: {
          type: "semantic_vad",
          eagerness: "auto",
          create_response: true,
          interrupt_response: true,
        },
      },
      output: {
        voice: "marin",
      },
    },
  };
}

export function createRealtimeForm(sdp, model = DEFAULT_REALTIME_MODEL) {
  const form = new FormData();
  form.set("sdp", sdp);
  form.set("session", JSON.stringify(createRealtimeSession(model)));
  return form;
}

export function formatRealtimeApiError(body) {
  try {
    const parsed = JSON.parse(body);
    if (parsed.error?.code === "insufficient_quota") {
      return "OpenAI API の利用枠がありません。Platform の Billing と Usage limits を確認してください。";
    }
    return (
      parsed.error?.message || "OpenAI Realtime API への接続に失敗しました。"
    );
  } catch {
    return "OpenAI Realtime API への接続に失敗しました。";
  }
}
