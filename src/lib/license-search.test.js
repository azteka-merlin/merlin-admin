import test from "node:test";
import assert from "node:assert/strict";
import { matchesLicenseSearch } from "./license-search.js";
import { getStatus, isAutoRenewingLicense } from "./admin-ui.js";

const license = { id: 123, name: "Pessoa de Teste", contact: "person@example.com", contactType: "email", licenseKey: "MERLIN-ABCD-EFGH-JKLM", hwid: "device-123" };
test("mobile paste normalizes invisible characters, spacing and Unicode key separators", () => {
  for (const query of [" \u200Bperson@example.com\uFEFF\n", "mailto:person@example.com", "MERLIN‑ABCD‑EFGH‑JKLM", "MERLIN- ABCD- EFGH- JKLM", "#123", "Pessoa\u00a0de Teste"])
    assert.equal(matchesLicenseSearch(license, query), true, query);
  assert.equal(matchesLicenseSearch(license, "missing@example.com"), false);
});
test("missing values do not throw and unrelated digits in an email do not match a phone", () => {
  assert.equal(matchesLicenseSearch({ id: 1, name: null, contact: null, licenseKey: null }, "someone"), false);
  const phone = { id: 2, contactType: "phone", contact: "11987654321" };
  assert.equal(matchesLicenseSearch(phone, "(11) 98765-4321"), true);
  assert.equal(matchesLicenseSearch(phone, "+55 (11) 98765-4321"), true);
  assert.equal(matchesLicenseSearch(phone, "someone98765@example.com"), false);
  assert.equal(matchesLicenseSearch(license, "DEVICE-123"), true);
});
test("active automatic renewal does not show an imminent expiration", () => {
  const expiresAt = new Date(Date.now() + 3 * 86400000).toISOString();
  const card = { status: "active", expiresAt, stripeSubscriptionId: "sub_fixture", billingStatus: "active", billingCancelAtPeriodEnd: false };
  assert.equal(getStatus(card).key, "active");
  assert.equal(getStatus({ ...card, billingStatus: "trialing" }).key, "active");
  assert.equal(getStatus({ ...card, billingCancelAtPeriodEnd: true }).key, "soon");
  assert.equal(getStatus({ ...card, stripeSubscriptionId: null }).key, "soon");
  assert.equal(getStatus({ ...card, billingStatus: "past_due" }).key, "soon");
  assert.equal(getStatus({ ...card, expiresAt: "2020-01-01" }).key, "expired");
  assert.equal(getStatus({ ...card, status: "revoked" }).key, "revoked");
  assert.equal(isAutoRenewingLicense({ stripeCustomerId: "cus_fixture", billingStatus: "active" }), false);
});
