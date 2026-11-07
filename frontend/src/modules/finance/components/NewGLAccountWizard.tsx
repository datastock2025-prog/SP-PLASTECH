// ============================================================================
// ADVANCED GL ACCOUNT PROVISIONING WIZARD COMPONENT
// SP-PLASTECH ERP — frontend/src/modules/finance/components/NewGLAccountWizard.tsx
// ============================================================================

import React, { useState, useId } from 'react';
import { Account } from '@/src/types';
import {
  Building,
  Layers,
  DollarSign,
  ShieldCheck,
  Tag,
  CreditCard,
  FileText,
  Check,
  AlertCircle,
  HelpCircle,
} from 'lucide-react';

interface Props {
  accounts: Account[];
  onSave: (account: Partial<Account> & Record<string, any>) => Promise<void>;
  onClose: () => void;
  showToast: (msg: string) => void;
}

export const SUBGROUPS_BY_TYPE: Record<string, string[]> = {
  Asset: [
    'Cash & Bank',
    'Current Assets',
    'Accounts Receivable',
    'Inventory (Resin, Additives, Spares)',
    'Fixed Assets (Molding Machines, Molds, Chiller)',
    'Accumulated Depreciation',
    'Investments & Deposits',
  ],
  Liability: [
    'Current Liabilities',
    'Accounts Payable (Trade Creditors)',
    'Accrued Expenses & Wages',
    'Short-Term Working Capital Debt',
    'Long-Term Term Loans',
    'Statutory Tax Liabilities (GST, TDS)',
    'Provisions & Contingencies',
  ],
  Equity: [
    'Share Capital (Paid-up)',
    'Retained Earnings',
    'Reserves & Surplus',
    'Partner Capital Accounts',
  ],
  Revenue: [
    'Operating Revenue (Component Sales)',
    'Raw Material / Scrap Sales',
    'Tooling / Mold Amortization Income',
    'Job Work & Conversion Charges',
    'Other Operating Income',
    'Export Incentives',
  ],
  Expense: [
    'Direct Costs (Polymer Feedstock)',
    'Colorant & Masterbatch Additives',
    'Direct Shop-floor Labor',
    'Electricity & Power (HT Tariff)',
    'Machine Maintenance & Tooling Repairs',
    'Factory Overheads',
    'Administrative & General Expenses',
    'Sales & Marketing',
    'Depreciation & Amortization',
    'Finance Costs & Bank Charges',
  ],
};

