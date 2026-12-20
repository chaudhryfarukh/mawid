import { describe, expect, it } from "vitest";
import { BOM, textCell, toCsv } from "./csv";

describe("toCsv", () => {
  it("starts with a byte order mark and ends every row with CRLF", () => {
    expect(toCsv([["a", "b"], ["c", "d"]])).toBe(`${BOM}a,b\r\nc,d\r\n`);
  });

  it("quotes fields with commas, quotes or line breaks", () => {
    expect(toCsv([["Al-Otaibi, Noura", 'Dr. "Sam"', "line one\nline two", "plain"]])).toBe(
      `${BOM}"Al-Otaibi, Noura","Dr. ""Sam""","line one\nline two",plain\r\n`,
    );
  });

  it("leaves Arabic text untouched, including the Arabic comma", () => {
    expect(toCsv([["نورة العتيبي", "فحص، وتنظيف"]])).toBe(`${BOM}نورة العتيبي,فحص، وتنظيف\r\n`);
  });
});

describe("textCell", () => {
  it.each(["=HYPERLINK(\"https://evil.example\")", "+1+2", "-2+3", "@SUM(A1)", "\tcmd", "\rcmd"])("neutralises %j", (value) => {
    expect(textCell(value)).toBe(`'${value}`);
  });

  it("keeps ordinary text as it is", () => {
    expect(textCell("Noura Al-Otaibi")).toBe("Noura Al-Otaibi");
    expect(textCell("a=b")).toBe("a=b");
    expect(textCell("")).toBe("");
  });
});
