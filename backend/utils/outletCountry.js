"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.normalizeOutletCountry = normalizeOutletCountry;
function normalizeOutletCountry(value) {
    if (typeof value !== 'string')
        return null;
    const country = value.trim().replace(/\s+/g, ' ');
    // A country name starts with a letter, so Sheets always treats it as text.
    if (country.length > 100 || !/^\p{L}[\p{L}\p{M} .()’'-]*$/u.test(country))
        return null;
    return /^(india|in|ind)$/i.test(country) ? 'India' : country;
}
