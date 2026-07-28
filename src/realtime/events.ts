export type ConversationRole = "user" | "assistant";

export type ConversationMessage = {
  id: string;
  role: ConversationRole;
  text: string;
  timestamp: number;
};

export type RealtimePhase =
  | "idle"
  | "connecting"
  | "ready"
  | "listening"
  | "thinking"
  | "speaking"
  | "error";

export type ServerEvent = {
  type: string;
  event_id?: string;
  delta?: string;
  transcript?: string;
  item_id?: string;
  response_id?: string;
  error?: { message?: string };
  response?: { status?: string };
};

export type EventResult = {
  phase?: RealtimePhase;
  assistantDelta?: string;
  completedMessage?: Omit<ConversationMessage, "timestamp">;
  error?: string;
};

export function interpretServerEvent(event: ServerEvent): EventResult {
  switch (event.type) {
    case "session.created":
    case "session.updated":
      return { phase: "ready" };
    case "input_audio_buffer.speech_started":
      return { phase: "listening" };
    case "input_audio_buffer.speech_stopped":
    case "response.created":
      return { phase: "thinking" };
    case "response.output_audio.delta":
    case "response.audio.delta":
      return { phase: "speaking" };
    case "response.output_audio_transcript.delta":
    case "response.audio_transcript.delta":
      return { phase: "speaking", assistantDelta: event.delta ?? "" };
    case "conversation.item.input_audio_transcription.completed":
      return event.transcript
        ? {
            completedMessage: {
              id: event.item_id ?? crypto.randomUUID(),
              role: "user",
              text: event.transcript,
            },
          }
        : {};
    case "response.done":
      return { phase: "ready" };
    case "error":
      return {
        phase: "error",
        error: event.error?.message || "Realtime API でエラーが発生しました。",
      };
    default:
      return {};
  }
}
