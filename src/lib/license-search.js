export function normalizeLicenseSearch(value) {
  return String(value ?? "").normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
    .replace(/[‐‑‒–—−]/g, "-").replace(/\s+/g, " ").trim().toLowerCase()
    .replace(/^(?:mailto:|tel:)/, "");
}

export function matchesLicenseSearch(license, input) {
  const query = normalizeLicenseSearch(input);
  if (!query) return true;
  const contact = license?.contact || license?.phone || "";
  const fields = [license?.name, contact, license?.phone, license?.licenseKey, license?.id, license?.hwid];
  if (fields.some(value => normalizeLicenseSearch(value).includes(query))) return true;
  if (/^#\d+$/.test(query)) return String(license?.id ?? "") === query.slice(1);
  if (query.startsWith("merlin")) {
    return normalizeLicenseSearch(license?.licenseKey).replace(/\s/g, "").includes(query.replace(/\s/g, ""));
  }
  if (/^[+\d\s().-]+$/.test(query)) {
    let digits = query.replace(/\D/g, "");
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) digits = digits.slice(2);
    return !!digits && [license?.phone, (!license?.contactType || license.contactType === "phone") ? contact : null]
      .some(value => String(value || "").replace(/\D/g, "").includes(digits));
  }
  return false;
}
