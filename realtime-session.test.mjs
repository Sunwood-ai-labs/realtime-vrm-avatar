import { describe, expect, it } from "vitest";
import {
  createRealtimeForm,
  createRealtimeSession,
  DEFAULT_REALTIME_MODEL,
  formatRealtimeApiError,
} from "./realtime-session.mjs";

describe("Realtime unified-interface request", () => {
  it("uses GPT-Realtime-2.1 by default", () => {
    expect(createRealtimeSession().model).toBe("gpt-realtime-2.1");
    expect(DEFAULT_REALTIME_MODEL).toBe("gpt-realtime-2.1");
  });

  it("sends session configuration as a JSON string with a model", () => {
    const form = createRealtimeForm("v=0\r\n", "gpt-realtime-2.1");
    const serializedSession = form.get("session");

    expect(typeof serializedSession).toBe("string");
    expect(JSON.parse(serializedSession)).toMatchObject({
      type: "realtime",
      model: "gpt-realtime-2.1",
    });
  });

  it("turns an insufficient quota response into an actionable message", () => {
    expect(
      formatRealtimeApiError(
        JSON.stringify({ error: { code: "insufficient_quota" } }),
      ),
    ).toContain("Billing");
  });
});
