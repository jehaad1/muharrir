import { describe, expect, it } from "vitest";
import { describeHost, isMixedScript, punycodeDecode } from "../src/features/link/host.ts";
import { describeLinkHost } from "../src/index.ts";

describe("EC-LNK-03 · link hosts: punycode and look-alikes", () => {
  it("decodes punycode labels (RFC 3492 vectors)", () => {
    expect(punycodeDecode("bcher-kva")).toBe("bücher");
    expect(punycodeDecode("mnchen-3ya")).toBe("münchen");
    expect(punycodeDecode("egbpdaj6bu4bxfgehfvwxn")).toBe("ليهمابتكلموشعربي؟"); // RFC 3492 (A) Arabic (Egyptian)
    expect(punycodeDecode("n3h")).toBe("☃");
    expect(punycodeDecode("!!!")).toBeNull();
  });

  it("shows the decoded host for xn-- labels and leaves ordinary hosts alone", async () => {
    expect(await describeLinkHost("https://xn--bcher-kva.example/path")).toEqual({
      host: "xn--bcher-kva.example",
      unicode: "bücher.example",
      warning: null,
    });
    expect(await describeLinkHost("https://example.com:8080/x")).toEqual({
      host: "example.com",
      unicode: "example.com",
      warning: null,
    });
    expect(await describeLinkHost("mailto:me@example.com")).not.toBeNull();
    expect(await describeLinkHost("/relative/path")).toBeNull(); // no host to describe
  });

  it("warns when a label mixes Latin with another alphabet, not for single-script or digit/hyphen labels", () => {
    expect(isMixedScript("аpple")).toBe(true); // Cyrillic а + Latin pple
    expect(isMixedScript("gοogle")).toBe(true); // Greek omicron
    expect(isMixedScript("apple")).toBe(false);
    expect(isMixedScript("яндекс")).toBe(false);
    expect(isMixedScript("مثال")).toBe(false);
    expect(isMixedScript("例え-2024")).toBe(false);
    expect(isMixedScript("shop-123")).toBe(false);
    expect(describeHost("https://аpple.com/login")?.warning).toBe("mixed-script");
    expect(describeHost("https://xn--pple-43d.com/")).toMatchObject({
      unicode: "аpple.com",
      warning: "mixed-script",
    });
    expect(describeHost("https://[::1]:3000/")?.warning).toBeNull();
    expect(describeHost("https://user:pw@host.example/")?.host).toBe("host.example");
  });
});
