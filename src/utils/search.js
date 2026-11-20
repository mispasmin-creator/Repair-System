/**
 * Search bar helper: ek hi function sabhi pages ke liye.
 * Row ke SAARE visible text/number fields (task no, machine, vendor, bill no, dates, amount,
 * linked common tasks, ...) me dhoondta hai. Multiple words likho to sabhi words milne chahiye.
 * Image / link wale URL skip hote hain.
 */
const collect = (value, out, depth) => {
  if (value === null || value === undefined || depth > 2) return;
  if (typeof value === "string") {
    const text = value.trim();
    if (text && !/^(https?:|data:)/i.test(text)) out.push(text);
  } else if (typeof value === "number") {
    out.push(String(value));
  } else if (Array.isArray(value)) {
    value.forEach((v) => collect(v, out, depth + 1));
  } else if (typeof value === "object") {
    Object.values(value).forEach((v) => collect(v, out, depth + 1));
  }
};

export const matchesSearch = (item, searchTerm) => {
  const words = String(searchTerm || "").toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const parts = [];
  collect(item, parts, 0);
  const haystack = parts.join(" | ").toLowerCase();
  return words.every((word) => haystack.includes(word));
};
