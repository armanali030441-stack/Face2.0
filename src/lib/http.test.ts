import { describe, expect, it } from "vitest";
import { z } from "zod";
import { limitRequestBody, readJson } from "./http";

const schema = z.object({ message: z.string() });

describe("readJson", () => {
  it("parses valid JSON and applies the supplied schema", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    });

    await expect(readJson(request, schema)).resolves.toEqual({ message: "hello" });
  });

  it("rejects oversized streaming bodies even without a useful content length", async () => {
    const request = new Request("http://localhost/api", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": "1",
      },
      body: JSON.stringify({ message: "x".repeat(32_769) }),
    });

    await expect(readJson(request, schema)).rejects.toMatchObject({
      status: 413,
      code: "PAYLOAD_TOO_LARGE",
    });
  });

  describe("limitRequestBody", () => {
    it("preserves raw webhook bytes and verification headers", async () => {
      const rawBody = '{"event":"signed content"}';
      const request = new Request("http://localhost/api/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-provider-signature": "test-signature",
        },
        body: rawBody,
      });

      const bounded = await limitRequestBody(request, 100);

      expect(await bounded.text()).toBe(rawBody);
      expect(bounded.headers.get("x-provider-signature")).toBe("test-signature");
    });
  });
});
