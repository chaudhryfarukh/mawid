import { describe, expect, it } from "vitest";
import { signAppointmentToken, verifyAppointmentToken } from "./tokens";

const secret = "test-secret-that-is-at-least-32-characters";
const id = "0b6f3c1e-8a4d-4f7b-9c2e-5d1a2b3c4d5e";

describe("appointment tokens", () => {
  it("round-trips", () => {
    const token = signAppointmentToken(id, secret);
    expect(token.startsWith(`${id}.`)).toBe(true);
    expect(verifyAppointmentToken(token, secret)).toBe(id);
  });

  it("is URL-safe", () => {
    expect(signAppointmentToken(id, secret)).toMatch(/^[0-9a-f-]+\.[A-Za-z0-9_-]+$/);
  });

  it("rejects a signature moved onto another appointment", () => {
    const other = "1c7e4d2f-9b5e-4a8c-8d3f-6e2b3c4d5e6f";
    const [, sig] = signAppointmentToken(id, secret).split(".");
    expect(verifyAppointmentToken(`${other}.${sig}`, secret)).toBeNull();
  });

  it("rejects a tampered or truncated signature", () => {
    const token = signAppointmentToken(id, secret);
    const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(verifyAppointmentToken(flipped, secret)).toBeNull();
    expect(verifyAppointmentToken(token.slice(0, -4), secret)).toBeNull();
  });

  it("rejects tokens signed with another secret", () => {
    const token = signAppointmentToken(id, "another-secret-that-is-also-long-enough");
    expect(verifyAppointmentToken(token, secret)).toBeNull();
  });

  it.each([[""], ["no-dot"], [`${id}.`], ["not-a-uuid.abc"], [`${id}.!!!`]])("rejects malformed %j", (token) => {
    expect(verifyAppointmentToken(token, secret)).toBeNull();
  });
});
