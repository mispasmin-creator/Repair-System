import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { Buffer } from "node:buffer";
import { getRecordedAdvanceBillTotal, getAdvanceBillDisplayTotal } from "../utils/advanceBill.js";

// Load the real adapters with an in-memory client so tests cannot write live data.
const loadWithImports = async (path, replacements) => {
  let source = await readFile(new URL(path, import.meta.url), "utf8");
  for (const [from, to] of replacements) source = source.replaceAll(from, to);
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
};
const fileUrl = (path) => new URL(path, import.meta.url).href;
const writes = [];
const rows = [{ repair_task_no: "TR-1", firm_name: "A", bill_no: "725", type_of_bill: "Independent", total_bill_amount: 1200 }];
globalThis.__advanceBillTestClient = {
  from(table) {
    return {
      select() { return this; },
      order() { return Promise.resolve({ data: rows, error: null }); },
      in() { return Promise.resolve({ data: [], error: null }); },
      upsert(record) { writes.push({ table, record }); return Promise.resolve({ error: null }); },
    };
  },
};
const service = await loadWithImports("./supabaseRepairService.js", [
  ['import { supabase } from "./supabaseClient.js";', 'const supabase = globalThis.__advanceBillTestClient;'],
  ['"../utils/commonBill.js"', JSON.stringify(fileUrl("../utils/commonBill.js"))],
  ['"../utils/firmFlow.js"', JSON.stringify(fileUrl("../utils/firmFlow.js"))],
]);
const pending = await loadWithImports("./pendingCountsService.js", [
  ['import { fetchRepairTasks } from "./repairService";', 'const fetchRepairTasks = async () => [];'],
  ['import { fetchAdvancePayments, isAdvanceRow } from "./advancePaymentService";', 'const fetchAdvancePayments = async () => []; const isAdvanceRow = () => false;'],
  ['"../utils/firmFlow"', JSON.stringify(fileUrl("../utils/firmFlow.js"))],
  ['"../utils/advanceBill.js"', JSON.stringify(fileUrl("../utils/advanceBill.js"))],
]);

test("advance invoice fields survive save and fetch; unrelated updates preserve them", async () => {
  await service.updateAdvancePaymentInSupabase("TR-1", { "Type of Bill": "Independent", "Total Bill Amount": "₹1,200" });
  assert.equal(writes[0].table, "repair_advance");
  assert.equal(writes[0].record.total_bill_amount, 1200);
  assert.equal(writes[0].record.type_of_bill, "Independent");
  await service.updateAdvancePaymentInSupabase("TR-1", { "Received Quantity": "1" });
  assert.equal(Object.hasOwn(writes[1].record, "total_bill_amount"), false);
  const fetched = await service.fetchAdvancePaymentsFromSupabase();
  assert.equal(fetched[0].totalBillAmount, "1200");
  assert.equal(fetched[0].typeOfBill, "Independent");
  await service.updateAdvancePaymentInSupabase("TR-2", { "Type of Bill": "Common", "Total Bill Amount": "0" });
  assert.equal(writes[2].record.total_bill_amount, 0);
});

test("common invoice total uses recorded bills and excludes other firms and payment amounts", () => {
  const parent = { taskNo: "TR-1", firmName: "A", billNo: "725", totalBillAmount: "1200", actualStoreInDate: "26/11/2026" };
  const group = [parent,
    { taskNo: "TR-2", firmName: "A", billNo: "725", totalBillAmount: "0", toBePaidAmount: "500" },
    { taskNo: "TR-3", firmName: "B", billNo: "725", totalBillAmount: "9000" },
  ];
  assert.equal(getRecordedAdvanceBillTotal(parent, group), "1200");
  const merged = pending.mergeAdvanceStoreInIntoTasks([{ "Task No": "TR-1" }], group);
  assert.equal(merged[0]["Total Bill With Transportation"], "1200");
  assert.deepEqual(merged[0]["Common Bill Tasks"], ["TR-2"]);
  assert.equal(getRecordedAdvanceBillTotal({ toBePaidAmount: "16933" }), "");
  assert.equal(getRecordedAdvanceBillTotal({ totalBillAmount: "0" }), "0");
});

test("Accounts shows the same existing advance amount as Make Payment without changing invoice data", () => {
  const advance = { taskNo: "TR-161", firmName: "A", billNo: "121", totalBillAmount: "", toBePaidAmount: "3280.4", actualStoreInDate: "31/10/2026" };
  const raw = { "Task No": "TR-161", Location: "", "Total Bill Amount": "" };
  const result = pending.mergeAdvanceStoreInIntoTasks([raw], [advance])[0];
  assert.equal(result["Total Bill With Transportation"], "3280.4");
  assert.equal(result["Total Bill With Transportation"], getAdvanceBillDisplayTotal(advance, [advance]));
  assert.equal(result["Total Bill Amount"], "");
  assert.equal(result.Location, "");
  assert.equal(advance.totalBillAmount, "");
  assert.equal(raw["Total Bill Amount"], "");
});

test("legacy common bills sum existing payment amounts within the same firm", () => {
  const parent = { taskNo: "TR-166", firmName: "A", billNo: "725", toBePaidAmount: "16933" };
  const group = [parent,
    { taskNo: "TR-165", firmName: "A", billNo: "725", toBePaidAmount: "67" },
    { taskNo: "TR-X", firmName: "B", billNo: "725", toBePaidAmount: "999" },
  ];
  assert.equal(getAdvanceBillDisplayTotal(parent, group), "17000");
  assert.equal(getAdvanceBillDisplayTotal({ totalBillAmount: "0", toBePaidAmount: "999" }), "0");
  assert.equal(getAdvanceBillDisplayTotal({}), "");
});
