import React from "react";
import {
  ArrowRight,
  FileText,
  Send,
  ShieldCheck,
  CheckCircle,
  ClipboardCheck,
  DollarSign,
  Package,
  Calculator,
  XCircle,
  Link2,
  Building2,
  Info,
} from "lucide-react";
import { useAuth } from "../../context/AuthContext";
import { usePendingCounts } from "../../hooks/usePendingCounts";

/**
 * Users page ka "Workflow" tab: entries ek page se dusre page me kis rule se jaati hain.
 * Ye rules code me yahan se aate hain (badlo to yahan bhi update karo):
 *  - services/pendingCountsService.js  (har page ka pending rule + sidebar count)
 *  - utils/firmFlow.js                 (direct Store In firms, reject, downstream rule)
 *  - services/supabaseRepairService.js (planned date fallback, advance data)
 */

const STAGES = {
  indent: { label: "Indent", icon: FileText, color: "bg-slate-100 text-slate-700 border-slate-200" },
  sent: { label: "Sent to Vendor", icon: Send, color: "bg-amber-50 text-amber-800 border-amber-200", countKey: "sent-machine" },
  mgmt: { label: "Management Approval", icon: ShieldCheck, color: "bg-purple-50 text-purple-800 border-purple-200", countKey: "management-approval" },
  check: { label: "Check Machine", icon: CheckCircle, color: "bg-indigo-50 text-indigo-800 border-indigo-200", countKey: "check-machine" },
  posting: { label: "Process for payment", icon: ClipboardCheck, color: "bg-blue-50 text-blue-800 border-blue-200", countKey: "posting" },
  payment: { label: "Make Payment", icon: DollarSign, color: "bg-emerald-50 text-emerald-800 border-emerald-200", countKey: "make-payment" },
  store: { label: "Store In", icon: Package, color: "bg-teal-50 text-teal-800 border-teal-200", countKey: "store-in" },
  accounts: { label: "Accounts", icon: Calculator, color: "bg-rose-50 text-rose-800 border-rose-200", countKey: "accounts" },
};

const FLOWS = [
  {
    title: "1. Normal flow (Credit payment)",
    note: "Management ne Credit / Normal payment wala vendor approve kiya.",
    steps: ["indent", "sent", "mgmt", "check", "posting", "store", "accounts"],
  },
  {
    title: "2. Advance flow (Advance payment)",
    note:
      "Management ne Advance payment wala vendor approve kiya. Entry Advance table (repair_advance) me chali jaati hai. Process for payment ke baad Check Machine khul jata hai; Make Payment saath-saath alag chalta hai.",
    steps: ["indent", "sent", "mgmt", "posting", "check", "store", "accounts"],
  },
  {
    title: "3. Pmmpl & Refrasynth (Direct Store In)",
    note:
      "In do firms me Process for payment aur Make Payment nahi hote. Advance ho ya Credit, Management ke baad seedha Check Machine, phir Store In.",
    steps: ["indent", "sent", "mgmt", "check", "store", "accounts"],
  },
];

const RULES = [
  {
    stage: "sent",
    pending: "Indent ban gaya (Planned 1 date set) aur aage ka koi step abhi nahi hua.",
    action: "Vendor details bharo (3 vendors tak quotation). Submit = Actual 1.",
    next: "Management Approval",
  },
  {
    stage: "mgmt",
    pending: "Sent to Vendor ho gaya (Actual 1) aur abhi Approve / Reject nahi hua.",
    action:
      "Update → ek vendor chun ke Approve, ya Remark me kaaran likh ke Reject.",
    next: "Credit → Check Machine · Advance → Process for payment (Advance) · Pmmpl/Refrasynth → Check Machine · Reject → task band",
  },
  {
    stage: "check",
    pending:
      "Normal: Management approve hua aur Check abhi nahi hua. Advance: Process for payment ho gaya, payment hua ho ya nahi (Pmmpl/Refrasynth me Management ke baad hi).",
    action: "Bill No., Bill image, Type of Bill, Total amount bharo. Ek bill me kai task ho to Common Bill me link karo.",
    next: "Normal → Process for payment · Advance → Store In · Pmmpl/Refrasynth → Store In",
  },
  {
    stage: "posting",
    pending: "Normal: Check Machine ho gaya. Advance: Management approve hua. (Pmmpl/Refrasynth me ye step nahi hai.)",
    action: "Posting / voucher details. Submit = Actual Posting.",
    next: "Make Payment (saath-saath) + Normal → Store In · Advance → Check Machine",
  },
  {
    stage: "payment",
    pending:
      "Process for payment (Posting) ho gaya aur payment abhi nahi hua. Entry aage ke steps (Store In, Accounts, Completed) ho jane par bhi yahan tab tak rehti hai jab tak payment done na ho. Same Bill No. wale tasks ek row me dikhte hain.",
    action: "Payment / UTR details. Submit = Actual 4 (Advance me Actual Payment Date).",
    next: "Sirf Make Payment History (baaki flow pe koi asar nahi, entry pehle hi aage ja chuki hai)",
  },
  {
    stage: "store",
    pending:
      "Normal: Process for payment ho gaya, payment hua ho ya nahi (Pmmpl/Refrasynth me Check Machine ke baad). Advance: Check Machine ho gaya.",
    action: "Received quantity, bill match, product image. Submit = Actual 3 (Advance me Actual Store In Date).",
    next: "Accounts",
  },
  {
    stage: "accounts",
    pending: "Store In ho gaya (Normal aur Advance dono) aur Tally entry abhi nahi hui.",
    action: "Audit → Done ho to Tally. Not Done ho to Rectify → Reaudit → Tally. Tally ho gaya = Completed.",
    next: "Completed (flow khatam)",
  },
];

