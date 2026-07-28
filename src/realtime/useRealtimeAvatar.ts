import { useCallback, useRef, useState } from "react";
import {
  ConversationMessage,
  interpretServerEvent,
  RealtimePhase,
  ServerEvent,
} from "./events";

type StartOptions = {
  characterName: string;
  persona: string;
};

const INITIAL_MESSAGE: ConversationMessage = {
  id: "welcome",
  role: "assistant",
  text: "接続したら、いつもの声で話しかけてください。",
  timestamp: Date.now(),
};

async function requestMicrophone(): Promise<MediaStream> {
  let timedOut = false;
  let timer = 0;
  const request = navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });
  request.then((stream) => {
    if (timedOut) stream.getTracks().forEach((track) => track.stop());
  });
  const timeout = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      timedOut = true;
      reject(
        new Error(
          "マイクの許可を確認できませんでした。ブラウザのマイク許可を有効にして、もう一度お試しください。",
        ),
      );
    }, 15_000);
  });
  try {
    return await Promise.race([request, timeout]);
  } finally {
    window.clearTimeout(timer);
  }
}

export function useRealtimeAvatar() {
  const [phase, setPhase] = useState<RealtimePhase>("idle");
  const [messages, setMessages] = useState<ConversationMessage[]>([
    INITIAL_MESSAGE,
  ]);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const assistantDraftRef = useRef("");
  const assistantMessageIdRef = useRef("");

  const appendMessage = useCallback((message: ConversationMessage) => {
    setMessages((current) => {
      if (current.some((entry) => entry.id === message.id)) return current;
      return [...current, message].slice(-40);
    });
  }, []);

  const updateAssistantDraft = useCallback((delta: string) => {
    if (!delta) return;
    if (!assistantMessageIdRef.current) {
      assistantMessageIdRef.current = crypto.randomUUID();
      assistantDraftRef.current = "";
    }
    assistantDraftRef.current += delta;
    const id = assistantMessageIdRef.current;
    const text = assistantDraftRef.current;
    setMessages((current) => {
      const existing = current.findIndex((entry) => entry.id === id);
      const message: ConversationMessage = {
        id,
        role: "assistant",
        text,
        timestamp: Date.now(),
      };
      return existing >= 0
        ? current.map((entry, index) => (index === existing ? message : entry))
        : [...current, message];
    });
  }, []);

  const handleEvent = useCallback(
    (event: ServerEvent) => {
      const result = interpretServerEvent(event);
      if (result.phase) setPhase(result.phase);
      if (result.error) setError(result.error);
      if (result.assistantDelta) updateAssistantDraft(result.assistantDelta);
      if (result.completedMessage) {
        appendMessage({
          ...result.completedMessage,
          timestamp: Date.now(),
        });
      }
      if (event.type === "response.created") {
        assistantDraftRef.current = "";
        assistantMessageIdRef.current = "";
      }
    },
    [appendMessage, updateAssistantDraft],
  );

  const disconnect = useCallback(() => {
    channelRef.current?.close();
    peerRef.current?.close();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.srcObject = null;
      audioRef.current.remove();
    }
    channelRef.current = null;
    peerRef.current = null;
    localStreamRef.current = null;
    audioRef.current = null;
    assistantDraftRef.current = "";
    assistantMessageIdRef.current = "";
    setRemoteStream(null);
    setMuted(false);
    setPhase("idle");
  }, []);

  const start = useCallback(
    async ({ characterName, persona }: StartOptions) => {
      if (peerRef.current) return;
      setError(null);
      setPhase("connecting");

      try {
        const stream = await requestMicrophone();
        localStreamRef.current = stream;

        const peer = new RTCPeerConnection();
        peerRef.current = peer;
        stream.getAudioTracks().forEach((track) => peer.addTrack(track, stream));

        const audio = document.createElement("audio");
        audio.autoplay = true;
        audio.setAttribute("playsinline", "");
        audio.setAttribute("aria-hidden", "true");
        audioRef.current = audio;
        peer.ontrack = (event) => {
          const remote = event.streams[0];
          audio.srcObject = remote;
          void audio.play();
          setRemoteStream(remote);
        };
        peer.onconnectionstatechange = () => {
          if (["failed", "closed", "disconnected"].includes(peer.connectionState)) {
            if (peer.connectionState === "failed") {
              setError("WebRTC 接続が失敗しました。ネットワークを確認してください。");
              setPhase("error");
            }
          }
        };

        const channel = peer.createDataChannel("oai-events");
        channelRef.current = channel;
        channel.addEventListener("message", (message) => {
          try {
            handleEvent(JSON.parse(message.data) as ServerEvent);
          } catch {
            // Ignore malformed diagnostic events without stopping audio.
          }
        });
        channel.addEventListener("open", () => {
          channel.send(
            JSON.stringify({
              type: "session.update",
              session: {
                type: "realtime",
                instructions: `あなたの名前は「${characterName}」です。${persona} ユーザーの言語に合わせ、音声会話に適した自然で短めの返答をしてください。`,
              },
            }),
          );
        });

        const offer = await peer.createOffer();
        await peer.setLocalDescription(offer);
        const response = await fetch("/api/realtime/session", {
          method: "POST",
          headers: { "Content-Type": "application/sdp" },
          body: offer.sdp,
        });
        if (!response.ok) {
          let message = "Realtime セッションを開始できませんでした。";
          try {
            const data = (await response.json()) as { error?: string };
            message = data.error || message;
          } catch {
            // Keep the generic message for non-JSON failures.
          }
          throw new Error(message);
        }
        await peer.setRemoteDescription({
          type: "answer",
          sdp: await response.text(),
        });
      } catch (caught) {
        disconnect();
        const message =
          caught instanceof Error ? caught.message : "接続に失敗しました。";
        setError(message);
        setPhase("error");
      }
    },
    [disconnect, handleEvent],
  );

  const toggleMute = useCallback(() => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMuted(!track.enabled);
  }, []);

  const sendText = useCallback(
    (text: string) => {
      const channel = channelRef.current;
      const value = text.trim();
      if (!value || channel?.readyState !== "open") return false;
      const id = crypto.randomUUID();
      appendMessage({
        id,
        role: "user",
        text: value,
        timestamp: Date.now(),
      });
      channel.send(
        JSON.stringify({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: value }],
          },
        }),
      );
      channel.send(JSON.stringify({ type: "response.create" }));
      return true;
    },
    [appendMessage],
  );

  return {
    phase,
    messages,
    remoteStream,
    muted,
    error,
    start,
    disconnect,
    toggleMute,
    sendText,
  };
}
