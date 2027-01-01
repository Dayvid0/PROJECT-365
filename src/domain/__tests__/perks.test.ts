import { describe, expect, it } from "vitest";
import {
  PERK_CATALOGUE,
  RESOLVE_GRANT_MAX,
  RESOLVE_GRANT_MIN,
  isKnownPerkKey,
  isPerkActive,
  ownerAuditLabel,
  parsePerkDuration,
  perkDefinition,
  perkExpiry,
  perkGrantState,
} from "../perks";

describe("perk catalogue", () => {
  it("has exactly the six keys in order", () => {
    expect(PERK_CATALOGUE.map((perk) => perk.key)).toEqual([
      "premium_access",
      "advanced_insights",
      "ai_features",
      "exclusive_themes",
      "exclusive_challenges",
      "resolve_currency",
    ]);
  });

  it("marks only resolve_currency as resolve and premium_access as premium", () => {
    expect(PERK_CATALOGUE.filter((perk) => perk.kind === "resolve").map((perk) => perk.key)).toEqual([
      "resolve_currency",
    ]);
    expect(PERK_CATALOGUE.filter((perk) => perk.kind === "premium").map((perk) => perk.key)).toEqual([
      "premium_access",
    ]);
  });

  it("looks up definitions and known keys", () => {
    expect(perkDefinition("ai_features")?.label).toBe("AI Features");
    expect(perkDefinition("unknown")).toBeNull();
    expect(isKnownPerkKey("resolve_currency")).toBe(true);
    expect(isKnownPerkKey("unknown")).toBe(false);
  });
});

describe("parsePerkDuration", () => {
  it("parses allowed durations and permanent", () => {
    expect(parsePerkDuration("7")).toBe(7);
    expect(parsePerkDuration("30")).toBe(30);
    expect(parsePerkDuration("90")).toBe(90);
    expect(parsePerkDuration("permanent")).toBeNull();
    expect(parsePerkDuration("")).toBeNull();
    expect(parsePerkDuration("0")).toBeNull();
    expect(parsePerkDuration("14")).toBeUndefined();
    expect(parsePerkDuration("abc")).toBeUndefined();
    expect(parsePerkDuration(null)).toBeUndefined();
  });
});

describe("perkExpiry", () => {
  it("computes expiry instants", () => {
    expect(perkExpiry(new Date("2026-12-31T00:00:00Z"), 7)).toEqual(
      new Date("2027-01-07T00:00:00Z")
    );
    expect(perkExpiry(new Date("2026-12-31T00:00:00Z"), null)).toBeNull();
  });
});

describe("perk grant state", () => {
  const at = new Date("2026-12-31T00:00:00Z");

  it("treats permanent and unexpired grants as active", () => {
    expect(isPerkActive({ revokedAt: null, expiresAt: null }, at)).toBe(true);
    expect(perkGrantState({ revokedAt: null, expiresAt: null }, at)).toBe("active");
    expect(
      isPerkActive({ revokedAt: null, expiresAt: new Date("2027-01-01T00:00:00Z") }, at)
    ).toBe(true);
    expect(
      perkGrantState({ revokedAt: null, expiresAt: new Date("2027-01-01T00:00:00Z") }, at)
    ).toBe("active");
  });

  it("expires when expiresAt equals at", () => {
    const grant = { revokedAt: null, expiresAt: at };
    expect(isPerkActive(grant, at)).toBe(false);
    expect(perkGrantState(grant, at)).toBe("expired");
  });

  it("treats revoked grants as revoked even with a future expiry", () => {
    const grant = { revokedAt: at, expiresAt: new Date("2027-01-01T00:00:00Z") };
    expect(isPerkActive(grant, at)).toBe(false);
    expect(perkGrantState(grant, at)).toBe("revoked");
  });
});

describe("ownerAuditLabel", () => {
  it("falls back to the raw action for unknown actions", () => {
    expect(ownerAuditLabel("perk_granted")).toBe("Granted perk");
    expect(ownerAuditLabel("mystery_action")).toBe("mystery_action");
  });
});

describe("resolve grant bounds", () => {
  it("are sane", () => {
    expect(RESOLVE_GRANT_MIN).toBeGreaterThanOrEqual(1);
    expect(RESOLVE_GRANT_MIN).toBeLessThan(RESOLVE_GRANT_MAX);
  });
});
