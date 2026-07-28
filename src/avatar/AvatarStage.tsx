import { useEffect, useRef, useState } from "react";
import { AvatarLoadState, VrmStage } from "./VrmStage";

type AvatarStageProps = {
  remoteStream: MediaStream | null;
  emotion: "happy" | "relaxed" | "surprised" | "neutral";
  onStageReady?: (stage: VrmStage) => void;
};

export function AvatarStage({
  remoteStream,
  emotion,
  onStageReady,
}: AvatarStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<VrmStage | null>(null);
  const [loadState, setLoadState] = useState<AvatarLoadState>({
    status: "loading",
  });
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!canvasRef.current) return;
    const stage = new VrmStage(canvasRef.current, setLoadState);
    stageRef.current = stage;
    onStageReady?.(stage);
    void stage.loadUrl("/models/asahino-tera.vrm", "asahino-tera.vrm");
    return () => {
      stage.dispose();
      stageRef.current = null;
    };
  }, [onStageReady]);

  useEffect(() => {
    if (remoteStream) void stageRef.current?.attachRemoteAudio(remoteStream);
    else stageRef.current?.detachRemoteAudio();
  }, [remoteStream]);

  useEffect(() => {
    stageRef.current?.setEmotion(emotion);
  }, [emotion]);

  const loadSelectedFile = (file?: File) => {
    if (!file || !file.name.toLowerCase().endsWith(".vrm")) return;
    void stageRef.current?.loadFile(file);
  };

  return (
    <section
      className={`avatar-stage ${dragging ? "is-dragging" : ""}`}
      aria-label="VRM アバター表示"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        loadSelectedFile(event.dataTransfer.files[0]);
      }}
    >
      <div className="stage-grid" aria-hidden="true" />
      <canvas ref={canvasRef} />
      <div className="stage-brand" aria-hidden="true">
        <span>LIVE</span>
        <strong>RE:VOICE</strong>
      </div>
      <div className="avatar-file">
        <input
          ref={inputRef}
          type="file"
          accept=".vrm"
          hidden
          onChange={(event) => loadSelectedFile(event.target.files?.[0])}
        />
        <button type="button" onClick={() => inputRef.current?.click()}>
          VRM を変更
        </button>
        <span>
          {loadState.status === "ready"
            ? loadState.name
            : loadState.status === "error"
              ? loadState.message
              : `LOADING ${Math.round((loadState.progress ?? 0) * 100)}%`}
        </span>
      </div>
      {dragging && <div className="drop-curtain">DROP YOUR .VRM</div>}
    </section>
  );
}
