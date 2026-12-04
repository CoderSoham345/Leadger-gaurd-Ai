import React, { useState, useEffect } from 'react';
import { 
  ShieldAlert, CheckCircle2, AlertTriangle, FileText, DollarSign, 
  RefreshCw, Send, Check, Copy, ExternalLink, Activity, Layers, 
  ArrowUpRight, Building2, Clock, Search, Filter, ShieldCheck, 
  AlertOctagon, CheckSquare
} from 'lucide-react';

interface DepartmentBudget {
  department: string;
  total_budget: number;
  spent_amount: number;
  remaining_budget: number;
  auto_approve_cap: number;
  utilization_percentage: number;
}

interface Invoice {
  id: number;
  invoice_number: string;
  vendor_name: string;
  department: string;
  invoice_amount: number;
  quantity: number;
  unit_price: number;
  po_quantity: number;
  benchmark_price: number;
  status: string;
  decision: string;
  risk_score: number;
  flags: string[];
  counter_offer: number | null;
  payment_link: string | null;
  created_at: string;
  approved_at: string | null;
}

interface AuditLog {
  id: number;
  invoice_id: number | null;
  action: string;
  actor: string;
  details: string;
  created_at: string;
}

const PRESETS = [
  {
    name: "1. Clean Invoice (Auto-Settle)",
    text: "Invoice INV-104 from TechNova Solutions (GSTIN: 27AABCT3518Q1Z2) for IT Department. Ref PO-88 (PO Qty: 5). Item: 5x USB-C Docking Stations at INR 3200 each (benchmark INR 3200). Total Amount: INR 16000."
  },
  {
    name: "2. Price Hike (Negotiate)",
    text: "Quote QT-209 from CloudScale India (GSTIN: 29AABCC8821M1Z9) for IT Department. Ref PO-91 (PO Qty: 3). Item: 3x Enterprise NVMe SSD Kits at INR 11400 each (benchmark INR 9500). Total Amount: INR 34200."
  },
  {
    name: "3. Duplicate / Split Check (IT)",
    text: "Invoice INV-104 from TechNova Solutions (GSTIN: 27AABCT3518Q1Z2) for IT Department. Ref PO-88 (PO Qty: 5). Item: 5x USB-C Docking Stations at INR 3200 each (benchmark INR 3200). Total Amount: INR 16000."
  },
  {
    name: "4. PO Mismatch + Overrun (Ops)",
    text: "Invoice INV-310 from Apex Office Systems (GSTIN: 27AABCA9941K1Z5) for Ops Department. Ref PO-50 (PO Qty: 10). Item: 12x Ergonomic Mesh Chairs at INR 7500 each (benchmark INR 7200). Total Amount: INR 90000."
  }
];

