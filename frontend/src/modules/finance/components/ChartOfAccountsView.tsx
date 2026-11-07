import React, { useState, useMemo } from 'react';
import { Account, JournalEntry } from '@/src/types';
import { useAccounts, useSaveAccount, useJournalEntries } from '../api/useFinance';
import { NewGLAccountWizard } from './NewGLAccountWizard';
import {
  BookOpen,
  Plus,
  Search,
  Filter,
  ArrowUpDown,
  CheckCircle2,
  AlertCircle,
  Building,
  DollarSign,
  Tag,
  FileSpreadsheet,
  Layers,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Eye,
  Calendar,
  Download,
  X,
  Check,
} from 'lucide-react';

interface Props {
  accounts: Account[];
  journalEntries?: JournalEntry[];
  onUpdateAccount?: (acc: Account) => void;
  onCreateAccount?: (acc: Account) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  showToast: (msg: string) => void;
}

const SUBGROUPS_BY_TYPE: Record<string, string[]> = {
  Asset: ['Cash & Bank', 'Current Assets', 'Accounts Receivable', 'Inventory', 'Fixed Assets', 'Accumulated Depreciation', 'Investments'],
  Liability: ['Current Liabilities', 'Accounts Payable', 'Accrued Expenses', 'Short-Term Debt', 'Long-Term Debt', 'Tax Liabilities', 'Provisions'],
  Equity: ['Share Capital', 'Retained Earnings', 'Reserves & Surplus', 'Partner Capital'],
  Revenue: ['Operating Revenue', 'Product Sales', 'Service Revenue', 'Export Sales', 'Other Income', 'Discount Received'],
  Expense: ['Direct Costs', 'Raw Material Consumption', 'Direct Labor', 'Factory Overheads', 'Operating Expenses', 'Administrative Expenses', 'Sales & Marketing', 'Depreciation & Amortization', 'Finance Costs'],
};

