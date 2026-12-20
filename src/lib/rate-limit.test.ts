import { describe, expect, it } from "vitest";
import { clientAddress, fixedWindow } from "./rate-limit";

describe("fixedWindow", () => {
  it("aligns windows to the epoch and counts down to the next one", () => {
    const w = fixedWindow(new Date("2030-01-01T10:07:30Z"), 600);
    expect(w.start).toEqual(new Date("2030-01-01T10:00:00Z"));
    expect(w.resetsIn).toBe(150);
  });

  it("starts a new window exactly on the boundary", () => {
    const w = fixedWindow(new Date("2030-01-01T10:10:00Z"), 600);
    expect(w.start).toEqual(new Date("2030-01-01T10:10:00Z"));
    expect(w.resetsIn).toBe(600);
  });
});

describe("clientAddress", () => {
  it("uses the socket address Next fills in when there is no proxy", () => {
    expect(clientAddress("203.0.113.7", 0)).toBe("203.0.113.7");
  });

  it("ignores addresses a client prepends itself", () => {
    // The client sent "1.2.3.4"; the one proxy appended the real peer.
    expect(clientAddress("1.2.3.4, 203.0.113.7", 1)).toBe("203.0.113.7");
  });

  it("skips the hops added by inner proxies", () => {
    expect(clientAddress("1.2.3.4, 203.0.113.7, 10.0.0.2", 2)).toBe("203.0.113.7");
  });

  it("keeps IPv6 addresses whole", () => {
    expect(clientAddress("2001:db8::1", 1)).toBe("2001:db8::1");
  });

  it("falls back to the leftmost entry if there are fewer hops than configured", () => {
    expect(clientAddress("203.0.113.7", 3)).toBe("203.0.113.7");
  });

  it("puts requests without the header in one shared bucket", () => {
    expect(clientAddress(null, 1)).toBe("unknown");
    expect(clientAddress(" , ", 1)).toBe("unknown");
  });
});