export default function App() {
  const [budgets, setBudgets] = useState<DepartmentBudget[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  
  const [rawText, setRawText] = useState(PRESETS[0].text);
  const [loading, setLoading] = useState(false);
  const [latestResult, setLatestResult] = useState<{ invoice: Invoice; reasons: string[]; extracted_data: any } | null>(null);
  const [activeTab, setActiveTab] = useState<'invoices' | 'audit'>('invoices');
  const [approverName, setApproverName] = useState('Finance Controller');
  const [approvingId, setApprovingId] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [copiedLink, setCopiedLink] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      const [budgetsRes, invoicesRes, auditRes] = await Promise.all([
        fetch('/api/budgets'),
        fetch('/api/invoices'),
        fetch('/api/audit-logs')
      ]);

      const budgetsData = await budgetsRes.json();
      const invoicesData = await invoicesRes.json();
      const auditData = await auditRes.json();

      if (budgetsData.budgets) setBudgets(budgetsData.budgets);
      if (invoicesData.invoices) setInvoices(invoicesData.invoices);
      if (auditData.audit_logs) setAuditLogs(auditData.audit_logs);
    } catch (err) {
      console.error('Failed to fetch data:', err);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleRunCheck = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!rawText.trim()) return;

    setLoading(true);
    setLatestResult(null);

    try {
      const res = await fetch('/api/invoices/ingest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw_text: rawText })
      });

      const data = await res.json();
      if (res.ok) {
        setLatestResult(data);
        fetchData();
      } else {
        alert(data.error || 'Failed to ingest invoice');
      }
    } catch (err) {
      console.error('Ingest error:', err);
      alert('Network error during invoice ingestion.');
    } finally {
      setLoading(false);
    }
  };

  const handleApprove = async (invoiceId: number) => {
    setApprovingId(invoiceId);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}/approve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ approver: approverName })
      });

      const data = await res.json();
      if (res.ok) {
        fetchData();
        if (latestResult && latestResult.invoice.id === invoiceId) {
          setLatestResult({
            ...latestResult,
            invoice: data.invoice
          });
        }
        alert('Invoice successfully approved and settlement link generated!');
      } else {
        alert(data.error || 'Approval failed.');
      }
    } catch (err) {
      console.error('Approval error:', err);
      alert('Network error during approval.');
    } finally {
      setApprovingId(null);
    }
  };

  const handleResetDemo = async () => {
    if (!confirm('Are you sure you want to reset demo data and budgets?')) return;
    try {
      const res = await fetch('/api/reset-demo', { method: 'POST' });
      if (res.ok) {
        setLatestResult(null);
        fetchData();
        alert('Demo reset successfully.');
      }
    } catch (err) {
      console.error('Reset error:', err);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedLink(id);
    setTimeout(() => setCopiedLink(null), 2000);
  };

  const filteredInvoices = invoices.filter(inv => {
    const matchesSearch = inv.invoice_number.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          inv.vendor_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          inv.department.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus = statusFilter === 'ALL' || inv.status === statusFilter || inv.decision === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 font-sans selection:bg-sky-500 selection:text-white">
      {/* Top Header */}
      <header className="border-b border-slate-800 bg-[#0F172A]/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-6 h-18 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-sky-500/20">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
                LedgerGuard <span className="text-xs uppercase px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-400 border border-sky-500/20 font-mono">AI Controller</span>
              </h1>
              <p className="text-xs text-slate-400">Autonomous AP Invoice & Budget Guardrails · Deterministic Policy Engine</p>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <button 
              onClick={handleResetDemo}
              className="px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition border border-slate-700/60 flex items-center gap-2 cursor-pointer shadow-sm"
              title="Reset Database & Budgets"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reset Demo Data
            </button>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-6 py-8 space-y-8">
        
        {/* Department Budget Ledger Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {budgets.map((dept) => {
            const isHighUtil = dept.utilization_percentage > 85;
            return (
              <div key={dept.department} className="bg-[#111827] border border-slate-800 rounded-2xl p-6 relative overflow-hidden shadow-xl">
                <div className="absolute top-0 right-0 w-32 h-32 bg-sky-500/5 rounded-full blur-2xl pointer-events-none"></div>
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2.5">
                    <Building2 className="w-5 h-5 text-sky-400" />
                    <h3 className="font-semibold text-white text-lg">{dept.department}</h3>
                  </div>
                  <span className={`text-xs px-2.5 py-1 rounded-full font-mono font-medium ${isHighUtil ? 'bg-rose-500/10 text-rose-400 border border-rose-500/20' : 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'}`}>
                    {dept.utilization_percentage}% Utilized
                  </span>
                </div>

                <div className="space-y-3 font-mono">
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-400">Monthly Budget</span>
                    <span className="text-white font-medium">₹{dept.total_budget.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-sm">
                    <span className="text-slate-400">Spent Amount</span>
                    <span className="text-amber-400 font-medium">₹{dept.spent_amount.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-sm pt-2 border-t border-slate-800/80">
                    <span className="text-slate-300">Remaining Balance</span>
                    <span className="text-emerald-400 font-bold">₹{dept.remaining_budget.toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-xs pt-1 text-slate-500">
                    <span>Auto-Approve Cap</span>
                    <span>₹{dept.auto_approve_cap.toLocaleString()}</span>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="mt-4 w-full bg-slate-800 h-2 rounded-full overflow-hidden">
                  <div 
                    className={`h-full rounded-full transition-all duration-500 ${isHighUtil ? 'bg-rose-500' : 'bg-sky-500'}`}
                    style={{ width: `${Math.min(100, dept.utilization_percentage)}%` }}
                  ></div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Main Two-Column Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          
          {/* Left Column: Invoice / Quote Intake */}
          <div className="lg:col-span-5 bg-[#111827] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
            <div>
              <h2 className="text-lg font-bold text-white mb-1 flex items-center gap-2">
                <FileText className="w-5 h-5 text-sky-400" />
                Invoice & Quote Intake
              </h2>
              <p className="text-xs text-slate-400">Select a preset or paste raw vendor invoice text for instant AI extraction & policy evaluation.</p>
            </div>

            {/* Presets */}
            <div className="space-y-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-slate-400">One-Click Test Presets</label>
              <div className="grid grid-cols-1 gap-2">
                {PRESETS.map((preset, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setRawText(preset.text)}
                    className={`text-left px-3.5 py-2.5 rounded-xl text-xs font-medium transition flex items-center justify-between border cursor-pointer ${rawText === preset.text ? 'bg-sky-500/10 border-sky-500/40 text-sky-300 shadow-sm' : 'bg-slate-900/60 border-slate-800 text-slate-300 hover:bg-slate-800/80'}`}
                  >
                    <span>{preset.name}</span>
                    <span className="text-[10px] font-mono text-slate-500">Load</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Textarea Form */}
            <form onSubmit={handleRunCheck} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">Raw Invoice / Quote Document Text</label>
                <textarea
                  rows={6}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  className="w-full bg-slate-900 border border-slate-800 rounded-xl p-3.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-500 focus:ring-1 focus:ring-sky-500 transition leading-relaxed"
                  placeholder="Paste invoice text here..."
                  required
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3.5 px-4 bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white font-semibold rounded-xl transition shadow-lg shadow-sky-500/25 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    Running AI Extraction & Policy Engine...
                  </>
                ) : (
                  <>
                    <Activity className="w-4 h-4" />
                    Run Finance Controller Check
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Right Column: Policy Guardrail & Settlement Decision */}
          <div className="lg:col-span-7 bg-[#111827] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-indigo-400" />
                Policy Guardrail & Settlement Decision
              </h2>
              {latestResult && (
                <span className={`text-xs px-3 py-1 rounded-full font-mono font-bold tracking-wide uppercase ${
                  latestResult.invoice.decision === 'AUTO_SETTLE' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30' :
                  latestResult.invoice.decision === 'NEGOTIATE' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30' :
                  'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                }`}>
                  {latestResult.invoice.decision}
                </span>
              )}
            </div>

            {!latestResult ? (
              <div className="py-20 text-center border-2 border-dashed border-slate-800 rounded-xl p-8 flex flex-col items-center justify-center text-slate-500">
                <Activity className="w-12 h-12 mb-3 opacity-30 text-sky-400" />
                <p className="text-sm font-medium">No invoice evaluated yet.</p>
                <p className="text-xs text-slate-600 mt-1">Select a preset or click "Run Finance Controller Check" to evaluate governance rules.</p>
              </div>
            ) : (
              <div className="space-y-6 animate-fadeIn">
                
                {/* Extracted Fields Grid */}
                <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 grid grid-cols-2 md:grid-cols-4 gap-4 text-xs font-mono">
                  <div>
                    <span className="text-slate-500 block mb-1">Invoice #</span>
                    <span className="text-white font-bold">{latestResult.invoice.invoice_number}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Vendor</span>
                    <span className="text-white font-bold truncate block">{latestResult.invoice.vendor_name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Department</span>
                    <span className="text-sky-400 font-bold">{latestResult.invoice.department}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Total Amount</span>
                    <span className="text-emerald-400 font-bold">₹{latestResult.invoice.invoice_amount.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Qty (PO vs Billed)</span>
                    <span className="text-slate-200">{latestResult.invoice.po_quantity} / {latestResult.invoice.quantity}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Unit Price</span>
                    <span className="text-slate-200">₹{latestResult.invoice.unit_price?.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Benchmark Price</span>
                    <span className="text-slate-200">₹{latestResult.invoice.benchmark_price?.toLocaleString()}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block mb-1">Risk Score</span>
                    <span className={`font-bold ${latestResult.invoice.risk_score > 50 ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {latestResult.invoice.risk_score} / 100
                    </span>
                  </div>
                </div>

                {/* Policy Violations / Reasons */}
                <div className="space-y-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Deterministic Policy Evaluation Log</h4>
                  <div className="space-y-2">
                    {latestResult.reasons.length === 0 ? (
                      <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-emerald-400 text-xs flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        All deterministic policy guardrails passed successfully. Zero compliance flags.
                      </div>
                    ) : (
                      latestResult.reasons.map((reason, idx) => (
                        <div key={idx} className="p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-rose-300 text-xs flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                          <span>{reason}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Actionable Settlement / Counter-Offer / HITL */}
                {latestResult.invoice.decision === 'AUTO_SETTLE' && latestResult.invoice.payment_link && (
                  <div className="p-4 bg-emerald-500/10 border border-emerald-500/30 rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-emerald-400 uppercase tracking-wider flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4" /> Auto-Settled & Payment Link Generated
                      </span>
                      <span className="text-xs font-mono text-emerald-500">Budget Deducted Automatically</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input 
                        type="text" 
                        readOnly 
                        value={latestResult.invoice.payment_link} 
                        className="w-full bg-slate-900 border border-emerald-500/30 rounded-lg px-3 py-2 text-xs font-mono text-emerald-300"
                      />
                      <button 
                        onClick={() => copyToClipboard(latestResult.invoice.payment_link!, 'auto')}
                        className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-medium transition flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        {copiedLink === 'auto' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedLink === 'auto' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                )}

                {latestResult.invoice.decision === 'NEGOTIATE' && latestResult.invoice.counter_offer && (
                  <div className="p-4 bg-amber-500/10 border border-amber-500/30 rounded-xl space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4" /> Price Variance Detected — Counter-Offer Ready
                      </span>
                      <span className="text-xs font-mono text-amber-400">Benchmark Rate Applied</span>
                    </div>
                    <div className="space-y-2">
                      <p className="text-xs text-slate-300">Proposed Vendor Counter-Offer Message:</p>
                      <textarea 
                        readOnly
                        rows={2}
                        className="w-full bg-slate-900 border border-amber-500/30 rounded-lg p-3 text-xs font-mono text-amber-200"
                        value={`Dear ${latestResult.invoice.vendor_name}, regarding invoice ${latestResult.invoice.invoice_number}, our benchmark rate dictates ₹${latestResult.invoice.benchmark_price} per unit. We propose a revised total settlement of ₹${latestResult.invoice.counter_offer.toLocaleString()}.`}
                      />
                      <button 
                        onClick={() => copyToClipboard(`Dear ${latestResult.invoice.vendor_name}, regarding invoice ${latestResult.invoice.invoice_number}, our benchmark rate dictates ₹${latestResult.invoice.benchmark_price} per unit. We propose a revised total settlement of ₹${latestResult.invoice.counter_offer?.toLocaleString()}.`, 'neg')}
                        className="px-3 py-2 bg-amber-600 hover:bg-amber-500 text-white rounded-lg text-xs font-medium transition flex items-center gap-1 cursor-pointer"
                      >
                        {copiedLink === 'neg' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedLink === 'neg' ? 'Copied Counter-Offer Message' : 'Copy Counter-Offer Message'}
                      </button>
                    </div>
                  </div>
                )}

                {(latestResult.invoice.decision === 'ESCALATE_HITL' || latestResult.invoice.status === 'ESCALATED') && (
                  <div className="p-4 bg-rose-500/10 border border-rose-500/30 rounded-xl space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-rose-400 uppercase tracking-wider flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4" /> Payout Blocked — HITL Approval Required
                      </span>
                      <span className="text-xs font-mono text-rose-400">Risk Score: {latestResult.invoice.risk_score}</span>
                    </div>

                    {latestResult.invoice.status === 'APPROVED' ? (
                      <div className="space-y-2">
                        <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-lg text-emerald-400 text-xs flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4" /> Approved by {approverName}. Payment link generated.
                        </div>
                        <input 
                          type="text" 
                          readOnly 
                          value={latestResult.invoice.payment_link || ''} 
                          className="w-full bg-slate-900 border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-200"
                        />
                      </div>
                    ) : (
                      <div className="space-y-3 pt-2">
                        <div>
                          <label className="block text-xs text-slate-400 mb-1">Approver Name / Role</label>
                          <input 
                            type="text"
                            value={approverName}
                            onChange={(e) => setApproverName(e.target.value)}
                            className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white font-medium focus:outline-none focus:border-sky-500"
                          />
                        </div>
                        <button
                          onClick={() => handleApprove(latestResult.invoice.id)}
                          disabled={approvingId === latestResult.invoice.id}
                          className="w-full py-2.5 bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold rounded-lg transition shadow-md flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          {approvingId === latestResult.invoice.id ? (
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CheckSquare className="w-3.5 h-3.5" />
                          )}
                          Approve & Issue Settlement Payment Link
                        </button>
                      </div>
                    )}
                  </div>
                )}

              </div>
            )}
          </div>

        </div>

        {/* Bottom Section: Tabbed Ledger (Processed Invoices & Immutable Audit Log) */}
        <div className="bg-[#111827] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 border-b border-slate-800 pb-4">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveTab('invoices')}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${activeTab === 'invoices' ? 'bg-sky-500 text-white shadow-md' : 'bg-slate-900 text-slate-400 hover:text-white'}`}
              >
                Processed Invoices Ledger ({invoices.length})
              </button>
              <button
                onClick={() => setActiveTab('audit')}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${activeTab === 'audit' ? 'bg-sky-500 text-white shadow-md' : 'bg-slate-900 text-slate-400 hover:text-white'}`}
              >
                Immutable Audit Trail ({auditLogs.length})
              </button>
            </div>

            {activeTab === 'invoices' && (
              <div className="flex items-center gap-3 w-full sm:w-auto">
                <div className="relative flex-1 sm:w-64">
                  <Search className="absolute left-3 top-2.5 w-4 h-4 text-slate-500" />
                  <input
                    type="text"
                    placeholder="Search invoices or vendors..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-200 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-slate-900 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none focus:border-sky-500"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="SETTLED">Settled</option>
                  <option value="APPROVED">Approved</option>
                  <option value="ESCALATED">Escalated</option>
                  <option value="PENDING_NEGOTIATION">Negotiate</option>
                </select>
              </div>
            )}
          </div>

          {activeTab === 'invoices' ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-semibold font-mono uppercase tracking-wider">
                    <th className="py-3 px-4">Invoice #</th>
                    <th className="py-3 px-4">Vendor</th>
                    <th className="py-3 px-4">Dept</th>
                    <th className="py-3 px-4">Amount</th>
                    <th className="py-3 px-4">Decision</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4">Risk</th>
                    <th className="py-3 px-4">Payment Link</th>
                    <th className="py-3 px-4">Timestamp</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {filteredInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-500">No invoices found.</td>
                    </tr>
                  ) : (
                    filteredInvoices.map((inv) => (
                      <tr key={inv.id} className="hover:bg-slate-800/30 transition">
                        <td className="py-3.5 px-4 font-bold text-white">{inv.invoice_number}</td>
                        <td className="py-3.5 px-4 text-slate-300">{inv.vendor_name}</td>
                        <td className="py-3.5 px-4 text-sky-400 font-semibold">{inv.department}</td>
                        <td className="py-3.5 px-4 text-emerald-400 font-bold">₹{inv.invoice_amount.toLocaleString()}</td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            inv.decision === 'AUTO_SETTLE' ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20' :
                            inv.decision === 'NEGOTIATE' ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20' :
                            'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                          }`}>
                            {inv.decision}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                            inv.status === 'SETTLED' || inv.status === 'APPROVED' ? 'bg-sky-500/10 text-sky-400 border border-sky-500/20' :
                            'bg-slate-800 text-slate-400'
                          }`}>
                            {inv.status}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-bold">
                          <span className={inv.risk_score > 50 ? 'text-rose-400' : 'text-emerald-400'}>
                            {inv.risk_score}
                          </span>
                        </td>
                        <td className="py-3.5 px-4">
                          {inv.payment_link ? (
                            <a 
                              href={inv.payment_link} 
                              target="_blank" 
                              rel="noreferrer" 
                              className="text-sky-400 hover:underline flex items-center gap-1 truncate max-w-[140px]"
                            >
                              <ExternalLink className="w-3 h-3 shrink-0" />
                              <span className="truncate">{inv.payment_link}</span>
                            </a>
                          ) : (
                            <span className="text-slate-600">—</span>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 text-[11px]">{new Date(inv.created_at).toLocaleTimeString()}</td>
                        <td className="py-3.5 px-4 text-right">
                          {inv.status === 'ESCALATED' && (
                            <button
                              onClick={() => {
                                setLatestResult({ invoice: inv, reasons: JSON.parse(JSON.stringify(inv.flags || [])), extracted_data: inv });
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                              className="px-2.5 py-1 bg-rose-600 hover:bg-rose-500 text-white rounded text-[10px] font-bold transition cursor-pointer"
                            >
                              Review & Approve
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 font-semibold font-mono uppercase tracking-wider">
                    <th className="py-3 px-4">Log ID</th>
                    <th className="py-3 px-4">Invoice ID</th>
                    <th className="py-3 px-4">Action</th>
                    <th className="py-3 px-4">Actor</th>
                    <th className="py-3 px-4">Details</th>
                    <th className="py-3 px-4">UTC Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 font-mono">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-8 text-center text-slate-500">No audit logs recorded.</td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-800/30 transition">
                        <td className="py-3.5 px-4 text-slate-500">#{log.id}</td>
                        <td className="py-3.5 px-4 text-sky-400 font-semibold">{log.invoice_id ? `#${log.invoice_id}` : 'System'}</td>
                        <td className="py-3.5 px-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-indigo-300 border border-slate-700">
                            {log.action}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 text-slate-300">{log.actor}</td>
                        <td className="py-3.5 px-4 text-slate-300">{log.details}</td>
                        <td className="py-3.5 px-4 text-slate-500 text-[11px]">{new Date(log.created_at).toUTCString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

        </div>

      </main>
    </div>
  );
}