export const NewGLAccountWizard: React.FC<Props> = ({
  accounts,
  onSave,
  onClose,
  showToast,
}) => {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [type, setType] = useState<'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense'>('Asset');
  const [sub, setSub] = useState(SUBGROUPS_BY_TYPE.Asset[0]);
  const [parent, setParent] = useState('');
  const [normalBalance, setNormalBalance] = useState<'Debit' | 'Credit'>('Debit');
  const [openingBalance, setOpeningBalance] = useState('0');
  const [currency, setCurrency] = useState('INR');
  const [isPostable, setIsPostable] = useState(true);
  const [isCostCenterReq, setIsCostCenterReq] = useState(true);
  const [defaultCostCenter, setDefaultCostCenter] = useState('CC-PROD-01');
  const [isTax, setIsTax] = useState(false);
  const [taxRate, setTaxRate] = useState('GST-18%');
  const [isRcm, setIsRcm] = useState(false);
  const [bankName, setBankName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankIfsc, setBankIfsc] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [isReconciliationReq, setIsReconciliationReq] = useState(false);
  const [status, setStatus] = useState<'active' | 'inactive'>('active');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleTypeChange = (newType: 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense') => {
    setType(newType);
    const availableSubs = SUBGROUPS_BY_TYPE[newType] || ['General'];
    setSub(availableSubs[0]);
    setNormalBalance(newType === 'Asset' || newType === 'Expense' ? 'Debit' : 'Credit');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanCode = code.trim();
    const cleanName = name.trim();

    if (!cleanCode) {
      setErrorMsg('GL Account Code is required.');
      return;
    }
    if (!cleanName) {
      setErrorMsg('Account Title / Description is required.');
      return;
    }

    // Code Prefix Convention Validation
    const firstDigit = cleanCode.charAt(0);
    const expectedPrefix =
      type === 'Asset' ? '1' :
      type === 'Liability' ? '2' :
      type === 'Equity' ? '3' :
      type === 'Revenue' ? '4' : '5';

    if (firstDigit !== expectedPrefix && !(type === 'Expense' && (firstDigit === '5' || firstDigit === '6'))) {
      setErrorMsg(
        `Standard enterprise convention: ${type} accounts should start with '${expectedPrefix}' (e.g. ${expectedPrefix}000).`
      );
      return;
    }

    // Uniqueness check
    if (accounts.some((a) => a.code.toLowerCase() === cleanCode.toLowerCase())) {
      setErrorMsg(`GL Account code ${cleanCode} already exists in the Chart of Accounts.`);
      return;
    }

    setIsSubmitting(true);
    try {
      await onSave({
        code: cleanCode,
        name: cleanName,
        type,
        sub,
        parent: parent || null,
        balance: parseFloat(openingBalance) || 0,
        currency,
        tax: isTax,
        cc: isCostCenterReq,
        status,
        metadata: {
          normalBalance,
          isPostable,
          defaultCostCenter,
          taxRate: isTax ? taxRate : 'Exempt',
          isRcm,
          bankDetails: sub.toLowerCase().includes('bank')
            ? { bankName, bankAccountNumber, bankIfsc, bankBranch, isReconciliationReq }
            : undefined,
          notes,
        },
      });
      showToast(`Account ${cleanCode} - ${cleanName} created and synchronized to General Ledger.`);
      onClose();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to create GL account in database.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isBankOrCash = sub.toLowerCase().includes('bank') || sub.toLowerCase().includes('cash');

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-xs pb-6">
      {errorMsg && (
        <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-lg flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Step 1: Identification & Code */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
          <Building className="w-3.5 h-3.5 text-teal-600" />
          1. Account Identification & Standards
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-slate-600 font-semibold mb-1">GL Account Code *</label>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.trim())}
              placeholder="e.g. 1020, 2110, 5010"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-xs bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
            <p className="text-[10px] text-slate-400 mt-1">
              Format: 1xxx Asset | 2xxx Liability | 3xxx Equity | 4xxx Revenue | 5/6xxx Expense
            </p>
          </div>
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Account Title / Description *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. HDFC Current Operating A/C"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>
        </div>
      </div>

      {/* Step 2: Financial Classification & Hierarchy */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-teal-600" />
          2. Financial Classification & Hierarchy
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Classification *</label>
            <select
              value={type}
              onChange={(e) => handleTypeChange(e.target.value as any)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs font-medium"
            >
              <option value="Asset">Asset (1xxx)</option>
              <option value="Liability">Liability (2xxx)</option>
              <option value="Equity">Equity (3xxx)</option>
              <option value="Revenue">Revenue (4xxx)</option>
              <option value="Expense">Expense (5xxx / 6xxx)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Subgroup Classification *</label>
            <select
              value={sub}
              onChange={(e) => setSub(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
            >
              {(SUBGROUPS_BY_TYPE[type] || ['General']).map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Parent Rollup Account</label>
            <select
              value={parent}
              onChange={(e) => setParent(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs font-mono"
            >
              <option value="">None (Top-Level Account)</option>
              {accounts.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.code} - {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Step 3: Balances & Accounting Rules */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
          <DollarSign className="w-3.5 h-3.5 text-teal-600" />
          3. Accounting Balances & Currency
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Normal Balance *</label>
            <select
              value={normalBalance}
              onChange={(e) => setNormalBalance(e.target.value as any)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
            >
              <option value="Debit">Debit (Dr)</option>
              <option value="Credit">Credit (Cr)</option>
            </select>
          </div>
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Opening Balance (₹)</label>
            <input
              type="number"
              step="0.01"
              value={openingBalance}
              onChange={(e) => setOpeningBalance(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
            >
              <option value="INR">INR (₹) - Functional</option>
              <option value="USD">USD ($) - Foreign Trade</option>
              <option value="EUR">EUR (€) - European Trade</option>
            </select>
          </div>
          <div className="flex items-center pt-5">
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={isPostable}
                onChange={(e) => setIsPostable(e.target.checked)}
                className="rounded text-teal-600"
              />
              <span className="font-semibold">Direct Postable Account</span>
            </label>
          </div>
        </div>
      </div>

      {/* Step 4: Tax & Cost Center Absorption */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-teal-600" />
          4. Governance, Tax & Cost Center Absorption
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-2">
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={isCostCenterReq}
                onChange={(e) => setIsCostCenterReq(e.target.checked)}
                className="rounded text-teal-600"
              />
              <span className="font-semibold">Cost Center Absorption Req</span>
            </label>
            {isCostCenterReq && (
              <select
                value={defaultCostCenter}
                onChange={(e) => setDefaultCostCenter(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
              >
                <option value="CC-PROD-01">CC-PROD-01 - Production Hub</option>
                <option value="CC-WH-01">CC-WH-01 - Warehouse Operations</option>
                <option value="CC-MAINT-01">CC-MAINT-01 - Plant Maintenance</option>
                <option value="CC-ADMIN-01">CC-ADMIN-01 - Executive & Admin</option>
              </select>
            )}
          </div>
          <div className="space-y-2">
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={isTax}
                onChange={(e) => setIsTax(e.target.checked)}
                className="rounded text-teal-600"
              />
              <span className="font-semibold">GST Tax Applicable</span>
            </label>
            {isTax && (
              <select
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-white text-xs"
              >
                <option value="GST-0%">GST 0%</option>
                <option value="GST-5%">GST 5%</option>
                <option value="GST-12%">GST 12%</option>
                <option value="GST-18%">GST 18%</option>
                <option value="GST-28%">GST 28%</option>
                <option value="GST-Exempt">Exempt</option>
              </select>
            )}
          </div>
          <div className="flex items-center pt-2">
            <label className="flex items-center gap-2 cursor-pointer text-slate-700">
              <input
                type="checkbox"
                checked={isRcm}
                onChange={(e) => setIsRcm(e.target.checked)}
                className="rounded text-teal-600"
              />
              <span>Reverse Charge Mechanism (RCM)</span>
            </label>
          </div>
        </div>
      </div>

      {/* Step 5: Cash & Banking Details (Conditional) */}
      {isBankOrCash && (
        <div className="p-3.5 bg-sky-50/70 border border-sky-200 rounded-xl space-y-3">
          <div className="font-bold text-sky-900 uppercase text-[11px] flex items-center gap-1.5">
            <CreditCard className="w-3.5 h-3.5 text-sky-700" />
            5. Treasury & Banking Specifics
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div>
              <label className="block text-slate-600 font-semibold mb-1">Bank Name</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="e.g. HDFC Bank Ltd"
                className="w-full px-3 py-1.5 border border-slate-200 rounded bg-white text-xs"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-semibold mb-1">Account Number</label>
              <input
                type="text"
                value={bankAccountNumber}
                onChange={(e) => setBankAccountNumber(e.target.value)}
                placeholder="e.g. 5020004921901"
                className="w-full px-3 py-1.5 border border-slate-200 rounded bg-white font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-slate-600 font-semibold mb-1">IFSC Code</label>
              <input
                type="text"
                value={bankIfsc}
                onChange={(e) => setBankIfsc(e.target.value.toUpperCase())}
                placeholder="HDFC0001234"
                className="w-full px-3 py-1.5 border border-slate-200 rounded bg-white font-mono text-xs uppercase"
              />
            </div>
            <div className="flex items-center pt-4">
              <label className="flex items-center gap-2 cursor-pointer text-slate-700">
                <input
                  type="checkbox"
                  checked={isReconciliationReq}
                  onChange={(e) => setIsReconciliationReq(e.target.checked)}
                  className="rounded text-sky-600"
                />
                <span className="font-semibold text-sky-950">Daily Bank Reco Req</span>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Step 6: Status & Notes */}
      <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
        <div className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-teal-600" />
          6. Status & Audit Governance
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-slate-600 font-semibold mb-1">Account Status</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as any)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
            >
              <option value="active">Active (Available for posting)</option>
              <option value="inactive">Inactive (Frozen)</option>
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="block text-slate-600 font-semibold mb-1">Notes / Business Rationale</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Created for Plant 01 Injection Molding direct cost absorption..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
            />
          </div>
        </div>
      </div>

      {/* Drawer Action Buttons */}
      <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={isSubmitting}
          className="px-5 py-2 text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-white rounded-lg transition flex items-center gap-1.5 shadow-xs disabled:opacity-50"
        >
          <Check className="w-3.5 h-3.5" />
          {isSubmitting ? 'Saving to Database...' : 'Create & Post Account to GL'}
        </button>
      </div>
    </form>
  );
};

