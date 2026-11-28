import React, { useEffect, useState } from "react";
import { Search, Filter, Package, Loader2Icon, Zap, Upload, FileText, CheckCircle2 } from "lucide-react";
import Button from "../ui/Button";
import { matchesSearch } from "../../utils/search";
import Pagination, { usePagination } from "../ui/Pagination";
import { PlannedActualHeads, PlannedActualCells } from "../ui/PlannedActualCells";
import Modal from "../ui/Modal";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "../ui/Table";
import { useAuth } from "../../context/AuthContext";
import { usePermission } from "../../hooks/usePermission";
import useDataStore from "../../store/dataStore";
import toast from "react-hot-toast";
import { fetchRepairTasks as fetchRepairTasksSvc, invalidateRepairTasksCache } from "../../services/repairService";
import { fetchAdvancePayments, updateAdvancePayment, getTodayIST, isAdvanceRow } from "../../services/advancePaymentService";
import { updateRepairTaskInSupabase } from "../../services/supabaseRepairService";
import { openDrivePreview } from "../../utils/driveUtils";
import { uploadFileToSupabase } from "../../services/storageService";
import { usesDirectStoreInFlow } from "../../utils/firmFlow";
import { notifyPendingCountsChanged } from "../../utils/pendingCountEvents";
import CommonTasksRow from "../ui/CommonTasksRow";
import { buildCommonItems } from "../../utils/commonTasks";

