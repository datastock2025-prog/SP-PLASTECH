import { useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/queryKeys';
import { broadcastLocalMutation } from '@/src/services/realtime/realtimeService';
import { api } from '@/src/shared/api/http';
import { Account, JournalEntry } from '@/src/types';

export function useAccounts(filter?: any) {
  const page = Number(filter?.page || 1);
  const limit = Math.min(100, Number(filter?.limit || 100));
  const search = String(filter?.search || '').trim();

  return useQuery<Account[]>({
    queryKey: ['finance', 'accounts', page, limit, search],
    queryFn: async () => {
      const res = await api.get<any>('/gl-accounts', {
        params: { limit, page, search: search || undefined, sortBy: 'account_code', sortOrder: 'asc', includeTotal: true },
      });
      const rows = res?.data?.data || res?.data;
      if (Array.isArray(rows) && rows.length > 0) {
        return rows.map((r: any) => {
          const rawType = String(r.account_type || r.type || 'Asset');
          const normalizedType = rawType.charAt(0).toUpperCase() + rawType.slice(1).toLowerCase();
          return {
            code: r.account_code || r.code,
            name: r.account_name || r.name,
            type: (normalizedType === 'Expense' || normalizedType === 'Asset' || normalizedType === 'Liability' || normalizedType === 'Equity' || normalizedType === 'Revenue' ? normalizedType : 'Asset') as any,
            sub: r.account_group || r.sub || 'General',
            parent: r.parent_account_id || r.parent || null,
            balance: Number(r.current_balance || r.balance || 0),
            currency: r.currency || 'INR',
            tax: Boolean(r.tax),
            cc: Boolean(r.cc),
            status: r.is_active === false ? 'inactive' : 'active',
          };
        });
      }
      return [];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

export function useSaveAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (acc: any) => {
      const payload: Record<string, any> = {
        account_code: acc.code || acc.account_code,
        account_name: acc.name || acc.account_name,
        account_type: acc.type || acc.account_type || 'Expense',
        account_group: acc.sub || acc.account_group || 'General',
        parent_account_id: acc.parent || acc.parent_account_id || null,
        currency: acc.currency || 'INR',
        opening_balance: String(acc.opening_balance || acc.balance || 0),
        current_balance: String(acc.current_balance || acc.balance || 0),
        is_active: acc.status !== 'inactive',
      };
      if (acc.id) {
        try {
          const res = await api.patch<any>(`/gl-accounts/${encodeURIComponent(acc.id)}`, payload);
          if (res?.data) return res.data.data || res.data;
        } catch {}
      }
      try {
        const res = await api.post<any>('/gl-accounts', payload);
        if (res?.data) return res.data.data || res.data;
      } catch (err: any) {
        if (acc.code) {
          const res = await api.patch<any>(`/gl-accounts/${encodeURIComponent(acc.code)}`, payload);
          if (res?.data) return res.data.data || res.data;
        }
        throw err;
      }
      return acc;
    },
    onSuccess: (savedAcc) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.finance.accounts() });
      broadcastLocalMutation('ACCOUNTS', 'UPDATE', savedAcc);
    },
  });
}

export function useJournalEntries(filter?: any) {
  const page = Number(filter?.page || 1);
  const limit = Math.min(100, Number(filter?.limit || 100));
  const status = String(filter?.status || 'ALL');

  return useQuery<JournalEntry[]>({
    queryKey: ['finance', 'journalEntries', page, limit, status],
    queryFn: async () => {
      const res = await api.get<any>('/bff/finance/ledger-workspace', {
        params: { page, limit, status: status !== 'ALL' ? status : undefined },
      });
      const bffData = res?.data?.rows ? res.data : res?.data?.data ?? res?.data ?? {};
      const rows = Array.isArray(bffData?.rows)
        ? bffData.rows
        : Array.isArray(res?.data?.data)
          ? res.data.data
          : [];
      return rows;
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

export function useSaveJournalEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (je: any) => {
      const payload: Record<string, any> = {
        je_number: je.je_number || je.jeNumber || `JE-${Date.now()}`,
        je_date: je.je_date || je.postingDate || new Date().toISOString(),
        period: je.period || '2026-11',
        fiscal_year: je.fiscal_year || 2026,
        je_type: je.je_type || je.journalType || 'MANUAL',
        status: je.status || 'DRAFT',
        reference_type: je.reference_type || (je.referenceDocument ? 'MANUAL_REF' : null),
        reference_number: je.reference_number || je.referenceDocument || null,
        description: je.description || 'General Journal Entry',
        total_debit: String(je.total_debit ?? je.totalDebit ?? 0),
        total_credit: String(je.total_credit ?? je.totalCredit ?? 0),
        lines: Array.isArray(je.lines) ? je.lines.map((l: any, idx: number) => ({
          line_no: l.line_no || l.lineNo || idx + 1,
          account_id: l.account_id || l.accountId || undefined,
          account_code: l.account_code || l.accountCode,
          account_name: l.account_name || l.accountName,
          description: l.description || je.description,
          debit_amount: Number(l.debit_amount ?? l.debit ?? 0),
          credit_amount: Number(l.credit_amount ?? l.credit ?? 0),
        })) : [],
      };

      if (je.id && !je.id.startsWith('JE-')) {
        try {
          const res = await api.patch<any>(`/journal-entries/${encodeURIComponent(je.id)}`, payload);
          if (res?.data) return res.data.data || res.data;
        } catch {}
      }
      const res = await api.post<any>('/journal-entries', payload);
      return res?.data?.data || res?.data || je;
    },
    onSuccess: (savedJE) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.finance.journalEntries() });
      queryClient.invalidateQueries({ queryKey: queryKeys.finance.accounts() });
      broadcastLocalMutation('JOURNAL_ENTRIES', 'UPDATE', savedJE);
    },
  });
}

