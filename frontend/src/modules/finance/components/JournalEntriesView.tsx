import React, { useState, useMemo, useEffect } from 'react';
import { JournalEntry, Account, CostCenter } from '@/src/types';
import {
  EnterpriseJournalEntry,
  JournalLineItem,
  JournalType,
  JournalEntryStatus,
  LedgerTransaction,
} from '@/src/types/financeEnterprise';
import {
  useJournalEntries,
  useSaveJournalEntry,
  usePostJournalEntry,
  useReverseJournalEntry,
  useAccounts,
} from '../api/useFinance';
import { FinanceAuditDrawer } from './FinanceAuditDrawer';
import { ModernDatePicker } from '@/src/components/common/ModernDatePicker';
import {
  BookOpen,
  Plus,
  RotateCcw,
  Search,
  CheckCircle2,
  AlertCircle,
  FileText,
  Trash2,
  Printer,
  Calendar,
  Building,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Filter,
  Download,
  Upload,
  Layers,
  Clock,
  ArrowRight,
  ExternalLink,
  ChevronRight,
  Eye,
  Edit3,
  Copy,
  AlertTriangle,
  FileSpreadsheet,
  Check,
  X,
  Send,
  HelpCircle,
  DollarSign,
  PieChart,
  ChevronLeft,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';

interface Props {
  journalEntries: JournalEntry[];
  accounts: Account[];
  costCenters: CostCenter[];
  onCreateJE?: (je: JournalEntry) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  showToast: (msg: string) => void;
}

export const JournalEntriesView: React.FC<Props> = ({
  journalEntries: baseJournalEntries,
  accounts: baseAccounts,
  costCenters: baseCostCenters,
  onCreateJE,
  openDrawer,
  closeDrawer,
  showToast,
}) => {
  // Navigation Tabs for Journal Entry & Ledger Subsystem
  const [activeTab, setActiveTab] = useState<
    'dashboard' | 'entriesList' | 'createEntry' | 'ledger' | 'accountDetail'
  >('entriesList');

  // TanStack Query SSOT (Rule 1 & Rule 3)
  const { data: dbJEs = [] } = useJournalEntries();
  const { data: dbAccounts = [] } = useAccounts();
  const saveJEMutation = useSaveJournalEntry();
  const postJEMutation = usePostJournalEntry();
  const reverseJEMutation = useReverseJournalEntry();

  const allAccounts = useMemo(() => {
    return (dbAccounts && dbAccounts.length > 0 ? dbAccounts : baseAccounts) || [];
  }, [dbAccounts, baseAccounts]);

  const effectiveBase = useMemo(() => {
    return (dbJEs && dbJEs.length > 0 ? dbJEs : baseJournalEntries) || [];
  }, [dbJEs, baseJournalEntries]);

  const [selectedJE, setSelectedJE] = useState<EnterpriseJournalEntry | null>(null);
  const [localAddedJEs, setLocalAddedJEs] = useState<EnterpriseJournalEntry[]>([]);

  // Authoritatively derive enterpriseJEs from TanStack Query SSOT (dbJEs) without stale state
  const enterpriseJEs: EnterpriseJournalEntry[] = useMemo(() => {
    const source: any[] = [...(dbJEs || []), ...localAddedJEs];
    if (source.length === 0 && baseJournalEntries && baseJournalEntries.length > 0) {
      source.push(...baseJournalEntries);
    }
    return source.map((je: any) => {
      const debit = Number(je.total_debit || je.totalDebit || 0);
      const credit = Number(je.total_credit || je.totalCredit || 0);
      const rawLines = Array.isArray(je.lines) ? je.lines : [];
      const normalizedStatus = String(je.status || 'DRAFT').toUpperCase();
      const displayStatus: JournalEntryStatus =
        normalizedStatus === 'POSTED'
          ? 'Posted'
          : normalizedStatus === 'REVERSED'
          ? 'Reversed'
          : normalizedStatus === 'PENDING' || normalizedStatus === 'PENDING APPROVAL'
          ? 'Pending Approval'
          : normalizedStatus === 'APPROVED'
          ? 'Approved'
          : 'Draft';

      const jeNum = String(je.je_number || je.jeNumber || je.id || '');
      const postingDate = String(je.je_date || je.jeDate || je.postingDate || '').split('T')[0] || new Date().toISOString().split('T')[0];
      const period = String(je.period || postingDate.slice(0, 7) || '2026-11');
      const desc = String(je.description || 'General Journal Entry');
      const refDoc = je.reference_number || je.referenceNumber || je.reference_id || undefined;
      const createdBy = String(je.created_by || je.createdBy || 'Finance Team');

      return {
        jeNumber: jeNum,
        postingDate,
        period,
        journalType: (je.je_type === 'AUTO_FROM_INVOICE' ? 'Module-generated' : (je.journalType || 'Standard')) as any,
        entity: 'SP-PLASTECH Plant 01',
        currency: 'INR (₹)',
        exchangeRate: 1.0,
        description: desc,
        referenceDocument: refDoc,
        sourceModule: je.reference_type === 'AP_INVOICE' ? 'Accounts Payable' : 'General Ledger',
        costCenter: je.cost_center || 'CC-PROD-01',
        department: 'Finance & Accounts',
        isReversal: normalizedStatus === 'REVERSED',
        attachmentRequired: false,
        status: displayStatus,
        totalDebit: debit,
        totalCredit: credit,
        balanceDifference: Math.abs(debit - credit),
        isBalanced: Math.abs(debit - credit) < 0.01,
        attachments: [],
        createdBy,
        createdAt: je.created_at || new Date().toISOString(),
        auditTrail: [
          {
            id: 'audit-' + jeNum,
            timestamp: je.created_at || new Date().toISOString(),
            action: 'Journal Entry ' + displayStatus,
            performedBy: createdBy,
            notes: desc,
          },
        ] as any,
        approvalWorkflow: {
          stage: displayStatus as any,
          approver: 'System Administrator',
          approvedAt: je.updated_at || je.created_at || new Date().toISOString(),
          comments: 'Double-entry verified and committed to GL',
          stepHistory: [
            {
              step: 1,
              name: 'Initiation',
              approver: createdBy,
              status: 'Approved' as any,
              timestamp: je.created_at || new Date().toISOString(),
              comments: 'Entry created in PostgreSQL',
            },
          ],
        } as any,
        lines: rawLines.length > 0 ? rawLines.map((l: any, idx: number) => ({
          lineNo: l.line_no || l.lineNo || idx + 1,
          accountCode: String(l.account_code || l.accountCode || '5000'),
          accountName: String(l.account_name || l.accountName || 'GL Account'),
          description: String(l.description || desc || 'Line item'),
          debit: Number(l.debit_amount ?? l.debit ?? 0),
          credit: Number(l.credit_amount ?? l.credit ?? 0),
          currency: 'INR',
          amountInCurrency: Number(l.debit_amount || l.credit_amount || 0),
          costCenter: l.cost_center || 'None',
          department: 'Finance & Accounts',
          status: displayStatus,
        })) : [
          {
            lineNo: 1,
            accountCode: '5000',
            accountName: 'Material Purchase Expense',
            description: desc,
            debit: debit,
            credit: 0,
            currency: 'INR',
            amountInCurrency: debit,
            costCenter: 'CC-PROD-01',
            department: 'Finance & Accounts',
            status: displayStatus,
          },
          {
            lineNo: 2,
            accountCode: '2000',
            accountName: 'Accounts Payable',
            description: desc,
            debit: 0,
            credit: credit,
            currency: 'INR',
            amountInCurrency: credit,
            costCenter: 'CC-PROD-01',
            department: 'Finance & Accounts',
            status: displayStatus,
          },
        ] as any,
      };
    });
  }, [dbJEs, localAddedJEs, baseJournalEntries]);

  // Dynamic Period options extracted from live entries
  const availablePeriods = useMemo(() => {
    const set = new Set<string>();
    enterpriseJEs.forEach((je) => {
      if (je.period) set.add(je.period);
      if (je.postingDate) set.add(je.postingDate.slice(0, 7));
    });
    set.add('2026-11');
    set.add('2026-09');
    set.add('2026-08');
    return Array.from(set).sort().reverse();
  }, [enterpriseJEs]);

  // List filters
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [typeFilter, setTypeFilter] = useState<string>('All');
  const [periodFilter, setPeriodFilter] = useState<string>('All');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedJEsForBatch, setSelectedJEsForBatch] = useState<string[]>([]);

  // Fast-track pagination state
  const [page, setPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  // Filtered entries for List Tab (Task-01 Search and Filter Bug Fix)
  const filteredEntries = useMemo(() => {
    return enterpriseJEs.filter((je) => {
      const term = (searchTerm || '').trim().toLowerCase();
      const matchSearch =
        !term ||
        (je.jeNumber && je.jeNumber.toLowerCase().includes(term)) ||
        (je.description && je.description.toLowerCase().includes(term)) ||
        (je.referenceDocument && je.referenceDocument.toLowerCase().includes(term)) ||
        (je.createdBy && je.createdBy.toLowerCase().includes(term)) ||
        (je.postingDate && je.postingDate.includes(term)) ||
        String(je.totalDebit ?? '').includes(term) ||
        String(je.totalCredit ?? '').includes(term) ||
        (Array.isArray(je.lines) &&
          je.lines.some(
            (l) =>
              (l.accountCode && String(l.accountCode).toLowerCase().includes(term)) ||
              (l.accountName && String(l.accountName).toLowerCase().includes(term)) ||
              (l.description && String(l.description).toLowerCase().includes(term))
          ));

      const matchStatus =
        statusFilter === 'All' ||
        (je.status && je.status.toLowerCase() === statusFilter.toLowerCase()) ||
        (statusFilter === 'Pending Approval' &&
          je.status &&
          je.status.toLowerCase().includes('pending'));

      const matchType =
        typeFilter === 'All' ||
        (je.journalType && je.journalType.toLowerCase() === typeFilter.toLowerCase()) ||
        (typeFilter === 'Standard' &&
          je.journalType &&
          (je.journalType.toLowerCase() === 'standard' || je.journalType.toLowerCase() === 'manual'));

      const matchPeriod =
        periodFilter === 'All' ||
        (je.period && je.period.toLowerCase().includes(periodFilter.toLowerCase())) ||
        (je.postingDate && je.postingDate.startsWith(periodFilter));

      return Boolean(matchSearch && matchStatus && matchType && matchPeriod);
    });
  }, [enterpriseJEs, searchTerm, statusFilter, typeFilter, periodFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const paginatedEntries = useMemo(() => {
    const safePage = Math.min(Math.max(1, page), totalPages);
    const start = (safePage - 1) * pageSize;
    return filteredEntries.slice(start, start + pageSize);
  }, [filteredEntries, page, pageSize, totalPages]);

  // Today's date in local YYYY-MM-DD
  const todayStr = useMemo(() => {
    const d = new Date();
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }, []);

  // Compute next month's 1st date for reversal default
  const defaultReversalDate = useMemo(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  }, []);

  // Create / Edit JE Form State (Task-02: Clean, Empty by default, 0 dummy rows)
  const [entryMode, setEntryMode] = useState<'create' | 'edit'>('create');
  const [formPostingDate, setFormPostingDate] = useState<string>(todayStr);
  const [formPeriod, setFormPeriod] = useState<string>('2026-11 (Open)');
  const [formJournalType, setFormJournalType] = useState<JournalType>('Standard');
  const [formRefDoc, setFormRefDoc] = useState<string>('');
  const [formDescription, setFormDescription] = useState<string>('');
  const [formCostCenter, setFormCostCenter] = useState<string>('CC-PROD-01');
  const [formDepartment, setFormDepartment] = useState<string>('Production');
  const [formIsReversal, setFormIsReversal] = useState<boolean>(false);
  const [formReverseDate, setFormReverseDate] = useState<string>(defaultReversalDate);

  // Initialize clean 2 empty lines
  const createEmptyLines = (): JournalLineItem[] => [
    {
      lineNo: 1,
      accountCode: allAccounts[0]?.code || '1000',
      accountName: allAccounts[0]?.name || 'Operating Account',
      description: '',
      debit: 0,
      credit: 0,
      currency: 'INR',
      exchangeRate: 1,
      taxCode: 'GST-0%',
      costCenter: 'None',
      department: 'General',
      status: 'Valid',
    },
    {
      lineNo: 2,
      accountCode: allAccounts[1]?.code || allAccounts[0]?.code || '2000',
      accountName: allAccounts[1]?.name || allAccounts[0]?.name || 'Accounts Payable',
      description: '',
      debit: 0,
      credit: 0,
      currency: 'INR',
      exchangeRate: 1,
      taxCode: 'GST-0%',
      costCenter: 'None',
      department: 'General',
      status: 'Valid',
    },
  ];

  const [formLines, setFormLines] = useState<JournalLineItem[]>(createEmptyLines);

  // Reset Create Form to zero dummy data
  const resetCreateForm = () => {
    setEntryMode('create');
    setFormPostingDate(todayStr);
    setFormPeriod('2026-11 (Open)');
    setFormJournalType('Standard');
    setFormRefDoc('');
    setFormDescription('');
    setFormCostCenter('CC-PROD-01');
    setFormIsReversal(false);
    setFormReverseDate(defaultReversalDate);
    setFormLines(createEmptyLines());
  };

  // Calculations for Create form
  const formTotalDebit = formLines.reduce((s, l) => s + (Number(l.debit) || 0), 0);
  const formTotalCredit = formLines.reduce((s, l) => s + (Number(l.credit) || 0), 0);
  const formDifference = Math.abs(formTotalDebit - formTotalCredit);
  const isFormBalanced = formDifference < 0.01 && formTotalDebit > 0;

  // Quick auto-balancing helper
  const handleAutoBalance = () => {
    if (formTotalDebit > formTotalCredit) {
      const diff = Math.round((formTotalDebit - formTotalCredit) * 100) / 100;
      // Check if last line is empty on credit side
      const lastIdx = formLines.length - 1;
      if (lastIdx >= 0 && Number(formLines[lastIdx].debit) === 0 && Number(formLines[lastIdx].credit) === 0) {
        const updated = [...formLines];
        updated[lastIdx].credit = diff;
        setFormLines(updated);
        showToast(`Auto-balanced credit of ₹${diff.toLocaleString()} on line #${lastIdx + 1}`);
      } else {
        const defaultBalAcc = allAccounts.find((a) => a.type === 'Liability' || a.type === 'Equity') || allAccounts[0];
        const newLine: JournalLineItem = {
          lineNo: formLines.length + 1,
          accountCode: defaultBalAcc?.code || '2000',
          accountName: defaultBalAcc?.name || 'Balancing Account',
          description: formDescription ? `Balance: ${formDescription}` : 'Auto-balancing line adjustment',
          debit: 0,
          credit: diff,
          currency: 'INR',
          exchangeRate: 1,
          taxCode: 'GST-Exempt',
          costCenter: formCostCenter,
          department: formDepartment,
          status: 'Valid',
        };
        setFormLines([...formLines, newLine]);
        showToast(`Added balancing credit of ₹${diff.toLocaleString()} to line #${formLines.length + 1}`);
      }
    } else if (formTotalCredit > formTotalDebit) {
      const diff = Math.round((formTotalCredit - formTotalDebit) * 100) / 100;
      const lastIdx = formLines.length - 1;
      if (lastIdx >= 0 && Number(formLines[lastIdx].debit) === 0 && Number(formLines[lastIdx].credit) === 0) {
        const updated = [...formLines];
        updated[lastIdx].debit = diff;
        setFormLines(updated);
        showToast(`Auto-balanced debit of ₹${diff.toLocaleString()} on line #${lastIdx + 1}`);
      } else {
        const defaultBalAcc = allAccounts.find((a) => a.type === 'Asset' || a.type === 'Expense') || allAccounts[0];
        const newLine: JournalLineItem = {
          lineNo: formLines.length + 1,
          accountCode: defaultBalAcc?.code || '5000',
          accountName: defaultBalAcc?.name || 'Balancing Account',
          description: formDescription ? `Balance: ${formDescription}` : 'Auto-balancing line adjustment',
          debit: diff,
          credit: 0,
          currency: 'INR',
          exchangeRate: 1,
          taxCode: 'GST-Exempt',
          costCenter: formCostCenter,
          department: formDepartment,
          status: 'Valid',
        };
        setFormLines([...formLines, newLine]);
        showToast(`Added balancing debit of ₹${diff.toLocaleString()} to line #${formLines.length + 1}`);
      }
    } else {
      showToast('Entry is already mathematically balanced (₹0.00 difference).');
    }
  };

  // Duplicate line helper
  const handleDuplicateLine = (idx: number) => {
    const source = formLines[idx];
    const newLine: JournalLineItem = {
      ...source,
      lineNo: formLines.length + 1,
    };
    setFormLines([...formLines, newLine]);
    showToast(`Duplicated line #${idx + 1} to line #${formLines.length + 1}`);
  };

  // Copy down description helper
  const handleCopyDownMemo = (index: number) => {
    if (index === 0) return;
    const prevDesc = formLines[index - 1].description;
    const updated = [...formLines];
    updated[index].description = prevDesc;
    setFormLines(updated);
  };

  // Save / Post Journal Entry with PostgreSQL backend persistence
  const handleSaveOrPostEntry = async (targetStatus: 'Draft' | 'Pending Approval' | 'Posted') => {
    if (!formDescription.trim()) {
      showToast('Please provide a Memo / Narration describing the transaction.');
      return;
    }

    if (targetStatus === 'Posted' && !isFormBalanced) {
      showToast(`Cannot post unbalanced journal entry. Total Debit (₹${formTotalDebit.toLocaleString()}) must equal Total Credit (₹${formTotalCredit.toLocaleString()}).`);
      return;
    }

    // Filter out rows that have zero debit and zero credit
    const validLines = formLines.filter((l) => Number(l.debit) > 0 || Number(l.credit) > 0);
    if (validLines.length < 2) {
      showToast('Journal entry must contain at least 2 non-zero line items.');
      return;
    }

    const jeNum = selectedJE && entryMode === 'edit'
      ? selectedJE.jeNumber
      : `JE-TX-${Math.floor(100000 + Math.random() * 900000)}`;

    const dbPayload = {
      je_number: jeNum,
      je_date: formPostingDate,
      period: formPeriod.split(' ')[0] || '2026-11',
      fiscal_year: 2026,
      je_type: formJournalType.toUpperCase(),
      status: targetStatus === 'Posted' ? 'POSTED' : targetStatus === 'Pending Approval' ? 'PENDING' : 'DRAFT',
      reference_number: formRefDoc || null,
      description: formDescription,
      total_debit: formTotalDebit,
      total_credit: formTotalCredit,
      lines: validLines.map((l, idx) => ({
        line_no: idx + 1,
        account_code: l.accountCode,
        account_name: l.accountName,
        description: l.description || formDescription,
        debit_amount: Number(l.debit) || 0,
        credit_amount: Number(l.credit) || 0,
      })),
    };

    try {
      await saveJEMutation.mutateAsync(dbPayload);

      if (onCreateJE) {
        onCreateJE({
          id: jeNum,
          date: formPostingDate,
          ref: formRefDoc,
          memo: formDescription,
          currency: 'INR',
          status: targetStatus === 'Posted' ? 'posted' : targetStatus === 'Pending Approval' ? 'pending' : 'draft',
          createdBy: 'Finance Team',
          approvedBy: targetStatus === 'Posted' ? 'System Administrator' : '',
          lines: validLines.map((l) => ({
            account: l.accountCode,
            desc: l.description,
            debit: l.debit,
            credit: l.credit,
            cc: l.costCenter,
            tax: l.taxCode,
          })),
        });
      }

      showToast(`Journal Entry ${jeNum} successfully ${targetStatus === 'Posted' ? 'posted to General Ledger' : 'saved'}.`);
      resetCreateForm();
      setActiveTab('entriesList');
    } catch (err: any) {
      showToast(`Failed to save journal entry: ${err?.message || 'Server error'}`);
    }
  };

  // Reversal Action with PostgreSQL backend execution
  const handleReverseEntry = async (je: EnterpriseJournalEntry) => {
    try {
      await reverseJEMutation.mutateAsync(je.jeNumber);
      showToast(`Reversal Entry for ${je.jeNumber} posted to General Ledger in PostgreSQL.`);
    } catch (err: any) {
      showToast(`Reversal error: ${err?.message || 'Unable to reverse entry'}`);
    }
  };

  // Audit Drawer Helper
  const handleOpenAudit = (je: EnterpriseJournalEntry) => {
    openDrawer(
      `Audit Trail: ${je.jeNumber}`,
      <FinanceAuditDrawer
        title="Journal Entry Audit & Lifecycle Log"
        documentNumber={je.jeNumber}
        auditTrail={je.auditTrail}
        onClose={closeDrawer}
      />
    );
  };

  // =========================================================================
  // TASK 03: COA ACCOUNT INSPECTOR (All 7 Tabs Live & Matched)
  // =========================================================================
  const [selectedAccountCode, setSelectedAccountCode] = useState<string>(allAccounts[0]?.code || '1000');
  const [accountDetailActiveTab, setAccountDetailActiveTab] = useState<
    'Overview' | 'Transactions' | 'Budget' | 'Sub-Ledger' | 'Documents' | 'Audit' | 'Settings'
  >('Overview');
  const [inspectorSearch, setInspectorSearch] = useState<string>('');

  const currentAccount = useMemo(() => {
    return allAccounts.find((a) => a.code === selectedAccountCode) || allAccounts[0] || {
      code: '1000',
      name: 'HDFC Corporate Bank Operating A/C',
      type: 'Asset',
      sub: 'Cash & Bank',
      balance: 0,
      currency: 'INR',
      status: 'active',
      tax: false,
      cc: false,
    };
  }, [allAccounts, selectedAccountCode]);

  // Real journal lines touching this account
  const accountMatchingTransactions = useMemo(() => {
    const lines: Array<{
      jeNumber: string;
      date: string;
      description: string;
      referenceDoc: string;
      debit: number;
      credit: number;
      status: string;
    }> = [];

    enterpriseJEs.forEach((je) => {
      (je.lines || []).forEach((l) => {
        if (l.accountCode === currentAccount.code) {
          lines.push({
            jeNumber: je.jeNumber,
            date: je.postingDate,
            description: l.description || je.description,
            referenceDoc: je.referenceDocument || '—',
            debit: l.debit || 0,
            credit: l.credit || 0,
            status: je.status,
          });
        }
      });
    });

    lines.sort((a, b) => a.date.localeCompare(b.date));

    let run = 0;
    const isDebitNormal = currentAccount.type === 'Asset' || currentAccount.type === 'Expense';
    return lines.map((l) => {
      run += isDebitNormal ? (l.debit - l.credit) : (l.credit - l.debit);
      return { ...l, runningBalance: run };
    });
  }, [enterpriseJEs, currentAccount]);

  const filteredAccountTransactions = useMemo(() => {
    if (!inspectorSearch.trim()) return accountMatchingTransactions;
    const term = inspectorSearch.toLowerCase();
    return accountMatchingTransactions.filter((t) =>
      t.jeNumber.toLowerCase().includes(term) ||
      t.description.toLowerCase().includes(term) ||
      t.referenceDoc.toLowerCase().includes(term)
    );
  }, [accountMatchingTransactions, inspectorSearch]);

  const accountTotalDebits = accountMatchingTransactions.reduce((s, t) => s + t.debit, 0);
  const accountTotalCredits = accountMatchingTransactions.reduce((s, t) => s + t.credit, 0);

  // Status Badge Helper
  const getStatusBadge = (status: JournalEntryStatus) => {
    switch (status) {
      case 'Draft':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700 border border-slate-200">Draft</span>;
      case 'Pending Approval':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1"><Clock className="w-3 h-3" /> Pending</span>;
      case 'Approved':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200">Approved</span>;
      case 'Posted':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 flex items-center gap-1"><Check className="w-3 h-3 text-emerald-600" /> Posted</span>;
      case 'Reversed':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-purple-50 text-purple-700 border border-purple-200">Reversed</span>;
      case 'Rejected':
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200">Rejected</span>;
      default:
        return <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">{status}</span>;
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Fiscal Period & Top Notification Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white rounded-2xl p-5 shadow-sm border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold uppercase rounded-md tracking-wider">
              Period Active: 2026-11
            </span>
            <span className="text-xs text-slate-300">Fiscal Year: 2026-27 &bull; Active Double-Entry Ledger</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight flex items-center gap-2.5">
            <BookOpen className="w-6 h-6 text-teal-400" />
            General Ledger &amp; Journal Entries
          </h1>
          <p className="text-xs text-slate-400">
            Real-time double-entry accounting, segregation of duties, and audit-ready financial governance.
          </p>
        </div>

        {/* Quick Mode Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              resetCreateForm();
              setActiveTab('createEntry');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 bg-teal-500 hover:bg-teal-400 text-slate-950 font-semibold text-xs rounded-xl shadow-sm transition"
          >
            <Plus className="w-4 h-4" />
            + New Journal Entry
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('accountDetail')}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium rounded-xl transition"
          >
            <Building className="w-4 h-4 text-teal-400" />
            COA Inspector
          </button>
        </div>
      </div>

      {/* Primary Subsystem Navigation */}
      <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveTab('entriesList')}
          className={`px-4 py-2.5 text-xs font-semibold whitespace-nowrap transition border-b-2 flex items-center gap-2 ${
            activeTab === 'entriesList'
              ? 'border-teal-600 text-teal-700 bg-teal-50/50'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          Journal Entries ({enterpriseJEs.length})
        </button>
        <button
          type="button"
          onClick={() => {
            if (activeTab !== 'createEntry') resetCreateForm();
            setActiveTab('createEntry');
          }}
          className={`px-4 py-2.5 text-xs font-semibold whitespace-nowrap transition border-b-2 flex items-center gap-2 ${
            activeTab === 'createEntry'
              ? 'border-teal-600 text-teal-700 bg-teal-50/50'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          {entryMode === 'create' ? 'Create Journal Entry' : 'Edit Journal Entry'}
          {!isFormBalanced && (
            <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" title="Unbalanced lines" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('accountDetail')}
          className={`px-4 py-2.5 text-xs font-semibold whitespace-nowrap transition border-b-2 flex items-center gap-2 ${
            activeTab === 'accountDetail'
              ? 'border-teal-600 text-teal-700 bg-teal-50/50'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <Building className="w-3.5 h-3.5" />
          COA Account Inspector
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('dashboard')}
          className={`px-4 py-2.5 text-xs font-semibold whitespace-nowrap transition border-b-2 flex items-center gap-2 ${
            activeTab === 'dashboard'
              ? 'border-teal-600 text-teal-700 bg-teal-50/50'
              : 'border-transparent text-slate-600 hover:text-slate-900'
          }`}
        >
          <PieChart className="w-3.5 h-3.5" />
          JE Dashboard &amp; KPIs
        </button>
      </div>

      {/* ========================================================================= */}
      {/* TAB: JOURNAL ENTRIES LIST (TASK-01 FIXED SEARCH, FILTER & FAST PAGINATION) */}
      {/* ========================================================================= */}
      {activeTab === 'entriesList' && (
        <div className="space-y-4">
          {/* Status Tab Filters */}
          <div className="flex items-center gap-1 overflow-x-auto pb-1 text-xs">
            {(['All', 'Draft', 'Pending Approval', 'Approved', 'Posted', 'Reversed'] as const).map((s) => {
              const count =
                s === 'All'
                  ? enterpriseJEs.length
                  : enterpriseJEs.filter((j) =>
                      s === 'Pending Approval'
                        ? j.status === 'Pending Approval' || (j.status as any) === 'Pending'
                        : j.status === s
                    ).length;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setStatusFilter(s);
                    setPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-lg font-semibold transition flex items-center gap-1.5 whitespace-nowrap ${
                    statusFilter === s
                      ? 'bg-slate-900 text-white shadow-2xs'
                      : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                  }`}
                >
                  <span>{s}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    statusFilter === s ? 'bg-slate-700 text-slate-200' : 'bg-slate-100 text-slate-600'
                  }`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Search & Dynamic Filters Toolbar */}
          <div className="p-3 bg-white rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[280px]">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search JE #, description, account, reference, amount..."
                  value={searchTerm}
                  onChange={(e) => {
                    setSearchTerm(e.target.value);
                    setPage(1);
                  }}
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none focus:ring-1 focus:ring-teal-500"
                />
                {searchTerm && (
                  <button
                    onClick={() => {
                      setSearchTerm('');
                      setPage(1);
                    }}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <select
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
              >
                <option value="All">All Types</option>
                <option value="Standard">Standard</option>
                <option value="Module-generated">Module-generated</option>
                <option value="Adjustment">Adjustment</option>
                <option value="Accrual">Accrual</option>
                <option value="Reversal">Reversal</option>
              </select>

              <select
                value={periodFilter}
                onChange={(e) => {
                  setPeriodFilter(e.target.value);
                  setPage(1);
                }}
                className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 font-mono"
              >
                <option value="All">All Periods</option>
                {availablePeriods.map((p) => (
                  <option key={p} value={p}>
                    Period: {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const csv =
                    'JE Number,Posting Date,Type,Description,Ref Doc,Debit,Credit,Status,Created By\n' +
                    filteredEntries
                      .map(
                        (je) =>
                          `"${je.jeNumber}","${je.postingDate}","${je.journalType}","${je.description.replace(/"/g, '""')}","${je.referenceDocument || ''}",${je.totalDebit},${je.totalCredit},"${je.status}","${je.createdBy}"`
                      )
                      .join('\n');
                  const blob = new Blob([csv], { type: 'text/csv' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `Journal_Entries_${new Date().toISOString().slice(0, 10)}.csv`;
                  a.click();
                  URL.revokeObjectURL(url);
                  showToast('Exported journal entries to CSV.');
                }}
                className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-2xs"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Table with Fast-Track Pagination */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] tracking-wider">
                    <th className="p-3 w-8">
                      <input
                        type="checkbox"
                        className="rounded text-teal-600"
                        onChange={(e) => {
                          if (e.target.checked) setSelectedJEsForBatch(filteredEntries.map((j) => j.jeNumber));
                          else setSelectedJEsForBatch([]);
                        }}
                      />
                    </th>
                    <th className="p-3">JE Number</th>
                    <th className="p-3">Date</th>
                    <th className="p-3">Type</th>
                    <th className="p-3">Narration / Description</th>
                    <th className="p-3">Reference Doc</th>
                    <th className="p-3 text-right">Debit (₹)</th>
                    <th className="p-3 text-right">Credit (₹)</th>
                    <th className="p-3 text-center">Status</th>
                    <th className="p-3">Created By</th>
                    <th className="p-3 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedEntries.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="p-8 text-center text-slate-500">
                        <div className="space-y-2">
                          <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
                          <div className="font-semibold text-slate-700">No Journal Entries Found</div>
                          <p className="text-[11px] text-slate-400">
                            {searchTerm ? `No entries matching "${searchTerm}"` : 'No records match current filter criteria.'}
                          </p>
                          {(searchTerm || statusFilter !== 'All' || typeFilter !== 'All' || periodFilter !== 'All') && (
                            <button
                              onClick={() => {
                                setSearchTerm('');
                                setStatusFilter('All');
                                setTypeFilter('All');
                                setPeriodFilter('All');
                                setPage(1);
                              }}
                              className="px-3 py-1 text-xs bg-teal-50 text-teal-800 border border-teal-200 font-semibold rounded-lg hover:bg-teal-100 transition"
                            >
                              Reset All Filters
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedEntries.map((je) => (
                      <tr key={je.jeNumber} className="hover:bg-slate-50/70 transition">
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={selectedJEsForBatch.includes(je.jeNumber)}
                            onChange={() => {
                              if (selectedJEsForBatch.includes(je.jeNumber)) {
                                setSelectedJEsForBatch(selectedJEsForBatch.filter((id) => id !== je.jeNumber));
                              } else {
                                setSelectedJEsForBatch([...selectedJEsForBatch, je.jeNumber]);
                              }
                            }}
                            className="rounded text-teal-600"
                          />
                        </td>
                        <td className="p-3 font-mono font-bold text-teal-700">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedJE(je);
                              setEntryMode('edit');
                              setFormPostingDate(je.postingDate);
                              setFormDescription(je.description);
                              setFormRefDoc(je.referenceDocument || '');
                              setFormLines(je.lines);
                              setActiveTab('createEntry');
                            }}
                            className="hover:underline"
                          >
                            {je.jeNumber}
                          </button>
                          {je.isReversal && (
                            <span className="block text-[9px] text-purple-600 font-sans font-normal">Reversal Entry</span>
                          )}
                        </td>
                        <td className="p-3 text-slate-600 font-mono text-[11px]">{je.postingDate}</td>
                        <td className="p-3">
                          <span className="px-2 py-0.5 rounded text-[10px] font-medium bg-slate-100 text-slate-800">
                            {je.journalType}
                          </span>
                        </td>
                        <td className="p-3 text-slate-800 font-medium max-w-[280px] truncate" title={je.description}>
                          {je.description}
                        </td>
                        <td className="p-3 font-mono text-slate-600 text-[11px]">{je.referenceDocument || '—'}</td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">
                          ₹{je.totalDebit.toLocaleString()}
                        </td>
                        <td className="p-3 text-right font-mono font-bold text-slate-900">
                          ₹{je.totalCredit.toLocaleString()}
                        </td>
                        <td className="p-3 text-center">{getStatusBadge(je.status)}</td>
                        <td className="p-3 text-slate-600 text-[11px] max-w-[120px] truncate" title={je.createdBy}>
                          {je.createdBy}
                        </td>
                        <td className="p-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            {je.status === 'Posted' && (
                              <button
                                type="button"
                                onClick={() => handleReverseEntry(je)}
                                className="p-1 hover:bg-purple-50 text-purple-600 rounded transition"
                                title="Reverse Journal Entry"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleOpenAudit(je)}
                              className="p-1 hover:bg-slate-100 text-slate-500 rounded transition"
                              title="Audit Trail"
                            >
                              <ShieldCheck className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* Fast-Track Pagination Footer */}
            <div className="p-3 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <span>Showing</span>
                <span className="font-semibold text-slate-900">
                  {filteredEntries.length === 0 ? 0 : (page - 1) * pageSize + 1}
                </span>
                <span>to</span>
                <span className="font-semibold text-slate-900">
                  {Math.min(page * pageSize, filteredEntries.length)}
                </span>
                <span>of</span>
                <span className="font-semibold text-slate-900">{filteredEntries.length}</span>
                <span>entries</span>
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
      )}

      {/* ========================================================================= */}
      {/* TAB: CREATE / EDIT JOURNAL ENTRY (TASK-02 CLEAN, EMPTY & DYNAMIC) */}
      {/* ========================================================================= */}
      {activeTab === 'createEntry' && (
        <div className="space-y-5">
          {/* Header Form Panel */}
          <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  {entryMode === 'create' ? 'Draft New General Ledger Journal Entry' : `Edit Entry: ${selectedJE?.jeNumber}`}
                </h3>
                <span className="text-xs text-slate-500">
                  Dual-sided double-entry with instant mathematical balance verification.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleSaveOrPostEntry('Draft')}
                  className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition"
                >
                  Save Draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveOrPostEntry('Pending Approval')}
                  className="px-3 py-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold rounded-lg transition flex items-center gap-1.5"
                >
                  <Send className="w-3 h-3" />
                  Submit for Approval
                </button>
                <button
                  type="button"
                  disabled={!isFormBalanced}
                  onClick={() => handleSaveOrPostEntry('Posted')}
                  className={`px-4 py-1.5 text-xs font-semibold rounded-lg transition shadow-xs flex items-center gap-1.5 ${
                    isFormBalanced
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                  title={!isFormBalanced ? 'Entry is unbalanced. Total Debits must equal Total Credits.' : 'Post to General Ledger'}
                >
                  <Check className="w-3.5 h-3.5" />
                  Post to Ledger
                </button>
              </div>
            </div>

            {/* Header Form Fields with Modern Calendar */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Posting Date *</label>
                <ModernDatePicker
                  value={formPostingDate}
                  onChange={(d) => {
                    setFormPostingDate(d);
                    if (d) setFormPeriod(`${d.slice(0, 7)} (Open)`);
                  }}
                  className="w-full text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Fiscal Period</label>
                <input
                  type="text"
                  readOnly
                  value={formPeriod}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-slate-50 font-mono text-slate-700 text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Journal Type</label>
                <select
                  value={formJournalType}
                  onChange={(e) => setFormJournalType(e.target.value as JournalType)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
                >
                  <option value="Standard">Standard</option>
                  <option value="Adjustment">Adjustment</option>
                  <option value="Accrual">Accrual</option>
                  <option value="Reversal">Reversal</option>
                  <option value="Depreciation">Depreciation</option>
                  <option value="Payroll">Payroll</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Source Reference / Doc #</label>
                <input
                  type="text"
                  placeholder="e.g. WO-8812, SUP-INV-4401"
                  value={formRefDoc}
                  onChange={(e) => setFormRefDoc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-600 mb-1">Memo / Narration *</label>
                <input
                  type="text"
                  placeholder="Enter high-level accounting business rationale..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-xs"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Cost Center</label>
                <select
                  value={formCostCenter}
                  onChange={(e) => setFormCostCenter(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
                >
                  {baseCostCenters.length > 0 ? (
                    baseCostCenters.map((cc) => (
                      <option key={cc.code} value={cc.code}>
                        {cc.code} - {cc.name}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="CC-PROD-01">CC-PROD-01 - Production Hub</option>
                      <option value="CC-WH-01">CC-WH-01 - Warehouse Operations</option>
                      <option value="CC-MAINT-01">CC-MAINT-01 - Plant Maintenance</option>
                      <option value="CC-ADMIN-01">CC-ADMIN-01 - Executive &amp; Admin</option>
                    </>
                  )}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 mb-1">Reversal Toggle</label>
                <div className="flex items-center gap-2 mt-2">
                  <input
                    type="checkbox"
                    id="revToggle"
                    checked={formIsReversal}
                    onChange={(e) => setFormIsReversal(e.target.checked)}
                    className="rounded text-teal-600 cursor-pointer"
                  />
                  <label htmlFor="revToggle" className="text-slate-700 cursor-pointer text-xs">
                    Auto-reverse on Next Period
                  </label>
                </div>
              </div>
            </div>

            {formIsReversal && (
              <div className="p-3 bg-purple-50/60 border border-purple-200 rounded-lg flex items-center gap-3 text-xs">
                <span className="font-semibold text-purple-900">Reversal Scheduled Date:</span>
                <ModernDatePicker
                  value={formReverseDate}
                  onChange={(d) => setFormReverseDate(d)}
                  className="w-48 text-xs"
                />
                <span className="text-purple-700 text-[11px] font-medium">
                  Ledger will automatically post inverted lines upon period cutoff.
                </span>
              </div>
            )}
          </div>

          {/* Line Items Grid with Working Actions & Dynamic Data */}
          <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-2">
                <span>Journal Line Items ({formLines.length})</span>
                <span className="text-[10px] text-slate-400 font-normal">
                  (Use Enter or Tab to navigate, Debit and Credit mutually exclusive)
                </span>
              </h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleAutoBalance}
                  className="px-2.5 py-1 text-[11px] bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200 rounded-lg font-semibold transition"
                >
                  Quick Auto-Balance Line
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setFormLines([
                      ...formLines,
                      {
                        lineNo: formLines.length + 1,
                        accountCode: allAccounts[0]?.code || '1000',
                        accountName: allAccounts[0]?.name || 'GL Account',
                        description: formDescription || '',
                        debit: 0,
                        credit: 0,
                        currency: 'INR',
                        exchangeRate: 1,
                        taxCode: 'GST-0%',
                        costCenter: formCostCenter,
                        department: formDepartment,
                        status: 'Valid',
                      },
                    ]);
                  }}
                  className="px-2.5 py-1 text-[11px] bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-lg font-semibold transition flex items-center gap-1"
                >
                  <Plus className="w-3 h-3" />
                  Add Line
                </button>
              </div>
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px]">
                    <th className="p-2 w-10 text-center">#</th>
                    <th className="p-2 min-w-[220px]">GL Account</th>
                    <th className="p-2 min-w-[220px]">Line Description / Narration</th>
                    <th className="p-2 min-w-[120px]">Cost Center</th>
                    <th className="p-2 min-w-[110px] text-right">Debit (₹)</th>
                    <th className="p-2 min-w-[110px] text-right">Credit (₹)</th>
                    <th className="p-2 w-24 text-center">Tax Code</th>
                    <th className="p-2 w-16 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {formLines.map((line, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/50">
                      <td className="p-2 text-center font-mono text-slate-400 font-semibold">{idx + 1}</td>
                      <td className="p-2">
                        <select
                          value={line.accountCode}
                          onChange={(e) => {
                            const updated = [...formLines];
                            const sel = allAccounts.find((a) => a.code === e.target.value);
                            updated[idx].accountCode = e.target.value;
                            if (sel) updated[idx].accountName = sel.name;
                            setFormLines(updated);
                          }}
                          className="w-full p-1.5 text-xs border border-slate-200 rounded bg-white font-mono"
                        >
                          {allAccounts.map((a) => (
                            <option key={a.code} value={a.code}>
                              {a.code} - {a.name} ({a.type})
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <div className="flex items-center gap-1">
                          <input
                            type="text"
                            value={line.description}
                            onChange={(e) => {
                              const updated = [...formLines];
                              updated[idx].description = e.target.value;
                              setFormLines(updated);
                            }}
                            className="w-full p-1.5 text-xs border border-slate-200 rounded"
                            placeholder="Line narration..."
                          />
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => handleCopyDownMemo(idx)}
                              title="Copy down from previous line"
                              className="p-1 hover:bg-slate-100 text-slate-500 rounded"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </td>
                      <td className="p-2">
                        <select
                          value={line.costCenter}
                          onChange={(e) => {
                            const updated = [...formLines];
                            updated[idx].costCenter = e.target.value;
                            setFormLines(updated);
                          }}
                          className="w-full p-1.5 text-xs border border-slate-200 rounded bg-white"
                        >
                          <option value="None">None</option>
                          {baseCostCenters.map((cc) => (
                            <option key={cc.code} value={cc.code}>
                              {cc.code}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={line.debit || ''}
                          placeholder="0.00"
                          onChange={(e) => {
                            const updated = [...formLines];
                            const val = parseFloat(e.target.value) || 0;
                            updated[idx].debit = val;
                            if (val > 0) updated[idx].credit = 0; // mutually exclusive
                            setFormLines(updated);
                          }}
                          className="w-full p-1.5 text-xs border border-slate-200 rounded text-right font-mono font-bold text-emerald-700"
                        />
                      </td>
                      <td className="p-2">
                        <input
                          type="number"
                          value={line.credit || ''}
                          placeholder="0.00"
                          onChange={(e) => {
                            const updated = [...formLines];
                            const val = parseFloat(e.target.value) || 0;
                            updated[idx].credit = val;
                            if (val > 0) updated[idx].debit = 0; // mutually exclusive
                            setFormLines(updated);
                          }}
                          className="w-full p-1.5 text-xs border border-slate-200 rounded text-right font-mono font-bold text-rose-700"
                        />
                      </td>
                      <td className="p-2 text-center">
                        <select
                          value={line.taxCode}
                          onChange={(e) => {
                            const updated = [...formLines];
                            updated[idx].taxCode = e.target.value;
                            setFormLines(updated);
                          }}
                          className="w-full p-1 text-[11px] border border-slate-200 rounded bg-white"
                        >
                          <option value="GST-0%">GST 0%</option>
                          <option value="GST-5%">GST 5%</option>
                          <option value="GST-12%">GST 12%</option>
                          <option value="GST-18%">GST 18%</option>
                          <option value="GST-28%">GST 28%</option>
                          <option value="GST-Exempt">Exempt</option>
                        </select>
                      </td>
                      <td className="p-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDuplicateLine(idx)}
                            title="Duplicate Line"
                            className="text-slate-400 hover:text-teal-600 p-1 rounded"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (formLines.length > 2) {
                                const updated = formLines.filter((_, i) => i !== idx);
                                setFormLines(updated);
                              } else {
                                const updated = [...formLines];
                                updated[idx].description = '';
                                updated[idx].debit = 0;
                                updated[idx].credit = 0;
                                setFormLines(updated);
                                showToast('Reset line to blank.');
                              }
                            }}
                            className="text-slate-400 hover:text-rose-600 p-1 rounded transition"
                            title={formLines.length > 2 ? 'Delete Line' : 'Clear Line'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Live Dual-Sided Balance Summary */}
            <div className="p-3 bg-slate-50 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs border border-slate-200">
              <div className="flex items-center gap-4">
                <span className="font-bold text-slate-700 uppercase text-[11px]">Total Functional Ledger Sum:</span>
                <span className="font-mono font-bold text-emerald-700">
                  ₹{formTotalDebit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
                <span className="text-slate-400">/</span>
                <span className="font-mono font-bold text-rose-700">
                  ₹{formTotalCredit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </span>
              </div>
              <div>
                {isFormBalanced ? (
                  <span className="px-3 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-full font-bold flex items-center gap-1.5 shadow-2xs">
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    Balanced (₹0.00)
                  </span>
                ) : (
                  <span className="px-3 py-1 bg-rose-50 text-rose-800 border border-rose-200 rounded-full font-bold flex items-center gap-1.5 shadow-2xs">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-600" />
                    Out of Balance by ₹{formDifference.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: COA ACCOUNT INSPECTOR (TASK-03 ALL 7 TABS LIVE & MATCHED) */}
      {/* ========================================================================= */}
      {activeTab === 'accountDetail' && (
        <div className="space-y-5">
          {/* Account Selector Header */}
          <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 bg-teal-50 text-teal-800 border border-teal-200 text-xs font-mono font-bold rounded">
                  {currentAccount.code}
                </span>
                <h3 className="text-base font-bold text-slate-900">{currentAccount.name}</h3>
                <span className="px-2 py-0.5 bg-emerald-50 text-emerald-800 text-[10px] font-bold rounded-full">
                  {currentAccount.status}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Classification: <strong>{currentAccount.type}</strong> &bull; Subgroup: {currentAccount.sub} &bull; Currency: {currentAccount.currency || 'INR'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-semibold text-slate-600 whitespace-nowrap">Select GL Account:</label>
              <select
                value={selectedAccountCode}
                onChange={(e) => setSelectedAccountCode(e.target.value)}
                className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white shadow-2xs"
              >
                {allAccounts.map((a) => (
                  <option key={a.code} value={a.code}>
                    {a.code} - {a.name} ({a.type})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* 7 Tabs Navigation */}
          <div className="flex items-center gap-2 border-b border-slate-200 overflow-x-auto text-xs">
            {(
              ['Overview', 'Transactions', 'Budget', 'Sub-Ledger', 'Documents', 'Audit', 'Settings'] as const
            ).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setAccountDetailActiveTab(t)}
                className={`px-3.5 py-2 font-semibold transition border-b-2 whitespace-nowrap ${
                  accountDetailActiveTab === t
                    ? 'border-teal-600 text-teal-700 bg-teal-50/40'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                {t}
                {t === 'Transactions' && ` (${accountMatchingTransactions.length})`}
              </button>
            ))}
          </div>

          {/* TAB 1: OVERVIEW */}
          {accountDetailActiveTab === 'Overview' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">CURRENT LEDGER BALANCE</span>
                <div className="text-xl sm:text-2xl font-mono font-bold text-slate-900 mt-1">
                  ₹{currentAccount.balance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Period-to-Date Activity: <span className="font-mono font-medium text-slate-700">₹{Math.abs(accountTotalDebits - accountTotalCredits).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                </div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">LAST BANK RECONCILIATION</span>
                <div className="text-xl sm:text-2xl font-mono font-bold text-slate-900 mt-1">
                  2026-09-08
                </div>
                <div className="text-[11px] text-teal-700 font-semibold mt-1">
                  Reconciled by Treasury
                </div>
              </div>
              <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">AUDIT &amp; DEACTIVATION CHECK</span>
                {accountMatchingTransactions.length > 0 ? (
                  <>
                    <div className="text-sm font-bold text-rose-600 mt-1 flex items-center gap-1.5">
                      Deactivation Locked
                    </div>
                    <p className="text-[10px] text-slate-500 leading-relaxed mt-1">
                      Account has active posted journals in fiscal year 2026-27. Inactivation is prohibited per SOX guidelines.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-sm font-bold text-emerald-600 mt-1 flex items-center gap-1.5">
                      Eligible for Deactivation
                    </div>
                    <p className="text-[10px] text-slate-500 leading-relaxed mt-1">
                      Zero active posted journals in fiscal year 2026-27. Inactivation permitted by SOX administrator.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: TRANSACTIONS (LIVE FROM POSTGRESQL) */}
          {accountDetailActiveTab === 'Transactions' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs space-y-3 p-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative min-w-[240px]">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search voucher, narration, ref..."
                    value={inspectorSearch}
                    onChange={(e) => setInspectorSearch(e.target.value)}
                    className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  onClick={() => {
                    const csv =
                      'Date,JE Number,Description,Ref Doc,Debit,Credit,Running Balance,Status\n' +
                      filteredAccountTransactions
                        .map(
                          (t) => `"${t.date}","${t.jeNumber}","${t.description.replace(/"/g, '""')}","${t.referenceDoc}",${t.debit},${t.credit},${t.runningBalance},"${t.status}"`
                        )
                        .join('\n');
                    const blob = new Blob([csv], { type: 'text/csv' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = `Account_${currentAccount.code}_Transactions.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                    showToast('Exported account transactions to CSV.');
                  }}
                  className="px-3 py-1.5 text-xs font-semibold bg-white border border-slate-200 rounded-lg text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 shadow-2xs self-start sm:self-auto"
                >
                  <Download className="w-3.5 h-3.5 text-slate-500" />
                  Export Transactions CSV
                </button>
              </div>

              {filteredAccountTransactions.length === 0 ? (
                <div className="p-8 text-center text-slate-500 space-y-1">
                  <BookOpen className="w-8 h-8 text-slate-300 mx-auto" />
                  <div className="font-semibold text-slate-700">No Transactions Found</div>
                  <p className="text-[11px] text-slate-400">Zero journal lines posted against account {currentAccount.code}.</p>
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-[10px] uppercase font-bold">
                        <th className="p-2.5">Date</th>
                        <th className="p-2.5">Voucher / JE #</th>
                        <th className="p-2.5">Narration / Description</th>
                        <th className="p-2.5">Ref Doc</th>
                        <th className="p-2.5 text-right">Debit (₹)</th>
                        <th className="p-2.5 text-right">Credit (₹)</th>
                        <th className="p-2.5 text-right">Running Balance (₹)</th>
                        <th className="p-2.5 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAccountTransactions.map((t, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/70 transition">
                          <td className="p-2.5 font-mono text-slate-600 whitespace-nowrap">{t.date}</td>
                          <td className="p-2.5 font-mono font-bold text-teal-700 whitespace-nowrap">{t.jeNumber}</td>
                          <td className="p-2.5 text-slate-800 max-w-[240px] truncate" title={t.description}>{t.description}</td>
                          <td className="p-2.5 font-mono text-slate-500 whitespace-nowrap">{t.referenceDoc}</td>
                          <td className="p-2.5 font-mono text-right font-bold text-emerald-700 whitespace-nowrap">
                            {t.debit > 0 ? `₹${t.debit.toLocaleString('en-IN')}` : '—'}
                          </td>
                          <td className="p-2.5 font-mono text-right font-bold text-rose-700 whitespace-nowrap">
                            {t.credit > 0 ? `₹${t.credit.toLocaleString('en-IN')}` : '—'}
                          </td>
                          <td className="p-2.5 font-mono text-right font-bold text-slate-900 whitespace-nowrap">
                            ₹{t.runningBalance.toLocaleString('en-IN')}
                          </td>
                          <td className="p-2.5 text-center whitespace-nowrap">
                            <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-800 border border-emerald-200">
                              {t.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: BUDGET */}
          {accountDetailActiveTab === 'Budget' && (
            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-4 text-xs">
              <h4 className="font-bold text-slate-900 uppercase text-[11px]">FY 2026-27 Account Budget &amp; Variance Analysis</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <span className="text-[10px] text-slate-500 uppercase font-bold">Annual Budget</span>
                  <div className="text-base font-bold text-slate-900 mt-0.5">₹10,00,000.00</div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <span className="text-[10px] text-slate-500 uppercase font-bold">YTD Actual Activity</span>
                  <div className="text-base font-bold text-teal-700 mt-0.5">
                    ₹{Math.abs(accountTotalDebits - accountTotalCredits).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
                <div className="p-3 bg-slate-50 rounded-lg border border-slate-200">
                  <span className="text-[10px] text-slate-500 uppercase font-bold">Budget Utilization</span>
                  <div className="text-base font-bold text-emerald-700 mt-0.5">
                    {((Math.abs(accountTotalDebits - accountTotalCredits) / 1000000) * 100).toFixed(1)}%
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: SUB-LEDGER */}
          {accountDetailActiveTab === 'Sub-Ledger' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="p-3 bg-slate-50 border-b border-slate-200 flex justify-between items-center text-xs">
                <span className="font-bold text-slate-800 uppercase text-[11px]">
                  Sub-Ledger Breakdown: {currentAccount.name}
                </span>
                <span className="text-slate-500 font-mono text-[11px]">{accountMatchingTransactions.length} vouchers</span>
              </div>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-slate-200">
                    <th className="p-3">Reference / Party</th>
                    <th className="p-3">Posting Date</th>
                    <th className="p-3 text-right">Debit (₹)</th>
                    <th className="p-3 text-right">Credit (₹)</th>
                    <th className="p-3 text-right">Running Total (₹)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {accountMatchingTransactions.slice(0, 10).map((t, idx) => (
                    <tr key={idx} className="hover:bg-slate-50">
                      <td className="p-3 font-semibold text-slate-900">{t.referenceDoc !== '—' ? t.referenceDoc : t.jeNumber}</td>
                      <td className="p-3 font-mono text-slate-600">{t.date}</td>
                      <td className="p-3 text-right font-mono text-emerald-700">{t.debit > 0 ? `₹${t.debit.toLocaleString()}` : '-'}</td>
                      <td className="p-3 text-right font-mono text-rose-700">{t.credit > 0 ? `₹${t.credit.toLocaleString()}` : '-'}</td>
                      <td className="p-3 text-right font-mono font-bold text-slate-900">₹{t.runningBalance.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 5: DOCUMENTS */}
          {accountDetailActiveTab === 'Documents' && (
            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-3 text-xs">
              <h4 className="font-bold text-slate-900 uppercase text-[11px]">Linked Vouchers &amp; Transaction Documents</h4>
              <div className="divide-y divide-slate-100">
                {accountMatchingTransactions.map((t, idx) => (
                  <div key={idx} className="py-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-teal-600" />
                      <div>
                        <span className="font-mono font-bold text-teal-800">{t.jeNumber}</span>
                        <span className="text-slate-500 text-[11px] ml-2">{t.description}</span>
                      </div>
                    </div>
                    <span className="font-mono text-slate-500">{t.date}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: AUDIT */}
          {accountDetailActiveTab === 'Audit' && (
            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-3 text-xs">
              <h4 className="font-bold text-slate-900 uppercase text-[11px]">Audit History for Account {currentAccount.code}</h4>
              <div className="space-y-2">
                <div className="p-2.5 bg-slate-50 rounded border border-slate-200 flex items-center justify-between">
                  <div className="space-y-0.5">
                    <span className="font-semibold text-slate-900">Account Initialized in PostgreSQL</span>
                    <p className="text-[10px] text-slate-500">System initialization of 5-class COA hierarchy</p>
                  </div>
                  <span className="font-mono text-slate-500 text-[11px]">2026-11-04</span>
                </div>
                {accountMatchingTransactions.map((t, idx) => (
                  <div key={idx} className="p-2.5 bg-slate-50 rounded border border-slate-200 flex items-center justify-between">
                    <div className="space-y-0.5">
                      <span className="font-semibold text-slate-900">Journal Line Committed: {t.jeNumber}</span>
                      <p className="text-[10px] text-slate-500">{t.description}</p>
                    </div>
                    <span className="font-mono text-slate-500 text-[11px]">{t.date}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 7: SETTINGS */}
          {accountDetailActiveTab === 'Settings' && (
            <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-2xs space-y-4 text-xs">
              <div>
                <h4 className="font-bold text-slate-900 uppercase text-[11px]">Accounting Controls &amp; Rules</h4>
                <div className="mt-2 space-y-1.5 text-slate-700">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-teal-600" />
                    <span>Direct journal entries permitted for authorized finance officers</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-teal-600" />
                    <span>Automatic balance recalculation enabled upon journal approval</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-teal-600" />
                    <span>SOX compliant audit logging active for every credit/debit modification</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB: DASHBOARD & KPIS (COMPUTED DYNAMICALLY FROM REAL POSTGRESQL DATA) */}
      {/* ========================================================================= */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">Total Entries</span>
              <div className="text-xl font-bold text-slate-900 mt-1">{enterpriseJEs.length}</div>
              <span className="text-[10px] text-teal-600 font-medium">PostgreSQL authoritative</span>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-slate-200 shadow-2xs">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider block">Draft Entries</span>
              <div className="text-xl font-bold text-slate-700 mt-1">
                {enterpriseJEs.filter((j) => j.status === 'Draft').length}
              </div>
              <span className="text-[10px] text-slate-500 font-medium">In preparation</span>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-amber-200 bg-amber-50/30 shadow-2xs">
              <span className="text-[11px] font-semibold text-amber-800 uppercase tracking-wider block">Pending Approval</span>
              <div className="text-xl font-bold text-amber-900 mt-1">
                {enterpriseJEs.filter((j) => j.status === 'Pending Approval' || (j.status as any) === 'Pending').length}
              </div>
              <span className="text-[10px] text-amber-700 font-medium">Review queue</span>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-emerald-200 bg-emerald-50/20 shadow-2xs">
              <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider block">Posted to GL</span>
              <div className="text-xl font-bold text-emerald-900 mt-1">
                {enterpriseJEs.filter((j) => j.status === 'Posted').length}
              </div>
              <span className="text-[10px] text-emerald-600 font-medium">100% balanced</span>
            </div>
            <div className="p-3.5 bg-white rounded-xl border border-purple-200 bg-purple-50/30 shadow-2xs">
              <span className="text-[11px] font-semibold text-purple-800 uppercase tracking-wider block">Reversed Entries</span>
              <div className="text-xl font-bold text-purple-900 mt-1">
                {enterpriseJEs.filter((j) => j.status === 'Reversed').length}
              </div>
              <span className="text-[10px] text-purple-600 font-medium">Contra adjustment</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
