import { fetchRepairTasks } from "./repairService";
import { getAdvanceBillDisplayTotal } from "../utils/advanceBill.js";
import { fetchAdvancePayments, isAdvanceRow } from "./advancePaymentService";
import {
  hasCompletedManagementApproval,
  hasCompletedSentToVendor,
  usesDirectStoreInFlow,
} from "../utils/firmFlow";

const hasValue = (value) => Boolean(String(value || "").trim());

const taskNoOf = (task) => task.taskNo || task.repairTaskNo || task["Task No"] || "";
const firmOf = (task) => task.firmName || task["Firm Name"] || "";

const norm = (value) => String(value || "").trim().toLowerCase();
const billNoOf = (task) => task.billNo || task["Bill No."] || "";
const hasBill = (task) => hasValue(billNoOf(task)) && billNoOf(task) !== "-";
const billAmountOf = (task) =>
  parseFloat(
    String(task.totalBillAmount || task["Total Bill Amount"] || "0").replace(/[^0-9.-]+/g, "")
  ) || 0;
const isIndependentOrPaid = (task) =>
  norm(task.typeOfBill || task["Type of Bill"]) === "independent" || billAmountOf(task) > 0;

// Same parsing as CheckMachine / StoreIn pages: "Common Bill Tasks" column,
// falling back to the "Common Bill with:" remark.
const parseCommonLinked = (row) => {
  const raw = row["Common Bill Tasks"];
  if (Array.isArray(raw)) return raw;
  if (raw) {
    const text = String(raw);
    try {
      return text.startsWith("[")
        ? JSON.parse(text)
        : text.split(",").map((s) => s.trim()).filter(Boolean);
    } catch (_) {
      return text.split(",").map((s) => s.trim()).filter(Boolean);
    }
  }
  const remark = row["Remark"] || "";
  if (remark.includes("Common Bill with:")) {
    return (remark.split("Common Bill with:")[1] || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
};

// CheckMachine / StoreIn pages: child = listed in another task's common-bill links.
const buildLinkedChildSet = (rows) => {
  const children = new Set();
  rows.forEach((row) => parseCommonLinked(row).forEach((no) => children.add(norm(no))));
  return children;
};

// Posting / MakePayment pages (normal flow): rows sharing a Bill No. form a group;
// the independent / amount-bearing row (else the first) is the parent.
const buildBillChildSet = (rows) => {
  const groups = {};
  rows.forEach((row) => {
    if (hasBill(row)) (groups[billNoOf(row)] ||= []).push(row);
  });
  const children = new Set();
  Object.values(groups).forEach((group) => {
    if (group.length < 2) return;
    const parent = group.find(isIndependentOrPaid) || group[0];
    group.forEach((row) => {
      if (row !== parent) children.add(taskNoOf(row));
    });
  });
  return children;
};

// Advance flow: group by firm + Bill No. Parent is the first row (or, with
// `pickPaidParent`, the independent / amount-bearing row like MakePayment).
const buildAdvanceChildSet = (rows, pickPaidParent = false) => {
  const groups = {};
  rows.forEach((row) => {
    if (hasBill(row)) (groups[`${norm(firmOf(row))}|${billNoOf(row)}`] ||= []).push(row);
  });
  const children = new Set();
  Object.values(groups).forEach((group) => {
    if (group.length < 2) return;
    const parent = (pickPaidParent && group.find(isIndependentOrPaid)) || group[0];
    group.forEach((row) => {
      if (row !== parent) children.add(taskNoOf(row));
    });
  });
  return children;
};

// Advance entries keep their Store In date in the Advance table, not in the
// Repair System row, so Accounts would never see them. This copies that date
// into "Actual 3" and applies the same common-bill grouping as the other pages
// (firm + Bill No.; first row is the parent, the rest become its children).
export const mergeAdvanceStoreInIntoTasks = (rawTasks = [], advanceTasks = []) => {
  const isDone = (task) => hasValue(task.actualStoreInDate);
  const withTaskNo = advanceTasks.filter((task) => taskNoOf(task));
  if (!withTaskNo.some(isDone)) return rawTasks;

  // Group the WHOLE advance list (done or not) by firm + Bill No., exactly like the
  // other pages do, so siblings that are not stored in yet still stay under the parent.
  const groups = {};
  withTaskNo.forEach((task) => {
    if (hasBill(task)) (groups[`${norm(firmOf(task))}|${billNoOf(task)}`] ||= []).push(task);
  });

  // taskNo -> { adv, children[], parent }
  const info = new Map();
  const add = (task) => {
    if (!info.has(taskNoOf(task))) info.set(taskNoOf(task), { adv: task, children: [], parent: "" });
    return info.get(taskNoOf(task));
  };

  Object.values(groups).forEach((group) => {
    // Parent = first row of the group (same as Store In page) if stored in, else the first stored-in row.
    const parent = isDone(group[0]) ? group[0] : group.find(isDone);
    if (!parent) return;
    const parentEntry = add(parent);
    group.forEach((task) => {
      if (task === parent) return;
      const entry = add(task);
      entry.parent = taskNoOf(parent);
      parentEntry.children.push(taskNoOf(task));
    });
  });
  // Stored-in rows without a Bill No. stand alone.
  withTaskNo.filter((task) => isDone(task) && !hasBill(task)).forEach(add);

  return rawTasks.map((row) => {
    const entry = info.get(taskNoOf(row));
    if (!entry) return row;
    const { adv } = entry;
    const merged = {
      ...row,
      isAdvanceEntry: true,
      // Bill details live in the Advance table for these entries.
      "Bill No.": row["Bill No."] || adv.billNo || "",
      "Type of Bill": row["Type of Bill"] || adv.typeOfBill || "",
      "Total Bill Amount": row["Total Bill Amount"] || adv.totalBillAmount || "",
      "Total Bill With Transportation": row["Total Bill With Transportation"] || getAdvanceBillDisplayTotal(adv, withTaskNo),
      "To Be Paid Amount": row["To Be Paid Amount"] || adv.toBePaidAmount || "",
      "Bill Image": row["Bill Image"] || adv.billImageLink || "",
      "Vendor Name": row["Vendor Name"] || adv.vendorName || "",
      "Payment Type": row["Payment Type"] || adv.paymentType || "",
    };
    if (isDone(adv)) merged["Actual 3"] = row["Actual 3"] || adv.actualStoreInDate;
    if (entry.children.length > 0 && !hasValue(row["Common Bill Tasks"])) {
      merged["Common Bill Tasks"] = entry.children;
    }
    if (entry.parent && !hasValue(row["Common Parent Task"])) {
      merged["Common Parent Task"] = entry.parent;
    }
    return merged;
  });
};

export const computePendingCounts = (rawTasks = [], advanceTasks = []) => {
  const advanceTaskNos = new Set(advanceTasks.map(taskNoOf).filter(Boolean));
  const normalFlowTasks = rawTasks.filter(
    (task) => !(isAdvanceRow(task) && advanceTaskNos.has(taskNoOf(task)))
  );

  const linkedChildren = buildLinkedChildSet(rawTasks);
  const billChildren = buildBillChildSet(rawTasks);
  const advChildrenFirst = buildAdvanceChildSet(advanceTasks);
  const advChildrenPaid = buildAdvanceChildSet(advanceTasks, true);

  const notLinkedChild = (task) => !linkedChildren.has(norm(taskNoOf(task)));
  const notBillChild = (task) => !billChildren.has(taskNoOf(task));
  const notAdvChild = (task) => !advChildrenFirst.has(taskNoOf(task));
  const notAdvPaidChild = (task) => !advChildrenPaid.has(taskNoOf(task));

  const sentPending = rawTasks.filter(
    (task) => hasValue(task["Planned 1"]) && !hasCompletedSentToVendor(task)
  ).length;

  const managementPending = rawTasks.filter(
    (task) => hasValue(task["Actual 1"]) && !hasCompletedManagementApproval(task)
  ).length;

  const normalCheckPending = normalFlowTasks.filter(
    (task) =>
      hasValue(task["Management Approval Date"]) &&
      !hasValue(task["Actual 2"]) &&
      notLinkedChild(task)
  );
  const advanceCheckPending = advanceTasks.filter((task) => {
    // Make Payment is a parallel step: Check Machine opens after Process for payment.
    const prerequisiteComplete = usesDirectStoreInFlow(firmOf(task))
      ? task.managementApprovalDate
      : task.actualPosting;
    return (
      hasValue(prerequisiteComplete) &&
      !hasValue(task.actualCheckMachineDate) &&
      notAdvChild(task)
    );
  });

  const normalPostingPending = normalFlowTasks.filter(
    (task) =>
      !usesDirectStoreInFlow(firmOf(task)) &&
      hasValue(task["Actual 2"]) &&
      !hasValue(task["Actual Posting"]) &&
      notBillChild(task)
  );
  const advancePostingPending = advanceTasks.filter(
    (task) =>
      !usesDirectStoreInFlow(firmOf(task)) &&
      hasValue(task.managementApprovalDate) &&
      !hasValue(task.actualPosting) &&
      notAdvChild(task)
  );

  const normalPaymentPending = normalFlowTasks.filter(
    (task) =>
      !usesDirectStoreInFlow(firmOf(task)) &&
      hasValue(task["Actual Posting"]) &&
      !hasValue(task["Actual 4"]) &&
      notBillChild(task)
  );
  const advancePaymentPending = advanceTasks.filter(
    (task) =>
      !usesDirectStoreInFlow(firmOf(task)) &&
      hasValue(task.actualPosting) &&
      !hasValue(task.actualPaymentDate) &&
      notAdvPaidChild(task)
  );

  const normalStorePending = normalFlowTasks.filter((task) => {
    // Make Payment is a parallel step: Store In opens after Process for payment.
    const prerequisiteComplete = usesDirectStoreInFlow(firmOf(task))
      ? task["Actual 2"]
      : task["Actual Posting"];
    return (
      hasValue(prerequisiteComplete) &&
      !hasValue(task["Actual 3"]) &&
      notLinkedChild(task)
    );
  });
  const advanceStorePending = advanceTasks.filter(
    (task) =>
      hasValue(task.actualCheckMachineDate) &&
      !hasValue(task.actualStoreInDate) &&
      notAdvChild(task)
  );

  // Accounts page only lists Store-In-complete rows that are not common-bill children.
  const accountsPending = mergeAdvanceStoreInIntoTasks(rawTasks, advanceTasks).filter(
    (task) =>
      hasValue(task["Actual 3"]) &&
      !hasValue(task["Common Parent Task"]) &&
      !hasValue(task["Accounts Actual 4"])
  ).length;

  // MakePayment page groups its pending list by Bill No. (advance rows without a
  // Bill No. by firm + amount), so count groups instead of rows.
  const paymentGroupCount = (normalRows, advRows) => {
    const keys = new Set();
    normalRows.forEach((task) =>
      keys.add(hasBill(task) ? billNoOf(task) : `NO-BILL-${taskNoOf(task)}`)
    );
    advRows.forEach((task) =>
      keys.add(
        hasBill(task)
          ? billNoOf(task)
          : `ADV-${norm(firmOf(task))}-${task.totalBillAmount}`
      )
    );
    return keys.size;
  };

  return {
    "sent-machine": sentPending,
    "management-approval": managementPending,
    "check-machine": normalCheckPending.length + advanceCheckPending.length,
    posting: normalPostingPending.length + advancePostingPending.length,
    "make-payment": paymentGroupCount(normalPaymentPending, advancePaymentPending),
    "store-in": normalStorePending.length + advanceStorePending.length,
    accounts: accountsPending,
  };
};

export const fetchPendingCounts = async (userFirmName = "") => {
  const [rawTasks, advanceTasks] = await Promise.all([
    fetchRepairTasks(userFirmName, { force: true }),
    fetchAdvancePayments(userFirmName, true),
  ]);

  return computePendingCounts(rawTasks, advanceTasks);
};
