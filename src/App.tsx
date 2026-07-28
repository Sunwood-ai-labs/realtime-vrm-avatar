import { FormEvent, useEffect, useRef, useState } from "react";
import { AvatarStage } from "./avatar/AvatarStage";
import { RealtimePhase } from "./realtime/events";
import { useRealtimeAvatar } from "./realtime/useRealtimeAvatar";

const PHASE_LABELS: Record<RealtimePhase, string> = {
  idle: "OFF AIR",
  connecting: "CONNECTING",
  ready: "声を待っています",
  listening: "聴いています",
  thinking: "考えています",
  speaking: "話しています",
  error: "CONNECTION ERROR",
};

function LevelBars({ active }: { active: boolean }) {
  return (
    <div className={`level-bars ${active ? "is-active" : ""}`} aria-hidden="true">
      {Array.from({ length: 12 }, (_, index) => (
        <i key={index} style={{ animationDelay: `${index * -73}ms` }} />
      ))}
    </div>
  );
}

function SessionClock({ running }: { running: boolean }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const timer = window.setInterval(
      () => setSeconds(Math.floor((Date.now() - started) / 1000)),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [running]);
  const minutes = Math.floor(seconds / 60)
    .toString()
    .padStart(2, "0");
  const remaining = (seconds % 60).toString().padStart(2, "0");
  return <span>{minutes}:{remaining}</span>;
}

export function App() {
  const realtime = useRealtimeAvatar();
  const [characterName, setCharacterName] = useState("旭野テラ");
  const [persona, setPersona] = useState(
    "太陽光を観測するソーラーテックのフィールド調査員。冷静で観察力が高く、AI人狼の局面を落ち着いて解析する。",
  );
  const [text, setText] = useState("");
  const logRef = useRef<HTMLDivElement>(null);
  const connected = !["idle", "connecting", "error"].includes(realtime.phase);

  useEffect(() => {
    logRef.current?.scrollTo({
      top: logRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [realtime.messages]);

  const submitText = (event: FormEvent) => {
    event.preventDefault();
    if (realtime.sendText(text)) setText("");
  };

  const emotion =
    realtime.phase === "speaking"
      ? "happy"
      : realtime.phase === "thinking"
        ? "relaxed"
        : "neutral";

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="RE:VOICE home">
          <span>RE:</span>VOICE
        </a>
        <div className="model-plate">
          <span>ENGINE</span>
          <strong>GPT-REALTIME-2.1 MINI</strong>
        </div>
        <div className={`air-sign ${connected ? "is-live" : ""}`}>
          <i />
          {connected ? "ON AIR" : "STANDBY"}
        </div>
      </header>

      <div className="studio-layout">
        <AvatarStage
          remoteStream={realtime.remoteStream}
          emotion={emotion}
        />

        <aside className="control-deck">
          <section className="status-card">
            <div className="status-heading">
              <span>SESSION / 01</span>
              <SessionClock
                key={connected ? "running" : "stopped"}
                running={connected}
              />
            </div>
            <div className="phase-readout">
              <span className={`phase-dot phase-${realtime.phase}`} />
              <div>
                <small>CURRENT STATE</small>
                <strong>{PHASE_LABELS[realtime.phase]}</strong>
              </div>
            </div>
            <LevelBars active={realtime.phase === "speaking"} />

            {realtime.error && (
              <div className="error-note" role="alert">
                <strong>接続できませんでした</strong>
                <span>{realtime.error}</span>
              </div>
            )}

            {!connected ? (
              <button
                className="connect-button"
                type="button"
                disabled={realtime.phase === "connecting"}
                onClick={() => void realtime.start({ characterName, persona })}
              >
                <span>{realtime.phase === "connecting" ? "…" : "●"}</span>
                {realtime.phase === "connecting"
                  ? "回線を接続中"
                  : "会話をはじめる"}
              </button>
            ) : (
              <div className="session-controls">
                <button type="button" onClick={realtime.toggleMute}>
                  <span>{realtime.muted ? "MUTED" : "MIC"}</span>
                  {realtime.muted ? "ミュート解除" : "マイクを切る"}
                </button>
                <button
                  className="disconnect-button"
                  type="button"
                  onClick={realtime.disconnect}
                >
                  <span>END</span>
                  終了する
                </button>
              </div>
            )}
            <p className="privacy-copy">
              音声は WebRTC で直接ストリーミングされます。API キーがブラウザへ
              送られることはありません。
            </p>
          </section>

          <details className="persona-card" open={!connected}>
            <summary>
              <span>CHARACTER PROFILE</span>
              <strong>人格を調整</strong>
            </summary>
            <label>
              <span>呼び名</span>
              <input
                value={characterName}
                maxLength={24}
                disabled={connected}
                onChange={(event) => setCharacterName(event.target.value)}
              />
            </label>
            <label>
              <span>キャラクター設定</span>
              <textarea
                value={persona}
                maxLength={500}
                disabled={connected}
                rows={3}
                onChange={(event) => setPersona(event.target.value)}
              />
            </label>
            {connected && <small>次の接続時に変更できます。</small>}
          </details>
        </aside>

        <section className="conversation-panel">
          <div className="conversation-header">
            <div>
              <span>LIVE TRANSCRIPT</span>
              <strong>{characterName}との会話</strong>
            </div>
            <span className="language-tag">JA / AUTO</span>
          </div>
          <div className="message-log" ref={logRef} aria-live="polite">
            {realtime.messages.map((message) => (
              <article className={`message ${message.role}`} key={message.id}>
                <div className="message-meta">
                  <span>{message.role === "assistant" ? characterName : "YOU"}</span>
                  <time>
                    {new Date(message.timestamp).toLocaleTimeString("ja-JP", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </div>
                <p>{message.text}</p>
              </article>
            ))}
          </div>
          <form className="text-composer" onSubmit={submitText}>
            <label htmlFor="text-message">声が出せないときは、ここから入力</label>
            <div>
              <input
                id="text-message"
                value={text}
                disabled={!connected}
                placeholder={connected ? "メッセージを入力…" : "先に会話を開始してください"}
                onChange={(event) => setText(event.target.value)}
              />
              <button type="submit" disabled={!connected || !text.trim()}>
                SEND ↗
              </button>
            </div>
          </form>
        </section>
      </div>

      <footer>
        <span>WEBRTC / SEMANTIC VAD / VRM 0.x + 1.0</span>
        <a
          href="https://github.com/Sunwood-ai-labs/realtime-vrm-avatar"
          target="_blank"
          rel="noreferrer"
        >
          SOURCE ↗
        </a>
      </footer>
    </main>
  );
}