const StoreIn = () => {
  const { user } = useAuth();
  const { canWrite } = usePermission("Store In");
  const {
    repairTasks,
    pendingRepairTasks,
    historyRepairTasks,
    setRepairTasks,
    setPendingRepairTasks,
    setHistoryRepairTasks,
    updateRepairTask
  } = useDataStore();
  
  const [activeTab, setActiveTab] = useState("pending");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedTask, setSelectedTask] = useState(null);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [formData, setFormData] = useState({
    receivedQuantity: "",
    billMatch: false,
    productImage: "",
    billNo: ""
  });

  // States for updating/correcting Bill Image
  const [isBillModalOpen, setIsBillModalOpen] = useState(false);
  const [taskForBillUpdate, setTaskForBillUpdate] = useState(null);
  const [newBillFile, setNewBillFile] = useState(null);
  const [billUploadLoading, setBillUploadLoading] = useState(false);
  const [expandedCommon, setExpandedCommon] = useState({});

  const [showFilters, setShowFilters] = useState(false);
  const [selectedFirm, setSelectedFirm] = useState("All");
  const [selectedPriority, setSelectedPriority] = useState("All");
  const [selectedDepartment, setSelectedDepartment] = useState("All");

  // Dynamically compute unique values for filters from repairTasks
  const uniqueFirms = ["All", ...new Set(repairTasks.map(t => t.firmName).filter(Boolean))];
  const uniqueDepartments = ["All", ...new Set(repairTasks.map(t => t.department).filter(Boolean))];

  // Safe filtering with search and dropdown filters
  const filterList = (list) => {
    return list
      .filter((task) => selectedFirm === "All" || task.firmName === selectedFirm)
      .filter((task) => selectedDepartment === "All" || task.department === selectedDepartment)
      .filter((task) => selectedPriority === "All" || (task.priority || "").toLowerCase() === selectedPriority.toLowerCase())
      .filter((task) => matchesSearch(task, searchTerm));
  };

  const filteredPendingTasks = filterList(pendingRepairTasks);
  const filteredHistoryTasks = filterList(historyRepairTasks);
  const pagPending = usePagination(filteredPendingTasks, `${searchTerm}|${selectedFirm}|${selectedDepartment}|${selectedPriority}`);
  const pagHistory = usePagination(filteredHistoryTasks, `${searchTerm}|${selectedFirm}|${selectedDepartment}|${selectedPriority}`);

  const handleMaterialClick = (task) => {
    if (!canWrite) return;
    setSelectedTask(task);
    setFormData({
      receivedQuantity: task.receivedQuantity || "",
      billMatch: task.billMatch === "Yes",
      productImage: "",
      billNo: task.billNo || ""
    });
    setIsModalOpen(true);
  };

  const SCRIPT_URL = import.meta.env.VITE_SCRIPT_URL;
  const SHEET_Id = import.meta.env.VITE_SHEET_ID;
  const FOLDER_ID = import.meta.env.VITE_FOLDER_ID;

  const fetchAllTasks = async (isBackground = false) => {
    try {
      if (!isBackground) setLoadingTasks(true);

      // Start the Advance sheet request in parallel with the Repair System one
      const advancePromise = fetchAdvancePayments(user?.firmName);
      advancePromise.catch(() => {});

      // Use shared service — returns objects keyed by sheet header names (Row 6)
      const rawTasks = await fetchRepairTasksSvc(user?.firmName);

      const formattedTasks = rawTasks.map((row, index) => {
        // Parse Common Bill Tasks
        let commonLinked = [];
        const rawCommon = row["Common Bill Tasks"] || "";
        if (rawCommon) {
          try {
            commonLinked = Array.isArray(rawCommon)
              ? rawCommon
              : rawCommon.startsWith("[")
              ? JSON.parse(rawCommon)
              : rawCommon.split(",").map((s) => s.trim()).filter(Boolean);
          } catch (_) {
            commonLinked = rawCommon.split(",").map((s) => s.trim()).filter(Boolean);
          }
        } else if (row["Remark"] && row["Remark"].includes("Common Bill with:")) {
          const after = row["Remark"].split("Common Bill with:")[1] || "";
          commonLinked = after.split(",").map((s) => s.trim()).filter(Boolean);
        }

        return {
          id: `store-task-${index}`,
          taskNo: row["Task No"] || "",
          firmName: row["Firm Name"] || "",
          serialNo: row["Serial No"] || "",
          machineName: row["Machine Name"] || "",
          machinePartName: row["Machine Part Name"] || "",
          doerName: row["Indentor Name"] || row["Doer Name"] || row["Authorized Name"] || "",
          nameOfIndenter: row["Indentor Name"] || row["Doer Name"] || row["Authorized Name"] || "",
          problem: row["Problem With Machine"] || row["Problem"] || "",
          priority: row["Priority"] || "",
          department: row["Department"] || "",
          location: row["Location"] || "",
          planned: row["Planned 1"] || "",
          actual: row["Actual 1"] || "",
          vendorName: row["Vendor Name"] || "",
          leadTimeToDeliverDays: row["Lead Time To Deliver ( In No. Of Days)"] || "",
          transporterName: row["(Transporter Name)"] || "",
          transportationCharges: row["Transportation Charges"] || "",
          paymentType: row["Payment Type"] || "",
          isAdvancePayment: isAdvanceRow(row),
          howMuch: row["How Much"] || "",
          planned1: row["Planned 2"] || "",
          actual1: row["Actual 2"] || "",
          billImage: row["Bill Image"] || "",
          billNo: row["Bill No."] || "",
          typeOfBill: row["Type of Bill"] || "",
          totalBillAmount: row["Total Bill Amount"] || "",
          totalBillWithTransportation: row["Total Bill With Transportation"] || "",
          toBePaidAmount: row["To Be Paid Amount"] || "",
          planned2:
            row["Planned 3"] ||
            (usesDirectStoreInFlow(row["Firm Name"]) ? row["Actual 2"] || "" : ""),
          actual2: row["Actual 3"] || "",
          actualPayment: row["Actual 4"] || "",
          actualPosting: row["Actual Posting"] || "",
          receivedQuantity: row["Received Quantity"] || "",
          billMatch: row["Bill Match"] || "",
          productImage: row["Product Image"] || "",
          commonTasksLinked: commonLinked,
        };
      });

      setRepairTasks(formattedTasks);

      // Helper: check if taskNo is a child of any other task
      const isChildTask = (taskNo) => {
        const normalized = (taskNo || "").trim().toLowerCase();
        return formattedTasks.some((other) =>
          other.commonTasksLinked?.some(
            (childNo) => (childNo || "").trim().toLowerCase() === normalized
          )
        );
      };

      // Direct-flow firms enter after Check Machine; other firms enter right after
      // Process for payment (Posting). Make Payment runs in parallel and never blocks this.
      const normalPending = formattedTasks.filter((t) => {
        const prerequisiteComplete = usesDirectStoreInFlow(t.firmName)
          ? t.actual1
          : t.actualPosting;
        return prerequisiteComplete && !t.actual2 && !isChildTask(t.taskNo);
      });
      // Normal history: Store In filled (Actual 3) — child tasks hidden
      const normalHistory = formattedTasks.filter(
        (t) => t.actual2 && !isChildTask(t.taskNo)
      );

      // Advance Step 5 pending: Actual Check Machine Date filled + Actual Store In Date empty
      let advPending = [];
      let advHistory = [];
      let advWithParentFlag = [];
      try {
        const firmFiltered = await advancePromise;
        const storeReadyTasks = firmFiltered.map((task) => ({
          ...task,
          plannedStoreIn:
            task.plannedStoreIn ||
            (usesDirectStoreInFlow(task.firmName) ? task.actualCheckMachineDate : ""),
        }));

        // Mark child tasks for advance payments too (Firm Name + Bill No. based grouping as Normal)
        advWithParentFlag = storeReadyTasks.map((task) => {
          if (!task.billNo || task.billNo === "-") {
            return { ...task, isChildTask: false, commonTasksLinked: [] };
          }
          const sameGroup = (other) =>
            other.billNo === task.billNo &&
            (other.firmName || "").toLowerCase().trim() === (task.firmName || "").toLowerCase().trim();
          const siblings = storeReadyTasks.filter(
            (other) => sameGroup(other) && other.taskNo !== task.taskNo
          );
          if (siblings.length === 0) {
            return { ...task, isChildTask: false, commonTasksLinked: [] };
          }
          const group = storeReadyTasks.filter(sameGroup);
          const isChildAdv = group[0]?.taskNo !== task.taskNo;
          return {
            ...task,
            isChildTask: isChildAdv,
            commonTasksLinked: isChildAdv ? [] : siblings.map((t) => t.taskNo),
          };
        });

        advPending = advWithParentFlag.filter(
          (t) => t.actualCheckMachineDate && !t.actualStoreInDate && !t.isChildTask
        );
        advHistory = advWithParentFlag.filter(
          (t) => t.actualCheckMachineDate && t.actualStoreInDate && !t.isChildTask
        );
      } catch (advErr) {
        console.warn("Could not fetch advance tasks for StoreIn:", advErr);
      }

      // Advance tasks already moved to the Advance sheet continue from there,
      // so hide them from the normal (Repair System) lists.
      const advTaskNos = new Set(advWithParentFlag.map((t) => (t.taskNo || "").trim()));
      const inNormalFlow = (t) => !(t.isAdvancePayment && advTaskNos.has((t.taskNo || "").trim()));

      setPendingRepairTasks([...normalPending.filter(inNormalFlow), ...advPending]);
      setHistoryRepairTasks([...normalHistory.filter(inNormalFlow), ...advHistory]);

      // Also merge advance tasks into `repairTasks` so any common-task lookup
      // can resolve linked advance child tasks' details.
      setRepairTasks([...formattedTasks, ...advWithParentFlag]);

    } catch (err) {
      console.error("Error fetching tasks:", err);
      toast.error("Failed to fetch tasks");
    } finally {
      setLoadingTasks(false);
    }
  };

  useEffect(() => {
    const hasData = repairTasks && repairTasks.length > 0;
    fetchAllTasks(hasData);
  }, []);

  const uploadFile = async (file, prefix = "store") => {
    try {
      const url = await uploadFileToSupabase(file, prefix);
      return url;
    } catch (err) {
      console.error("Supabase Storage error:", err);
      toast.error(err.message || "❌ File upload failed");
      return "";
    }
  };

  const handleSubmit = async (e) => {
    if (!canWrite) return;
    e.preventDefault();

    try {
      setSubmitLoading(true);
      let productImageUrl = "";
      if (formData.productImage) {
        productImageUrl = await uploadFile(formData.productImage, "store_product");
      }

      const todayIST = getTodayIST();

      if (selectedTask.isAdvance) {
        // ── ADVANCE TASK: Update "Repair FMS Advance Payment" sheet (Step 5) ──
        const result = await updateAdvancePayment(selectedTask.taskNo, {
          "Actual Store In Date": todayIST,
          "Received Quantity": formData.receivedQuantity || "",
          "Store In Done By": user?.name || "",
          "Product Image": productImageUrl || "",
        });

        if (result.success) {
          toast.success("✅ Advance Store In submitted successfully!");
          notifyPendingCountsChanged();
          setIsModalOpen(false);
          fetchAllTasks(true);
        } else {
          toast.error("❌ Failed: " + (result.message || "Unknown error"));
        }
        return;
      }

      // ── NORMAL TASK: Update Repair System sheet (Actual 3) ──
      const payload = {
        action: "update1",
        sheetName: "Repair System",
        taskNo: selectedTask.taskNo,
        "Actual 3": todayIST,
        "Received Quantity": formData.receivedQuantity,
        "Bill Match": formData.billMatch ? "Yes" : "No",
        "Product Image": productImageUrl,
      };

      const response = await fetch(SCRIPT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams(payload).toString(),
      });

      const result = await response.json();

      if (result.success) {
        // Direct sync to Supabase
        await updateRepairTaskInSupabase(selectedTask.taskNo, {
          "Actual 3": todayIST,
          "Received Quantity": formData.receivedQuantity,
          "Bill Match": formData.billMatch ? "Yes" : "No",
          "Product Image": productImageUrl,
        }).catch((err) => console.error("Supabase direct update error:", err));

        // Update the Zustand store - preserving Check Machine billImage intact
        updateRepairTask(selectedTask.taskNo, {
          actual2: todayIST,
          receivedQuantity: formData.receivedQuantity,
          billMatch: formData.billMatch ? "Yes" : "No",
          productImage: productImageUrl
        });
        
        // Refresh data after successful update
        await fetchAllTasks();
        
        toast.success("✅ Store In submitted successfully");
        notifyPendingCountsChanged();
        setIsModalOpen(false);
      } else {
        toast.error("❌ Failed to update task: " + result.message);
      }
    } catch (error) {
      console.error("Submit error:", error);
      toast.error("❌ Something went wrong while submitting");
    } finally {
      setSubmitLoading(false);
    }
  };

  const handleOpenBillUpdate = (task) => {
    if (!canWrite) return;
    setTaskForBillUpdate(task);
    setNewBillFile(null);
    setIsBillModalOpen(true);
  };

  const handleSaveBillUpdate = async (e) => {
    if (!canWrite) return;
    e.preventDefault();
    if (!newBillFile || !taskForBillUpdate) {
      toast.error("Please select a bill image to upload");
      return;
    }

    try {
      setBillUploadLoading(true);
      const billUrl = await uploadFile(newBillFile, "store_bill");
      if (!billUrl) {
        toast.error("❌ Failed to upload bill to Supabase Storage");
        return;
      }

      if (taskForBillUpdate.isAdvance) {
        await updateAdvancePayment(taskForBillUpdate.taskNo, {
          "Bill Image Link": billUrl,
        });
      } else {
        const payload = {
          action: "update1",
          sheetName: "Repair System",
          taskNo: taskForBillUpdate.taskNo,
          "Bill Image": billUrl,
        };

        await fetch(SCRIPT_URL, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams(payload).toString(),
        }).catch((err) => console.error("Sheet bill update err:", err));

        await updateRepairTaskInSupabase(taskForBillUpdate.taskNo, {
          "Bill Image": billUrl,
        });
      }

      // Update Zustand store and in-memory lists immediately
      updateRepairTask(taskForBillUpdate.taskNo, {
        billImage: billUrl,
        billImageLink: billUrl,
      });

      setRepairTasks((prev) =>
        prev.map((t) =>
          t.taskNo === taskForBillUpdate.taskNo
            ? { ...t, billImage: billUrl, billImageLink: billUrl }
            : t
        )
      );
      setHistoryRepairTasks((prev) =>
        prev.map((t) =>
          t.taskNo === taskForBillUpdate.taskNo
            ? { ...t, billImage: billUrl, billImageLink: billUrl }
            : t
        )
      );
      setPendingRepairTasks((prev) =>
        prev.map((t) =>
          t.taskNo === taskForBillUpdate.taskNo
            ? { ...t, billImage: billUrl, billImageLink: billUrl }
            : t
        )
      );

      // Invalidate cache and re-fetch to ensure sync
      invalidateRepairTasksCache();

      toast.success("✅ Bill image replaced successfully!");
      setIsBillModalOpen(false);
      setNewBillFile(null);
      await fetchAllTasks(true);
    } catch (err) {
      console.error("Bill update error:", err);
      toast.error("❌ Failed to update bill image");
    } finally {
      setBillUploadLoading(false);
    }
  };

  const formatCurrency = (amount) => {
    if (!amount || isNaN(Number(amount))) return "-";
    return `₹${Number(amount).toLocaleString()}`;
  };

  // For a task, returns the Total Bill Amount to display:
  // Always prioritizes task.totalBillAmount if available.
  const getDisplayTotalAmount = (task) => {
    if (!task) return "";
    if (task.totalBillWithTransportation && task.totalBillWithTransportation !== "-") {
      return task.totalBillWithTransportation;
    }
    if (task.totalBillAmount && task.totalBillAmount !== "-") return task.totalBillAmount;
    const ownAmt = parseFloat((task.toBePaidAmount || "0").toString().replace(/[^0-9.-]+/g, "")) || 0;
    const linkedAmt = (task.commonTasksLinked || []).reduce((sum, childNo) => {
      const childTask = repairTasks.find((t) => t.taskNo === childNo);
      const amt = parseFloat((childTask?.toBePaidAmount || "0").toString().replace(/[^0-9.-]+/g, "")) || 0;
      return sum + amt;
    }, 0);
    const combined = ownAmt + linkedAmt;
    return combined > 0 ? combined : "";
  };

  const commonKey = (task) => task.taskNo || task.repairTaskNo || "";
  const toggleCommonTasks = (task) => {
    if (!task.commonTasksLinked?.length) return;
    const key = commonKey(task);
    setExpandedCommon((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const rowProps = (task) => ({
    onClick: (event) => {
      if (event.target.closest("button, a, input, select, textarea, label")) return;
      toggleCommonTasks(task);
    },
    className: task.commonTasksLinked?.length ? "cursor-pointer bg-indigo-50/20" : "",
  });
  const findCommonTask = (taskNo) => repairTasks.find((task) => task.taskNo === taskNo);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gray-900">Store In</h1>
      </div>

      <div className="bg-white rounded-lg shadow-sm border border-gray-200">
        <div className="border-b border-gray-200">
          <nav className="flex space-x-8 px-6">
            <button
              onClick={() => setActiveTab("pending")}
              className={`py-4 px-1 text-sm font-medium border-b-2 transition-colors duration-200 ${
                activeTab === "pending"
                  ? "border-blue-500 text-blue-600"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              Pending ({filteredPendingTasks.length})
            </button>
            <button
              onClick={() => setActiveTab("history")}
              className={`py-4 px-1 text-sm font-medium border-b-2 transition-colors duration-200 ${
                activeTab === "history"
                  ? "border-blue-500 text-blue-600"
                  : "border-transparent text-gray-500 hover:text-gray-700"
              }`}
            >
              History ({filteredHistoryTasks.length})
            </button>
          </nav>
        </div>

        <div className="p-6 border-b border-gray-200">
          <div className="flex items-center space-x-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
              <input
                type="text"
                placeholder="Search tasks..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              />
            </div>
            <Button 
              variant={showFilters ? "primary" : "secondary"} 
              size="sm"
              onClick={() => setShowFilters(!showFilters)}
            >
              <Filter className="w-4 h-4 mr-2" />
              Filter
            </Button>
            <Button 
              variant="secondary" 
              size="sm" 
              onClick={fetchAllTasks}
              disabled={loadingTasks}
            >
              {loadingTasks ? "Refreshing..." : "Refresh"}
            </Button>
          </div>

          {showFilters && (
            <div className="mt-4 pt-4 border-t border-gray-200 grid grid-cols-1 sm:grid-cols-3 gap-4 animate-fadeIn">
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Firm Name</label>
                <select
                  value={selectedFirm}
                  onChange={(e) => setSelectedFirm(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white text-sm"
                >
                  {uniqueFirms.map((firm) => (
                    <option key={firm} value={firm}>{firm}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Department</label>
                <select
                  value={selectedDepartment}
                  onChange={(e) => setSelectedDepartment(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white text-sm"
                >
                  {uniqueDepartments.map((dept) => (
                    <option key={dept} value={dept}>{dept}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase mb-1">Priority</label>
                <select
                  value={selectedPriority}
                  onChange={(e) => setSelectedPriority(e.target.value)}
                  className="w-full p-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 bg-white text-sm"
                >
                  <option value="All">All Priorities</option>
                  <option value="Critical">Critical</option>
                  <option value="High">High</option>
                  <option value="Medium">Medium</option>
                  <option value="Low">Low</option>
                </select>
              </div>
            </div>
          )}
        </div>
            {activeTab === "pending" && (
          <div>
            <Table containerClassName="max-h-[calc(100vh-260px)] overflow-y-auto">
              <TableHeader className="sticky top-0 z-10 bg-gray-50">
                <TableHead className="min-w-[100px] text-center">Action</TableHead>
                <TableHead className="min-w-[120px]">Task Number</TableHead>
                <TableHead className="min-w-[130px]">Firm Name</TableHead>
                <TableHead className="min-w-[150px]">Machine Name</TableHead>
                <TableHead className="min-w-[120px]">Serial No</TableHead>
                <TableHead className="min-w-[130px]">Indentor Name</TableHead>
                <TableHead className="min-w-[140px]">Vendor Name</TableHead>
                <TableHead className="min-w-[100px]">Lead Time</TableHead>
                <TableHead className="min-w-[120px]">Payment Type</TableHead>
                <TableHead className="min-w-[140px]">Transporter Amount</TableHead>
                <TableHead className="min-w-[120px]">Bill Image</TableHead>
                <TableHead className="min-w-[120px]">Bill No</TableHead>
                <TableHead className="min-w-[120px]">Total Bill Amount</TableHead>
                <TableHead className="min-w-[120px]">To Be Paid</TableHead>
                <PlannedActualHeads plannedOnly />
              </TableHeader>
              <TableBody>
                {loadingTasks ? (
                  <TableRow>
                    <TableCell colSpan={16} className="text-center py-12">
                      <div className="flex flex-col items-center justify-center">
                        <div className="w-9 h-9 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                        <p className="mt-3 text-sm text-gray-500 font-medium">Loading tasks...</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredPendingTasks.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={16} className="text-center py-12 text-gray-500">
                      No pending tasks found
                    </TableCell>
                  </TableRow>
                ) : (
                  pagPending.pageItems.map((task) => (
                    <React.Fragment key={task.id || task.taskNo}>
                    <TableRow {...rowProps(task)}>
                      <TableCell className="text-center">
                        {canWrite ? (
<Button
                          size="sm"
                          onClick={() => handleMaterialClick(task)}
                          className="flex items-center mx-auto"
                        >
                          <Package className="w-3.5 h-3.5 mr-1" />
                          Material
                        </Button>
) : (
<span className="text-gray-300 text-xs" title="View only">—</span>
)}
                      </TableCell>
                      <TableCell className="font-medium text-blue-600">
                        <div>{task.taskNo || "-"}</div>
                        {task.commonTasksLinked?.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleCommonTasks(task)}
                            aria-expanded={Boolean(expandedCommon[commonKey(task)])}
                            className="mt-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                          >
                            🔗 {task.commonTasksLinked.length} Common
                          </button>
                        )}
                      </TableCell>
                      <TableCell>{task.firmName || "-"}</TableCell>
                      <TableCell className="font-medium text-gray-900">{task.machineName || "-"}</TableCell>
                      <TableCell>{task.serialNo || "-"}</TableCell>
                      <TableCell>{task.doerName || "-"}</TableCell>
                      <TableCell>{task.vendorName || "-"}</TableCell>
                      <TableCell>{task.leadTimeToDeliverDays ? `${task.leadTimeToDeliverDays} Days` : "-"}</TableCell>
                      <TableCell>{task.paymentType || "-"}</TableCell>
                      <TableCell>{task.howMuch ? `₹${Number(task.howMuch).toLocaleString()}` : "-"}</TableCell>
                      <TableCell>
                        {(() => {
                          const billImg = task.billImage || task.billImageLink;
                          return billImg ? (
                            <button
                              type="button"
                              className="text-blue-600 underline text-sm hover:text-blue-800 font-medium cursor-pointer"
                              onClick={() => openDrivePreview(billImg)}
                            >
                              View Bill
                            </button>
                          ) : (
                            <span className="text-gray-400 text-xs">No Bill</span>
                          );
                        })()}
                      </TableCell>
                      <TableCell>{task.billNo || "-"}</TableCell>
                      <TableCell>{formatCurrency(getDisplayTotalAmount(task))}</TableCell>
                      <TableCell className="font-medium text-gray-900">{formatCurrency(task.toBePaidAmount)}</TableCell>
                      <PlannedActualCells plannedOnly planned={task.isAdvance ? task.plannedStoreIn : task.planned2} actual={task.isAdvance ? task.actualStoreInDate : task.actual2} />
                    </TableRow>
                    {expandedCommon[commonKey(task)] && task.commonTasksLinked?.length > 0 && (
                      <CommonTasksRow colSpan={16} parent={task} items={buildCommonItems(task, findCommonTask)} />
                    )}
                    </React.Fragment>
                  ))
                )}
              </TableBody>
            </Table>
            <Pagination pagination={pagPending} />
          </div>
        )}

        {activeTab === "history" && (
          <div>
            <Table containerClassName="max-h-[calc(100vh-260px)] overflow-y-auto">
              <TableHeader className="sticky top-0 z-10 bg-gray-50">
                <TableHead className="min-w-[120px]">Task Number</TableHead>
                <TableHead className="min-w-[130px]">Firm Name</TableHead>
                <TableHead className="min-w-[150px]">Machine Name</TableHead>
                <TableHead className="min-w-[120px]">Serial No</TableHead>
                <TableHead className="min-w-[140px]">Part Name</TableHead>
                <TableHead className="min-w-[140px]">Vendor Name</TableHead>
                <TableHead className="min-w-[120px]">Payment Type</TableHead>
                <TableHead className="min-w-[130px]">Received Quantity</TableHead>
                <TableHead className="min-w-[120px]">Bill No</TableHead>
                <TableHead className="min-w-[120px]">Bill Image</TableHead>
                <TableHead className="min-w-[130px]">Product Image</TableHead>
                <TableHead className="min-w-[120px]">Bill Amount</TableHead>
                <TableHead className="min-w-[120px]">To Be Paid</TableHead>
                <TableHead className="min-w-[120px]">Bill Match</TableHead>
                <PlannedActualHeads />
              </TableHeader>
              <TableBody>
                {loadingTasks ? (
                  <TableRow>
                    <TableCell colSpan={16} className="text-center py-12">
                      <div className="flex flex-col items-center justify-center">
                        <div className="w-9 h-9 border-4 border-blue-500 border-t-transparent rounded-full animate-spin"></div>
                        <p className="mt-3 text-sm text-gray-500 font-medium">Loading tasks...</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : filteredHistoryTasks.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={16} className="text-center py-12 text-gray-500">
                      No history tasks found
                    </TableCell>
                  </TableRow>
                ) : (
                  pagHistory.pageItems.map((task) => (
                    <React.Fragment key={task.id || task.taskNo}>
                    <TableRow {...rowProps(task)}>
                      <TableCell className="font-medium text-blue-600">
                        <div>{task.taskNo || "-"}</div>
                        {task.commonTasksLinked?.length > 0 && (
                          <button
                            type="button"
                            onClick={() => toggleCommonTasks(task)}
                            aria-expanded={Boolean(expandedCommon[commonKey(task)])}
                            className="mt-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800"
                          >
                            🔗 {task.commonTasksLinked.length} Common
                          </button>
                        )}
                      </TableCell>
                      <TableCell>{task.firmName || "-"}</TableCell>
                      <TableCell className="font-medium text-gray-900">{task.machineName || "-"}</TableCell>
                      <TableCell>{task.serialNo || "-"}</TableCell>
                      <TableCell>{task.machinePartName || "-"}</TableCell>
                      <TableCell>{task.vendorName || "-"}</TableCell>
                      <TableCell>{task.paymentType || "-"}</TableCell>
                      <TableCell>{task.receivedQuantity || "-"}</TableCell>
                      <TableCell className="font-medium text-gray-800">{task.billNo || "-"}</TableCell>
                      <TableCell>
                        <div className="flex items-center space-x-1.5">
                          {(() => {
                            const billImg = task.billImage || task.billImageLink;
                            return billImg ? (
                              <button
                                type="button"
                                className="text-blue-600 underline text-sm hover:text-blue-800 font-medium cursor-pointer"
                                onClick={() => openDrivePreview(billImg)}
                              >
                                View Bill
                              </button>
                            ) : (
                              <span className="text-gray-400 text-xs">No Bill</span>
                            );
                          })()}
                          {canWrite && (
                          <button
                            type="button"
                            title="Update / Re-upload Bill Image"
                            className="p-1 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors"
                            onClick={() => handleOpenBillUpdate(task)}
                          >
                            <Upload className="w-3.5 h-3.5" />
                          </button>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {task.productImage ? (
                          <button
                            type="button"
                            className="text-emerald-600 underline text-sm hover:text-emerald-800 font-medium cursor-pointer"
                            onClick={() => openDrivePreview(task.productImage)}
                          >
                            View Product
                          </button>
                        ) : (
                          <span className="text-gray-400 text-xs">-</span>
                        )}
                      </TableCell>
                      <TableCell>{formatCurrency(getDisplayTotalAmount(task))}</TableCell>
                      <TableCell className="font-medium text-gray-900">{formatCurrency(task.toBePaidAmount)}</TableCell>
                      <TableCell>
                        <span
                          className={`px-2.5 py-1 text-xs font-medium rounded-full ${
                            task.billMatch === "Yes"
                              ? "bg-green-100 text-green-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {task.billMatch === "Yes" ? "Matched" : "Not Matched"}
                        </span>
                      </TableCell>
                      <PlannedActualCells planned={task.isAdvance ? task.plannedStoreIn : task.planned2} actual={task.isAdvance ? task.actualStoreInDate : task.actual2} />
                    </TableRow>
                    {expandedCommon[commonKey(task)] && task.commonTasksLinked?.length > 0 && (
                      <CommonTasksRow colSpan={16} parent={task} items={buildCommonItems(task, findCommonTask)} />
                    )}
                    </React.Fragment>
                  ))
                )}
              </TableBody>
            </Table>
            <Pagination pagination={pagHistory} />
          </div>
        )}
      </div>

      {/* Modal 1: Store In Material */}
      <Modal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title="Store In Material"
        size="lg"
      >
        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Bill reference card from Check Machine */}
          <div className="p-3.5 bg-blue-50 border border-blue-200 rounded-lg text-sm flex items-center justify-between">
            <div className="space-y-1">
              <p className="font-semibold text-blue-900 flex items-center">
                <FileText className="w-4 h-4 mr-1.5 text-blue-600" />
                Check Machine Bill Information
              </p>
              <p className="text-xs text-blue-800">
                Bill No: <strong>{selectedTask?.billNo || "N/A"}</strong>
                {" | "}
                Total Amount: <strong>{formatCurrency(getDisplayTotalAmount(selectedTask))}</strong>
              </p>
            </div>
            {(() => {
              const bImg = selectedTask?.billImage || selectedTask?.billImageLink;
              return bImg ? (
                <button
                  type="button"
                  onClick={() => openDrivePreview(bImg)}
                  className="px-3 py-1.5 bg-blue-600 text-white text-xs font-medium rounded-md hover:bg-blue-700 transition shadow-sm"
                >
                  View Bill Image
                </button>
              ) : (
                <span className="text-gray-400 text-xs italic">No Bill Uploaded</span>
              );
            })()}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Repair Task Number (Read-only)
              </label>
              <input
                type="text"
                value={selectedTask?.taskNo || ""}
                readOnly
                className="w-full px-3 py-2 border border-gray-300 rounded-md bg-gray-50 text-gray-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Machine Name (Read-only)
              </label>
              <input
                type="text"
                value={selectedTask?.machineName || ""}
                readOnly
                className="w-full px-3 py-2 border border-gray-300 rounded-md bg-gray-50 text-gray-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Vendor Name (Read-only)
              </label>
              <input
                type="text"
                value={selectedTask?.vendorName || ""}
                readOnly
                className="w-full px-3 py-2 border border-gray-300 rounded-md bg-gray-50 text-gray-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-2">
                Received *
              </label>
              <select
                value={formData.receivedQuantity}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    receivedQuantity: e.target.value,
                  }))
                }
                required
                className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              >
                <option value="">Select</option>
                <option value="Yes">Yes</option>
                <option value="No">No</option>
              </select>
            </div>
          </div>

          <div className="space-y-4">
            <label className="block text-sm font-medium text-gray-700">
              Product Image (Machine/Item received at Store)
            </label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) =>
                setFormData((prev) => ({
                  ...prev,
                  productImage: e.target.files[0] || "",
                }))
              }
              className="block w-full text-sm text-gray-500
               file:mr-4 file:py-2 file:px-4
               file:rounded-full file:border-0
               file:text-sm file:font-semibold
               file:bg-blue-50 file:text-blue-700
               hover:file:bg-blue-100"
            />
          </div>

          <div className="space-y-4">
            <label className="flex items-center">
              <input
                type="checkbox"
                checked={formData.billMatch}
                onChange={(e) =>
                  setFormData((prev) => ({
                    ...prev,
                    billMatch: e.target.checked,
                  }))
                }
                className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
              />
              <span className="ml-2 text-sm text-gray-700">Bill Match (Received material matches the Bill)</span>
            </label>
          </div>

          <div className="flex justify-end space-x-4 pt-6 border-t border-gray-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsModalOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitLoading}>
              {submitLoading && <Loader2Icon className="animate-spin mr-2" />}
              Submit
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 2: Update / Re-upload Bill Image */}
      <Modal
        isOpen={isBillModalOpen}
        onClose={() => setIsBillModalOpen(false)}
        title="Update / Re-upload Bill Image"
        size="md"
      >
        <form onSubmit={handleSaveBillUpdate} className="space-y-4">
          <div className="p-3 bg-gray-50 border border-gray-200 rounded-md text-sm space-y-1">
            <p><span className="text-gray-500">Task No:</span> <strong className="text-blue-600">{taskForBillUpdate?.taskNo}</strong></p>
            <p><span className="text-gray-500">Machine:</span> <strong>{taskForBillUpdate?.machineName}</strong></p>
            <p><span className="text-gray-500">Bill No:</span> <strong>{taskForBillUpdate?.billNo || "N/A"}</strong></p>
            {(() => {
              const bImg = taskForBillUpdate?.billImage || taskForBillUpdate?.billImageLink;
              return bImg ? (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() => openDrivePreview(bImg)}
                    className="text-xs text-blue-600 underline font-medium"
                  >
                    View Current Image
                  </button>
                </div>
              ) : null;
            })()}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Select Real Bill / Invoice Image *
            </label>
            <input
              type="file"
              accept="image/*"
              required
              onChange={(e) => setNewBillFile(e.target.files[0] || null)}
              className="block w-full text-sm text-gray-500
               file:mr-4 file:py-2 file:px-4
               file:rounded-full file:border-0
               file:text-sm file:font-semibold
               file:bg-blue-50 file:text-blue-700
               hover:file:bg-blue-100"
            />
            <p className="text-xs text-gray-500 mt-1">
              Yeh image Google Sheet aur Database me Check Machine ke Bill Image column me save hogi. Product Image bilkul safe rahegi.
            </p>
          </div>

          <div className="flex justify-end space-x-3 pt-4 border-t border-gray-200">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setIsBillModalOpen(false)}
              disabled={billUploadLoading}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={billUploadLoading}>
              {billUploadLoading && <Loader2Icon className="animate-spin mr-2" />}
              Save Bill Image
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default StoreIn;
