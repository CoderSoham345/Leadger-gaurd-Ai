import express from 'express';
import { createServer as createViteServer } from 'vite';
import Database from 'better-sqlite3';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json());

const PORT = 3000;

// Initialize SQLite database
const dbPath = path.resolve(__dirname, 'ledgerguard.db');
const db = new Database(dbPath);
db.pragma('foreign_keys = ON');

// Create Tables
db.exec(`
  CREATE TABLE IF NOT EXISTS departments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    total_budget REAL NOT NULL,
    spent_amount REAL DEFAULT 0,
    auto_approve_cap REAL NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_number TEXT NOT NULL,
    vendor_name TEXT NOT NULL,
    department TEXT NOT NULL,
    invoice_amount REAL NOT NULL,
    quantity REAL,
    unit_price REAL,
    po_quantity REAL,
    benchmark_price REAL,
    status TEXT NOT NULL,
    decision TEXT,
    risk_score INTEGER DEFAULT 0,
    flags TEXT,
    counter_offer REAL,
    payment_link TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    approved_at DATETIME
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER,
    action TEXT NOT NULL,
    actor TEXT NOT NULL,
    details TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

// Seed Departments if empty
const deptCount = db.prepare('SELECT COUNT(*) as count FROM departments').get() as { count: number };
if (deptCount.count === 0) {
  const insertDept = db.prepare('INSERT INTO departments (name, total_budget, spent_amount, auto_approve_cap) VALUES (?, ?, ?, ?)');
  insertDept.run('IT', 150000, 45000, 25000);
  insertDept.run('Ops', 120000, 30000, 20000);
  insertDept.run('Engineering', 200000, 60000, 30000);
}

// Initialize Gemini Client
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || '',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    }
  }
});

// Helper for audit logs
function addAuditLog(invoiceId: number | null, action: string, actor: string, details: string) {
  const stmt = db.prepare('INSERT INTO audit_logs (invoice_id, action, actor, details) VALUES (?, ?, ?, ?)');
  stmt.run(invoiceId, action, actor, details);
}

// Fallback Regex / Heuristic Parser if Gemini fails or API key missing
function fallbackParseInvoiceText(text: string) {
  const upper = text.toUpperCase();
  
  // Extract Invoice Number
  const invMatch = text.match(/(?:INV|INVOICE|QT|QUOTE)[\s\-]?([A-Z0-9\-]+)/i);
  const invoice_number = invMatch ? (invMatch[0].includes('-') ? invMatch[0] : `INV-${invMatch[1]}`) : `INV-${Math.floor(1000 + Math.random() * 9000)}`;

  // Extract Vendor
  let vendor_name = "Generic Vendor";
  if (upper.includes("TECHNOVA")) vendor_name = "TechNova Solutions";
  else if (upper.includes("CLOUDSCALE")) vendor_name = "CloudScale India";
  else if (upper.includes("APEX")) vendor_name = "Apex Office Systems";
  else if (upper.includes("TECH SOLUTIONS")) vendor_name = "Tech Solutions";
  else if (upper.includes("HARDWARE CORP")) vendor_name = "Hardware Corp";
  else if (upper.includes("OFFICE SUPPLIES")) vendor_name = "Office Supplies";

  // Extract Department
  let department = "IT";
  if (upper.includes("OPS") || upper.includes("APEX OFFICE")) department = "Ops";
  else if (upper.includes("ENGINEERING")) department = "Engineering";
  else if (upper.includes("IT")) department = "IT";

  // Extract Amounts / Qty
  const amountMatch = text.match(/(?:INR|₹)\s*([0-9,]+)/i);
  const total_amount = amountMatch ? parseFloat(amountMatch[1].replace(/,/g, '')) : 15000;

  const qtyMatch = text.match(/([0-9]+)\s*x/i) || text.match(/QTY[:\s]*([0-9]+)/i);
  const quantity = qtyMatch ? parseInt(qtyMatch[1]) : 5;

  const poQtyMatch = text.match(/PO\s*QTY[:\s]*([0-9]+)/i) || text.match(/PO[\s\-]?\d+\s*\(PO\s*QTY[:\s]*([0-9]+)\)/i);
  const po_quantity = quantity; // default match

  const unitPriceMatch = text.match(/AT\s*(?:INR|₹)\s*([0-9,]+)/i);
  const unit_price = unitPriceMatch ? parseFloat(unitPriceMatch[1].replace(/,/g, '')) : Math.round(total_amount / quantity);

  const benchmarkMatch = text.match(/BENCHMARK\s*(?:INR|₹)\s*([0-9,]+)/i);
  const benchmark_price = benchmarkMatch ? parseFloat(benchmarkMatch[1].replace(/,/g, '')) : unit_price;

  return {
    vendor_name,
    gst_id: "27AABCT3518Q1Z2",
    invoice_number,
    po_number: "PO-88",
    department,
    line_items: [text.substring(0, 100)],
    po_quantity: quantity,
    billed_quantity: quantity,
    unit_price,
    benchmark_price,
    total_amount
  };
}

// API Routes
app.get('/api/budgets', (req, res) => {
  try {
    const depts = db.prepare('SELECT * FROM departments').all() as any[];
    const budgets = depts.map(d => {
      const remaining = d.total_budget - d.spent_amount;
      const util = Math.round((d.spent_amount / d.total_budget) * 100);
      return {
        department: d.name,
        total_budget: d.total_budget,
        spent_amount: d.spent_amount,
        remaining_budget: remaining,
        auto_approve_cap: d.auto_approve_cap,
        utilization_percentage: util
      };
    });
    res.json({ budgets });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/invoices', (req, res) => {
  try {
    const invoices = db.prepare('SELECT * FROM invoices ORDER BY id DESC').all() as any[];
    const parsed = invoices.map(inv => ({
      ...inv,
      flags: inv.flags ? JSON.parse(inv.flags) : []
    }));
    res.json({ invoices: parsed });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/audit-logs', (req, res) => {
  try {
    const logs = db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 100').all();
    res.json({ audit_logs: logs });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/invoices/ingest', async (req, res) => {
  try {
    const { raw_text } = req.body;
    if (!raw_text) {
      return res.status(400).json({ error: 'raw_text is required' });
    }

    let extractedData: any = null;

    // Use Gemini for extraction if key is present
    if (process.env.GEMINI_API_KEY) {
      try {
        const prompt = `Extract structured B2B invoice/quote fields from the following text into JSON format matching the schema:
        Text: "${raw_text}"`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                vendor_name: { type: Type.STRING },
                gst_id: { type: Type.STRING },
                invoice_number: { type: Type.STRING },
                po_number: { type: Type.STRING },
                department: { type: Type.STRING },
                line_items: { type: Type.ARRAY, items: { type: Type.STRING } },
                po_quantity: { type: Type.NUMBER },
                billed_quantity: { type: Type.NUMBER },
                unit_price: { type: Type.NUMBER },
                benchmark_price: { type: Type.NUMBER },
                total_amount: { type: Type.NUMBER }
              },
              required: [
                "vendor_name", "invoice_number", "department", 
                "billed_quantity", "po_quantity", "unit_price", 
                "benchmark_price", "total_amount"
              ]
            }
          }
        });

        if (response.text) {
          extractedData = JSON.parse(response.text);
        }
      } catch (geminiErr) {
        console.warn('Gemini extraction failed, falling back to heuristic parser:', geminiErr);
      }
    }

    if (!extractedData) {
      extractedData = fallbackParseInvoiceText(raw_text);
    }

    // Ensure defaults
    const invNum = extractedData.invoice_number || `INV-${Math.floor(1000 + Math.random() * 9000)}`;
    const vendor = extractedData.vendor_name || 'Unknown Vendor';
    const deptName = extractedData.department || 'IT';
    const amount = Number(extractedData.total_amount) || 15000;
    const billedQty = Number(extractedData.billed_quantity) || 1;
    const poQty = Number(extractedData.po_quantity) || billedQty;
    const unitPrice = Number(extractedData.unit_price) || amount;
    const benchmarkPrice = Number(extractedData.benchmark_price) || unitPrice;

    // Fetch Department Budget
    const dept = db.prepare('SELECT * FROM departments WHERE name = ?').get(deptName) as any;
    const remainingBudget = dept ? (dept.total_budget - dept.spent_amount) : 100000;
    const autoApproveCap = dept ? dept.auto_approve_cap : 25000;

    // Deterministic Policy Engine Rules
    let decision = 'AUTO_SETTLE';
    let riskScore = 10;
    const flags: string[] = [];
    const reasons: string[] = [];
    let counterOffer: number | null = null;

    // Rule 1: Duplicate / Split Invoice Check
    const existingInv = db.prepare('SELECT id FROM invoices WHERE invoice_number = ? AND vendor_name = ?').get(invNum, vendor);
    if (existingInv) {
      decision = 'ESCALATE_HITL';
      riskScore = 100;
      flags.push('DUPLICATE_INVOICE');
      reasons.push(`Invoice number ${invNum} already exists in database for vendor ${vendor}.`);
    }

    // Rule 2: PO Quantity Check
    if (billedQty > poQty) {
      decision = 'ESCALATE_HITL';
      riskScore = Math.max(riskScore, 75);
      flags.push('PO_QUANTITY_MISMATCH');
      reasons.push(`Billed quantity (${billedQty}) exceeds approved PO quantity (${poQty}).`);
    }

    // Rule 3: Budget & Auto-Approve Cap Check
    if (amount > remainingBudget) {
      decision = 'ESCALATE_HITL';
      riskScore = 100;
      flags.push('BUDGET_EXCEEDED');
      reasons.push(`Invoice amount (₹${amount.toLocaleString()}) exceeds department remaining budget (₹${remainingBudget.toLocaleString()}).`);
    } else if (amount > autoApproveCap) {
      decision = 'ESCALATE_HITL';
      riskScore = Math.max(riskScore, 50);
      flags.push('EXCEEDS_AUTO_CAP');
      reasons.push(`Invoice amount (₹${amount.toLocaleString()}) exceeds department auto-approval cap (₹${autoApproveCap.toLocaleString()}). Requires HITL approval.`);
    }

    // Rule 4: Benchmark Price Variance Check (if not already escalated)
    if (decision !== 'ESCALATE_HITL') {
      const priceDiffPercent = ((unitPrice - benchmarkPrice) / benchmarkPrice) * 100;
      if (priceDiffPercent > 10) {
        decision = 'NEGOTIATE';
        riskScore = 45;
        flags.push('PRICE_VARIANCE');
        reasons.push(`Unit price (₹${unitPrice.toLocaleString()}) exceeds benchmark price (₹${benchmarkPrice.toLocaleString()}) by ${priceDiffPercent.toFixed(1)}%.`);
        counterOffer = benchmarkPrice * billedQty;
      }
    }

    let paymentLink: string | null = null;
    let status = 'PENDING';

    if (decision === 'AUTO_SETTLE') {
      status = 'SETTLED';
      paymentLink = `https://rzp.io/i/mock_${Math.random().toString(36).substring(2, 10)}`;
      
      // Atomic budget deduction
      db.prepare('UPDATE departments SET spent_amount = spent_amount + ? WHERE name = ?').run(amount, deptName);
    } else if (decision === 'NEGOTIATE') {
      status = 'PENDING_NEGOTIATION';
    } else {
      status = 'ESCALATED';
    }

    // Save Invoice to DB
    const insertInv = db.prepare(`
      INSERT INTO invoices (
        invoice_number, vendor_name, department, invoice_amount, 
        quantity, unit_price, po_quantity, benchmark_price, 
        status, decision, risk_score, flags, counter_offer, payment_link
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = insertInv.run(
      invNum, vendor, deptName, amount,
      billedQty, unitPrice, poQty, benchmarkPrice,
      status, decision, riskScore, JSON.stringify(flags),
      counterOffer, paymentLink
    );

    const invoiceId = Number(result.lastInsertRowid);

    // Add Audit Log
    addAuditLog(invoiceId, 'INGESTED', 'System AP Bot', `Invoice ${invNum} ingested from ${vendor}. Decision: ${decision}. Risk Score: ${riskScore}`);
    if (decision === 'AUTO_SETTLE') {
      addAuditLog(invoiceId, 'BUDGET_DEDUCTED', 'System AP Bot', `Deducted ₹${amount.toLocaleString()} from ${deptName} budget automatically.`);
      addAuditLog(invoiceId, 'PAYMENT_LINK_CREATED', 'System AP Bot', `Generated settlement payment link: ${paymentLink}`);
    }

    // Return Complete Evaluation Result
    const savedInvoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as any;
    savedInvoice.flags = JSON.parse(savedInvoice.flags);

    res.json({
      success: true,
      invoice: savedInvoice,
      reasons,
      extracted_data: extractedData
    });

  } catch (err: any) {
    console.error('Ingest error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/invoices/:id/approve', (req, res) => {
  try {
    const invoiceId = parseInt(req.params.id);
    const { approver = 'Finance Controller' } = req.body;

    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as any;
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found' });
    }

    if (invoice.status === 'APPROVED' || invoice.status === 'SETTLED') {
      return res.status(400).json({ error: 'Invoice is already approved or settled.' });
    }

    // Revalidate department budget in transaction
    const dept = db.prepare('SELECT * FROM departments WHERE name = ?').get(invoice.department) as any;
    const remaining = dept ? (dept.total_budget - dept.spent_amount) : 0;

    if (invoice.invoice_amount > remaining) {
      return res.status(400).json({ error: `Cannot approve: Invoice amount (₹${invoice.invoice_amount.toLocaleString()}) exceeds remaining department budget (₹${remaining.toLocaleString()}).` });
    }

    const paymentLink = `https://rzp.io/i/mock_${Math.random().toString(36).substring(2, 10)}`;
    const now = new Date().toISOString();

    // Execute atomic update
    const updateTransaction = db.transaction(() => {
      db.prepare(`
        UPDATE invoices 
        SET status = 'APPROVED', decision = 'HITL_APPROVED', payment_link = ?, approved_at = ? 
        WHERE id = ?
      `).run(paymentLink, now, invoiceId);

      db.prepare(`
        UPDATE departments 
        SET spent_amount = spent_amount + ? 
        WHERE name = ?
      `).run(invoice.invoice_amount, invoice.department);
    });

    updateTransaction();

    addAuditLog(invoiceId, 'HITL_APPROVED', approver, `Invoice ${invoice.invoice_number} manually approved by ${approver}.`);
    addAuditLog(invoiceId, 'BUDGET_DEDUCTED', approver, `Deducted ₹${invoice.invoice_amount.toLocaleString()} from ${invoice.department} budget.`);
    addAuditLog(invoiceId, 'PAYMENT_LINK_CREATED', approver, `Generated settlement payment link: ${paymentLink}`);

    const updated = db.prepare('SELECT * FROM invoices WHERE id = ?').get(invoiceId) as any;
    updated.flags = JSON.parse(updated.flags);

    res.json({ success: true, invoice: updated });

  } catch (err: any) {
    console.error('Approval error:', err);
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/reset-demo', (req, res) => {
  try {
    db.exec(`
      DELETE FROM audit_logs;
      DELETE FROM invoices;
      DELETE FROM departments;
      
      INSERT INTO departments (name, total_budget, spent_amount, auto_approve_cap) VALUES ('IT', 150000, 45000, 25000);
      INSERT INTO departments (name, total_budget, spent_amount, auto_approve_cap) VALUES ('Ops', 120000, 30000, 20000);
      INSERT INTO departments (name, total_budget, spent_amount, auto_approve_cap) VALUES ('Engineering', 200000, 60000, 30000);
    `);
    addAuditLog(null, 'SYSTEM_RESET', 'Administrator', 'Reset demo database to initial seeded state.');
    res.json({ success: true, message: 'Demo data reset successfully' });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// Vite middleware for frontend development
async function startServer() {
  const vite = await createViteServer({
    server: { middlewareMode: true, hmr: process.env.DISABLE_HMR !== 'true' },
    appType: 'spa',
  });

  app.use(vite.middlewares);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LedgerGuard AI server running at http://localhost:${PORT}`);
  });
}

startServer();