export function usePostJournalEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post<any>(`/journal-entries/${encodeURIComponent(id)}/post`);
      return res?.data?.data || res?.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.finance.journalEntries() });
      queryClient.invalidateQueries({ queryKey: queryKeys.finance.accounts() });
      broadcastLocalMutation('JOURNAL_ENTRIES', 'POST', data);
    },
  });
}

export function useReverseJournalEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.post<any>(`/journal-entries/${encodeURIComponent(id)}/reverse`);
      return res?.data?.data || res?.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.finance.journalEntries() });
      queryClient.invalidateQueries({ queryKey: queryKeys.finance.accounts() });
      broadcastLocalMutation('JOURNAL_ENTRIES', 'REVERSE', data);
    },
  });
}

export function useApInvoices(filter?: any) {
  return useQuery<any[]>({
    queryKey: ['finance', 'ap-invoices', filter],
    queryFn: async () => {
      try {
        const res = await api.get<any>('/ap-invoices', {
          params: { limit: filter?.limit ?? 100, sortBy: 'created_at', sortOrder: 'desc', includeTotal: true, ...filter },
        });
        const rows = res?.data?.data || res?.data;
        if (Array.isArray(rows)) return rows;
      } catch {}
      return [];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// ---------------------------------------------------------------------------
// Accounts Receivable — real API rows (single source of truth).
// Reads /ar-invoices (ar_invoices table) and maps each row into the
// EnterpriseCustomerInvoice shape the AR workbench renders.
// ---------------------------------------------------------------------------
function agingBucketFor(days: number): 'Current' | '1-30' | '31-60' | '61-90' | '90+' {
  if (days <= 0) return 'Current';
  if (days <= 30) return '1-30';
  if (days <= 60) return '31-60';
  if (days <= 90) return '61-90';
  return '90+';
}

export function useArInvoices(filter?: any) {
  return useQuery<any[]>({
    queryKey: ['finance', 'ar-invoices', filter],
    queryFn: async () => {
      try {
        const res = await api.get<any>('/ar-invoices', {
          params: { limit: filter?.limit ?? 100, sortBy: 'invoice_date', sortOrder: 'desc', includeTotal: true, ...filter },
        });
        const rows = res?.data?.data || res?.data;
        if (Array.isArray(rows)) {
          const today = Date.now();
          return rows.map((r: any) => {
            const due = r.due_date ? new Date(r.due_date).getTime() : null;
            const agingDays = due ? Math.max(0, Math.floor((today - due) / 86400000)) : 0;
            const total = Number(r.total_amount || 0);
            const paid = Number(r.paid_amount || 0);
            const balance = Number(r.balance_amount ?? (total - paid));
            return {
              invoiceNumber: r.invoice_number || r.invoiceNumber || '',
              customer: r.customer_id || r.customerId || '',
              customerName: r.customer_name || r.customerName || '',
              invoiceDate: r.invoice_date || r.invoiceDate || '',
              dueDate: r.due_date || r.dueDate || '',
              currency: 'INR',
              paymentTerms: r.payment_terms || r.paymentTerms || 'Net 30 Days',
              salesOrderRef: r.so_id || r.soId || undefined,
              deliveryNoteRef: r.dispatch_id || r.dispatchId || undefined,
              invoiceAmount: total,
              advanceApplied: 0,
              paidAmount: paid,
              balanceDue: balance,
              agingDays,
              agingBucket: agingBucketFor(agingDays),
              collectionStatus: balance <= 0 ? 'Normal' : agingDays > 0 ? 'Follow-up Required' : 'Normal',
              disputeStatus: 'None',
              status: r.status || 'POSTED',
              collectionAgent: '',
              auditTrail: [],
            };
          });
        }
      } catch {}
      return [];
    },
    staleTime: 1000 * 30,
    refetchOnWindowFocus: false,
  });
}

// Customer collection profiles derived from the real AR invoice rows.
export function useCustomerCollectionProfiles(filter?: any) {
  const { data: invoices = [], isLoading } = useArInvoices(filter);
  const profiles = useMemo(() => {
    const byCustomer = new Map<string, any>();
    for (const inv of invoices) {
      const key = inv.customer || inv.customerName;
      if (!key) continue;
      const existing = byCustomer.get(key) || {
        customerCode: inv.customer || '',
        customerName: inv.customerName || '',
        totalOutstanding: 0,
        overdueAmount: 0,
        agingBucket: 'Current' as const,
        creditLimit: 0,
        creditLimitUsed: 0,
        creditLimitPct: 0,
        advanceAvailable: 0,
        lastContactDate: '',
        riskRating: 'Low' as const,
        contactPerson: '',
        contactEmail: '',
        contactPhone: '',
        openInvoicesCount: 0,
        unappliedReceiptsCount: 0,
        activeDisputesCount: 0,
        nextAction: '',
        collectionNotes: [] as string[],
        communicationHistory: [] as any[],
      };
      existing.totalOutstanding += Number(inv.balanceDue || 0);
      if (inv.agingDays > 0) existing.overdueAmount += Number(inv.balanceDue || 0);
      existing.openInvoicesCount += 1;
      byCustomer.set(key, existing);
    }
    return Array.from(byCustomer.values());
  }, [invoices]);
  return { data: profiles, isLoading };
}

export function useFinance() {
  const { data: accounts = [], isLoading: isLoadingAccounts } = useAccounts();
  const { data: journalEntries = [], isLoading: isLoadingEntries } = useJournalEntries();

  return {
    accounts,
    journalEntries,
    isLoading: isLoadingAccounts || isLoadingEntries,
  };
}