export const ChartOfAccountsView: React.FC<Props> = ({
  accounts: propAccounts,
  journalEntries: propJournalEntries = [],
  onUpdateAccount,
  onCreateAccount,
  openDrawer,
  closeDrawer,
  showToast,
}) => {
  const { data: dbAccounts = [] } = useAccounts();
  const effectiveAccounts = (dbAccounts && dbAccounts.length > 0 ? dbAccounts : propAccounts) || [];
  const { data: dbJEs = [] } = useJournalEntries();
  const effectiveJournalEntries = (dbJEs && dbJEs.length > 0 ? dbJEs : propJournalEntries) || [];
  const saveAccountMutation = useSaveAccount();

  const [activeTab, setActiveTab] = useState<'All' | 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense'>('All');
  const [searchTerm, setSearchTerm] = useState('');
  
  // Fast Track Pagination State
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  const filteredAccounts = useMemo(() => {
    return effectiveAccounts.filter((acc) => {
      const matchesTab = activeTab === 'All' || acc.type === activeTab;
      const term = searchTerm.toLowerCase();
      const matchesSearch =
        acc.code.toLowerCase().includes(term) ||
        acc.name.toLowerCase().includes(term) ||
        acc.sub.toLowerCase().includes(term) ||
        acc.type.toLowerCase().includes(term);
      return matchesTab && matchesSearch;
    });
  }, [effectiveAccounts, activeTab, searchTerm]);

  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / pageSize));
  const paginatedAccounts = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredAccounts.slice(start, start + pageSize);
  }, [filteredAccounts, page, pageSize]);

  const totalsByType = useMemo(() => {
    return {
      Asset: effectiveAccounts.filter((a) => a.type === 'Asset').reduce((s, a) => s + (a.balance || 0), 0),
      Liability: effectiveAccounts.filter((a) => a.type === 'Liability').reduce((s, a) => s + (a.balance || 0), 0),
      Equity: effectiveAccounts.filter((a) => a.type === 'Equity').reduce((s, a) => s + (a.balance || 0), 0),
      Revenue: effectiveAccounts.filter((a) => a.type === 'Revenue').reduce((s, a) => s + (a.balance || 0), 0),
      Expense: effectiveAccounts.filter((a) => a.type === 'Expense').reduce((s, a) => s + (a.balance || 0), 0),
    };
  }, [effectiveAccounts]);

  // Export full Chart of Accounts
  const handleExportCOA = () => {
    const header = 'Account Code,Account Name,Classification,Subgroup,Parent,Currency,Taxable,Cost Center,Balance,Status\n';
    const rows = effectiveAccounts
      .map((a) => `"${a.code}","${a.name}","${a.type}","${a.sub}","${a.parent || ''}","${a.currency}","${a.tax ? 'Yes' : 'No'}","${a.cc ? 'Yes' : 'No'}",${a.balance},"${a.status}"`)
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `COA_Master_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    showToast('Chart of Accounts exported successfully.');
  };

  // Advanced Create New GL Account Wizard
  const handleOpenNewAccountDrawer = () => {
    openDrawer(
      'Advanced GL Account Provisioning Wizard',
      <NewGLAccountWizard
        accounts={effectiveAccounts}
        onSave={async (newAccData) => {
          await saveAccountMutation.mutateAsync(newAccData);
          if (onCreateAccount) onCreateAccount(newAccData as any);
        }}
        onClose={closeDrawer}
        showToast={showToast}
      />
    );
  };

  // Comprehensive Action Ledger View with Running Balances
  const handleViewLedger = (acc: Account) => {
    // Extract all real matching transactions for this account
    const matchingLines: Array<{
      jeId: string;
      jeNumber: string;
      date: string;
      description: string;
      refDoc: string;
      debit: number;
      credit: number;
      status: string;
    }> = [];

    effectiveJournalEntries.forEach((je: any) => {
      const rawLines = Array.isArray(je.lines) ? je.lines : [];
      rawLines.forEach((l: any) => {
        const lineAccCode = l.account_code || l.accountCode || l.account;
        if (lineAccCode === acc.code) {
          matchingLines.push({
            jeId: je.id || je.je_number,
            jeNumber: je.je_number || je.jeNumber || je.id,
            date: String(je.je_date || je.jeDate || je.postingDate || '').split('T')[0] || '2026-11-04',
            description: l.description || je.description || 'Journal posting',
            refDoc: je.reference_number || je.referenceNumber || je.referenceDocument || '—',
            debit: Number(l.debit_amount ?? l.debit ?? 0),
            credit: Number(l.credit_amount ?? l.credit ?? 0),
            status: String(je.status || 'POSTED').toUpperCase(),
          });
        }
      });
    });

    // Sort by date ascending to calculate running balances
    matchingLines.sort((a, b) => a.date.localeCompare(b.date));

    let running = 0;
    const isDebitNormal = acc.type === 'Asset' || acc.type === 'Expense';
    const linesWithBalance = matchingLines.map((line) => {
      const delta = isDebitNormal ? (line.debit - line.credit) : (line.credit - line.debit);
      running += delta;
      return { ...line, runningBalance: running };
    });

    const totalDebits = matchingLines.reduce((s, l) => s + l.debit, 0);
    const totalCredits = matchingLines.reduce((s, l) => s + l.credit, 0);
    const netActivity = isDebitNormal ? (totalDebits - totalCredits) : (totalCredits - totalDebits);

    openDrawer(
      `General Ledger Inspector: ${acc.code} - ${acc.name}`,
      <div className="space-y-4 text-xs">
        {/* KPI Summary Card */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 p-3 bg-slate-50 rounded-xl border border-slate-200">
          <div>
            <div className="text-[10px] text-slate-500 uppercase font-bold">Account Class</div>
            <div className="font-bold text-slate-900 mt-0.5">{acc.type} ({acc.sub})</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase font-bold">Total Debits</div>
            <div className="font-mono font-bold text-emerald-700 mt-0.5">₹{totalDebits.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase font-bold">Total Credits</div>
            <div className="font-mono font-bold text-rose-700 mt-0.5">₹{totalCredits.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</div>
          </div>
          <div>
            <div className="text-[10px] text-slate-500 uppercase font-bold">Authoritative Balance</div>
            <div className="font-mono font-bold text-teal-800 text-sm mt-0.5">
              ₹{acc.balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
            </div>
          </div>
        </div>

        {/* Ledger Transactions Table */}
        <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-xs">
          <div className="p-3 bg-slate-50/70 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="font-bold text-slate-800 uppercase text-[11px] flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5 text-teal-600" />
              Posted Journal Lines ({linesWithBalance.length})
            </span>
            <button
              onClick={() => {
                const csvHeader = 'Posting Date,JE Number,Description,Reference Doc,Debit,Credit,Running Balance,Status\n';
                const csvRows = linesWithBalance
                  .map((l) => `"${l.date}","${l.jeNumber}","${l.description}","${l.refDoc}",${l.debit},${l.credit},${l.runningBalance},"${l.status}"`)
                  .join('\n');
                const blob = new Blob([csvHeader + csvRows], { type: 'text/csv' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `Ledger_${acc.code}_${new Date().toISOString().slice(0, 10)}.csv`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="px-2 py-1 text-[11px] bg-white border border-slate-200 rounded font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1 shadow-2xs self-start sm:self-auto"
            >
              <Download className="w-3 h-3 text-slate-500" /> Export Ledger CSV
            </button>
          </div>

          {linesWithBalance.length === 0 ? (
            <div className="p-8 text-center text-slate-500 space-y-1">
              <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
              <div className="font-semibold text-slate-700">No Posted Ledger Transactions</div>
              <p className="text-[11px] text-slate-400">Zero journal lines posted against account {acc.code} in current database ledger.</p>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[380px]">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-500 sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Voucher / JE #</th>
                    <th className="p-2.5">Narration / Description</th>
                    <th className="p-2.5">Ref Doc</th>
                    <th className="p-2.5 text-right">Debit (₹)</th>
                    <th className="p-2.5 text-right">Credit (₹)</th>
                    <th className="p-2.5 text-right">Balance (₹)</th>
                    <th className="p-2.5 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {linesWithBalance.map((line, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70 transition-colors">
                      <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{line.date}</td>
                      <td className="p-2.5 font-mono font-bold text-teal-700 whitespace-nowrap">{line.jeNumber}</td>
                      <td className="p-2.5 text-slate-800 max-w-[200px] truncate" title={line.description}>{line.description}</td>
                      <td className="p-2.5 font-mono text-slate-500 whitespace-nowrap">{line.refDoc}</td>
                      <td className="p-2.5 font-mono text-right font-bold text-emerald-700 whitespace-nowrap">
                        {line.debit > 0 ? `₹${line.debit.toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="p-2.5 font-mono text-right font-bold text-rose-700 whitespace-nowrap">
                        {line.credit > 0 ? `₹${line.credit.toLocaleString('en-IN')}` : '—'}
                      </td>
                      <td className="p-2.5 font-mono text-right font-bold text-slate-900 whitespace-nowrap">
                        ₹{line.runningBalance.toLocaleString('en-IN')}
                      </td>
                      <td className="p-2.5 text-center whitespace-nowrap">
                        <span className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          line.status === 'POSTED' ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-slate-100 text-slate-700'
                        }`}>
                          {line.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>,
      <div className="flex justify-end">
        <button
          className="px-4 py-1.5 text-xs bg-white border border-slate-200 font-semibold text-slate-700 rounded-lg hover:bg-slate-50 shadow-2xs"
          onClick={closeDrawer}
        >
          Close Inspector
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-teal-700 font-bold">
            Finance &middot; General Ledger Master
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Chart of Accounts (COA)
          </h1>
          <p className="text-xs text-slate-500">
            Standard 5-class account hierarchy with real-time balance tracking, tax flags, and cost center absorption rules.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleExportCOA}
            className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-2xs transition"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export COA
          </button>
          <button
            onClick={handleOpenNewAccountDrawer}
            className="px-3.5 py-1.5 text-xs font-semibold bg-teal-700 hover:bg-teal-600 text-white rounded-lg flex items-center gap-1.5 shadow-2xs transition"
          >
            <Plus className="w-3.5 h-3.5" /> + New GL Account
          </button>
        </div>
      </div>

      {/* Account Class Totals Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-slate-500">1xxx Assets</div>
          <div className="text-base sm:text-lg font-bold text-slate-900 font-mono mt-0.5">
            ₹{(totalsByType.Asset / 100000).toFixed(1)} L
          </div>
          <div className="text-[10px] text-teal-700 font-medium">Debit balance</div>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-slate-500">2xxx Liabilities</div>
          <div className="text-base sm:text-lg font-bold text-slate-900 font-mono mt-0.5">
            ₹{(totalsByType.Liability / 100000).toFixed(1)} L
          </div>
          <div className="text-[10px] text-amber-600 font-medium">Credit balance</div>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-slate-500">3xxx Equity</div>
          <div className="text-base sm:text-lg font-bold text-slate-900 font-mono mt-0.5">
            ₹{(totalsByType.Equity / 100000).toFixed(1)} L
          </div>
          <div className="text-[10px] text-purple-600 font-medium">Capital accounts</div>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-slate-500">4xxx Revenue</div>
          <div className="text-base sm:text-lg font-bold text-slate-900 font-mono mt-0.5">
            ₹{(totalsByType.Revenue / 100000).toFixed(1)} L
          </div>
          <div className="text-[10px] text-emerald-600 font-medium">Operating sales</div>
        </div>

        <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs">
          <div className="text-[10px] uppercase font-bold text-slate-500">5/6xxx Expenses</div>
          <div className="text-base sm:text-lg font-bold text-slate-900 font-mono mt-0.5">
            ₹{(totalsByType.Expense / 100000).toFixed(1)} L
          </div>
          <div className="text-[10px] text-orange-600 font-medium">COGS &amp; Overheads</div>
        </div>
      </div>

      {/* Tabs & Search Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200 shadow-2xs">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {(['All', 'Asset', 'Liability', 'Equity', 'Revenue', 'Expense'] as const).map((tab) => (
            <button
              key={tab}
              onClick={() => {
                setActiveTab(tab);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                activeTab === tab
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab === 'All' ? 'All Classes' : `${tab}s`}
            </button>
          ))}
        </div>

        <div className="relative min-w-[240px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            placeholder="Search code, title, subgroup..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setPage(1);
            }}
            className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
          />
        </div>
      </div>

      {/* Accounts Table with Fast Track Pagination */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[10px] uppercase font-bold tracking-wider">
                <th className="py-2.5 px-3">Code</th>
                <th className="py-2.5 px-3">Account Title</th>
                <th className="py-2.5 px-3">Classification</th>
                <th className="py-2.5 px-3">Subgroup</th>
                <th className="py-2.5 px-3">Cost Center</th>
                <th className="py-2.5 px-3">GST Tax</th>
                <th className="py-2.5 px-3 text-right">Balance (₹)</th>
                <th className="py-2.5 px-3 text-center">Status</th>
                <th className="py-2.5 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {paginatedAccounts.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    No accounts found matching filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedAccounts.map((acc) => {
                  const isGroup = acc.sub === 'Group';
                  return (
                    <tr
                      key={acc.code}
                      className={`hover:bg-slate-50/70 transition-colors ${
                        isGroup ? 'bg-slate-50/50 font-bold text-slate-900' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 font-mono font-bold text-teal-700">
                        {acc.code}
                      </td>
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {acc.parent ? <span className="text-slate-400 mr-1.5 font-normal">↳</span> : null}
                        {acc.name}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded text-[10px] font-bold ${
                            acc.type === 'Asset'
                              ? 'bg-blue-50 text-blue-700'
                              : acc.type === 'Liability'
                              ? 'bg-amber-50 text-amber-700'
                              : acc.type === 'Equity'
                              ? 'bg-purple-50 text-purple-700'
                              : acc.type === 'Revenue'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-orange-50 text-orange-700'
                          }`}
                        >
                          {acc.type}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600">{acc.sub}</td>
                      <td className="py-2.5 px-3">
                        {acc.cc ? (
                          <span className="text-[10px] bg-teal-50 text-teal-800 px-1.5 py-0.5 rounded font-mono font-semibold">
                            CC Enabled
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[10px]">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {acc.tax ? (
                          <span className="text-[10px] bg-indigo-50 text-indigo-700 px-1.5 py-0.5 rounded font-mono font-semibold">
                            GST Taxable
                          </span>
                        ) : (
                          <span className="text-slate-400 text-[10px]">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-right text-slate-900">
                        {isGroup ? '-' : `₹${acc.balance.toLocaleString('en-IN')}`}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-50 text-emerald-700">
                          {acc.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          onClick={() => handleViewLedger(acc)}
                          className="px-2.5 py-1 text-[11px] font-semibold text-teal-700 hover:bg-teal-50 rounded transition-colors"
                        >
                          View Ledger
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Fast Track Pagination Footer */}
        <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
          <div className="flex items-center gap-2">
            <span>Showing</span>
            <span className="font-semibold text-slate-900">
              {filteredAccounts.length === 0 ? 0 : (page - 1) * pageSize + 1}
            </span>
            <span>to</span>
            <span className="font-semibold text-slate-900">
              {Math.min(page * pageSize, filteredAccounts.length)}
            </span>
            <span>of</span>
            <span className="font-semibold text-slate-900">{filteredAccounts.length}</span>
            <span>accounts</span>
            <span className="text-slate-400">|</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
            >
              <option value="10">10 / page</option>
              <option value="25">25 / page</option>
              <option value="50">50 / page</option>
              <option value="100">100 / page</option>
            </select>
          </div>

          <div className="flex items-center gap-1 self-end sm:self-auto">
            <button
              onClick={() => setPage(1)}
              disabled={page <= 1}
              className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              title="First Page"
            >
              <ChevronsLeft className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Previous Page"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <span className="px-2 font-mono font-semibold text-slate-900">
              {page} / {totalPages}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Next Page"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setPage(totalPages)}
              disabled={page >= totalPages}
              className="p-1 rounded border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
              title="Last Page"
            >
              <ChevronsRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