const StageChip = ({ id, count }) => {
  const stage = STAGES[id];
  const Icon = stage.icon;
  return (
    <div className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold whitespace-nowrap ${stage.color}`}>
      <Icon className="w-3.5 h-3.5" />
      <span>{stage.label}</span>
      {Number.isFinite(count) && (
        <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-white/80 text-[10px] font-bold">{count}</span>
      )}
    </div>
  );
};

const WorkflowGuide = () => {
  const { user } = useAuth();
  const counts = usePendingCounts(user?.firmName);

  return (
    <div className="space-y-5">
      {/* Flow diagrams */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-5 space-y-5">
        <div>
          <h2 className="text-lg font-bold text-gray-900">Entry ka flow</h2>
          <p className="text-sm text-gray-500">
            Har box ek page hai. Number = abhi us page ke Pending me kitni entries hain (sidebar wala hi count).
          </p>
        </div>

        {FLOWS.map((flow) => (
          <div key={flow.title} className="space-y-2">
            <div>
              <h3 className="text-sm font-bold text-gray-800">{flow.title}</h3>
              <p className="text-xs text-gray-500">{flow.note}</p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {flow.steps.map((id, i) => (
                <React.Fragment key={id}>
                  {i > 0 && <ArrowRight className="w-4 h-4 text-gray-400 shrink-0" />}
                  <StageChip id={id} count={STAGES[id].countKey ? counts[STAGES[id].countKey] : undefined} />
                </React.Fragment>
              ))}
            </div>
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <StageChip id="posting" />
          <ArrowRight className="w-4 h-4 text-gray-400" />
          <StageChip id="payment" count={counts["make-payment"]} />
          <span className="text-xs text-gray-600">
            — saath-saath chalta hai, flow ko rokta nahi. Payment done hone tak yahan Pending rehta hai, done karne par sirf
            Make Payment History me jaata hai.
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          <StageChip id="mgmt" />
          <ArrowRight className="w-4 h-4 text-gray-400" />
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold bg-red-50 text-red-700 border-red-200">
            <XCircle className="w-3.5 h-3.5" />
            Rejected — task yahin band (sirf Management History me dikhta hai)
          </div>
        </div>
      </div>

      {/* Stage rules */}
      <div className="bg-white rounded-xl shadow-sm border border-gray-200">
        <div className="px-5 py-4 border-b border-gray-100">
          <h2 className="text-lg font-bold text-gray-900">Har page ka rule</h2>
          <p className="text-sm text-gray-500">Entry kis page ke Pending me kab aati hai, wahan kya karna hai, aur uske baad kahan jaati hai.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
            <thead className="bg-gray-50 text-xs uppercase text-gray-600">
              <tr>
                <th className="text-left px-4 py-3 w-[190px]">Page</th>
                <th className="text-left px-4 py-3">Pending me kab aati hai</th>
                <th className="text-left px-4 py-3">Yahan kya karna hai</th>
                <th className="text-left px-4 py-3 w-[230px]">Iske baad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {RULES.map((rule) => (
                <tr key={rule.stage} className="align-top">
                  <td className="px-4 py-3">
                    <StageChip id={rule.stage} count={counts[STAGES[rule.stage].countKey]} />
                  </td>
                  <td className="px-4 py-3 text-gray-700">{rule.pending}</td>
                  <td className="px-4 py-3 text-gray-700">{rule.action}</td>
                  <td className="px-4 py-3 text-gray-900 font-medium">{rule.next}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Other logic */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[
          {
            icon: Link2,
            title: "Common Bill (ek bill, kai task)",
            points: [
              "Check Machine me Common Bill me link kiye tasks, ya same Bill No. wale tasks, ek group hote hain.",
              "Group ka ek task parent dikhta hai, baaki uske andar \"🔗 Common\" me (row par click karke khulte hain).",
              "Parent par submit karne se poore group ke tasks ek saath update hote hain.",
              "Pending count me group ek hi gina jaata hai.",
            ],
          },
          {
            icon: Building2,
            title: "Firm access",
            points: [
              "User ko sirf apne firm ki entries dikhti hain (Users me firm set hota hai).",
              "Firm \"All\" wale user ko saari firms dikhti hain.",
              "Sidebar ke counts bhi user ke firm ke hisaab se hi bante hain.",
            ],
          },
          {
            icon: Info,
            title: "Planned / Actual date",
            points: [
              "Actual Date = us page par submit karne ki date.",
              "Planned Date = pichhle step ki Actual date (agar alag se planned save nahi hai).",
              "Pending tab me sirf Planned dikhti hai, History me Planned + Actual.",
            ],
          },
          {
            icon: CheckCircle,
            title: "Aage ka step ho gaya = pichhla step complete",
            points: [
              "Purani entries me kabhi pichhle step ki date missing hoti hai.",
              "Agar aage ka koi step ho chuka hai, to wo entry pichhle page ke Pending me wapas nahi aati, History me jaati hai.",
            ],
          },
        ].map((card) => (
          <div key={card.title} className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
            <div className="flex items-center gap-2 mb-2">
              <card.icon className="w-4 h-4 text-blue-600" />
              <h3 className="text-sm font-bold text-gray-900">{card.title}</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-sm text-gray-700">
              {card.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
};

export default WorkflowGuide;
