// An invoice total is separate from the advance/payment amount. Only sum
// recorded invoice amounts, scoped to the same firm and bill number.
export const getRecordedAdvanceBillTotal = (task, tasks = []) => {
  if (!task) return "";
  const norm = (value) => String(value || "").trim().toLowerCase();
  const billNo = norm(task.billNo);
  const group = billNo && billNo !== "-"
    ? tasks.filter((row) => norm(row.firmName) === norm(task.firmName) && norm(row.billNo) === billNo)
    : [];
  const rows = group.length ? group : [task];
  const recorded = rows.filter((row) =>
    row.totalBillAmount !== null && row.totalBillAmount !== undefined && row.totalBillAmount !== ""
  );
  if (!recorded.length) return "";
  return String(recorded.reduce((sum, row) => {
    const amount = Number(String(row.totalBillAmount).replace(/[^0-9.-]+/g, ""));
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0));
};

// Match Make Payment's display for older advance entries. This fallback only
// displays payment data; it never writes an invoice amount to the database.
export const getAdvanceBillDisplayTotal = (task, tasks = []) => {
  if (!task) return "";
  const recorded = getRecordedAdvanceBillTotal(task, tasks);
  if (recorded !== "") return recorded;
  const norm = (value) => String(value || "").trim().toLowerCase();
  const billNo = norm(task.billNo);
  const group = billNo && billNo !== "-"
    ? tasks.filter((row) => norm(row.firmName) === norm(task.firmName) && norm(row.billNo) === billNo)
    : [];
  const total = (group.length ? group : [task]).reduce((sum, row) => {
    const amount = Number(String(row.toBePaidAmount || "0").replace(/[^0-9.-]+/g, ""));
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);
  return total > 0 ? String(total) : "";
};
