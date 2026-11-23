import React from 'react';
import {
  Account,
  JournalEntry,
  CostCenter,
  CustomerInvoice,
  SupplierInvoice,
  FixedAsset,
  Customer,
  Supplier,
  PurchaseOrder,
  ProductionVariance,
} from '@/src/types';
const FinanceDashboardView = React.lazy(() => import('../components/FinanceDashboardView').then((m) => ({ default: m.FinanceDashboardView })));
const ChartOfAccountsView = React.lazy(() => import('../components/ChartOfAccountsView').then((m) => ({ default: m.ChartOfAccountsView })));
const JournalEntriesView = React.lazy(() => import('../components/JournalEntriesView').then((m) => ({ default: m.JournalEntriesView })));
const AccountsPayableDashView = React.lazy(() => import('../components/AccountsPayableDashView').then((m) => ({ default: m.AccountsPayableDashView })));
const AccountsReceivableDashView = React.lazy(() => import('../components/AccountsReceivableDashView').then((m) => ({ default: m.AccountsReceivableDashView })));
const CustomerInvoicesView = React.lazy(() => import('../components/CustomerInvoicesView').then((m) => ({ default: m.CustomerInvoicesView })));
const CostCentersView = React.lazy(() => import('../components/CostCentersView').then((m) => ({ default: m.CostCentersView })));
const ProductCostingView = React.lazy(() => import('../components/ProductCostingView').then((m) => ({ default: m.ProductCostingView })));
const ProductionVarianceView = React.lazy(() => import('../components/ProductionVarianceView').then((m) => ({ default: m.ProductionVarianceView })));
const PeriodCloseView = React.lazy(() => import('../components/PeriodCloseView').then((m) => ({ default: m.PeriodCloseView })));
const FixedAssetsView = React.lazy(() => import('../components/FixedAssetsView').then((m) => ({ default: m.FixedAssetsView })));
const UnifiedLedgerWorkspace = React.lazy(() => import('../components/ledger/UnifiedLedgerWorkspace').then((m) => ({ default: m.UnifiedLedgerWorkspace })));
const FinanceReportsHubView = React.lazy(() => import('../components/FinanceReportsHubView').then((m) => ({ default: m.FinanceReportsHubView })));
import { useAccounts, useJournalEntries } from '../api/useFinance';

interface FinanceProps {
  view: string;
  accounts: Account[];
  journalEntries: JournalEntry[];
  costCenters: CostCenter[];
  invoices?: any[];
  supplierInvoices?: SupplierInvoice[];
  fixedAssets?: FixedAsset[];
  customers?: Customer[];
  suppliers?: Supplier[];
  purchaseOrders?: PurchaseOrder[];
  variances?: ProductionVariance[];
  selectedId?: string;
  onNavigate: (view: string, param?: any) => void;
  onUpdateAccount: (acc: Account) => void;
  onCreateAccount?: (acc: Account) => void;
  onCreateJE: (je: JournalEntry) => void;
  openDrawer: (title: string, content: React.ReactNode, footer?: React.ReactNode) => void;
  closeDrawer: () => void;
  openConfirm: (title: string, message: string, onConfirm: () => void) => void;
  showToast: (msg: string) => void;
}

export const FinanceViews: React.FC<FinanceProps> = ({
  view,
  accounts,
  journalEntries,
  costCenters,
  invoices = [],
  supplierInvoices,
  fixedAssets,
  customers = [],
  suppliers = [],
  purchaseOrders = [],
  variances,
  selectedId,
  onNavigate,
  onUpdateAccount,
  onCreateAccount,
  onCreateJE,
  openDrawer,
  closeDrawer,
  openConfirm,
  showToast,
}) => {
  // TanStack Query SSOT (Rule 1 & Rule 3)
  const { data: queryAccounts } = useAccounts();
  const { data: queryJournalEntries } = useJournalEntries();

  const effectiveAccounts = (queryAccounts && queryAccounts.length > 0 ? queryAccounts : accounts) || [];
  const effectiveJournalEntries = (queryJournalEntries && queryJournalEntries.length > 0 ? queryJournalEntries : journalEntries) || [];

  switch (view) {
    case 'financeReportsHub':
    case 'finReports':
    case 'financialStatements':
      return <FinanceReportsHubView onNavigate={onNavigate} />;

    case 'financeDash':
      return (
        <FinanceDashboardView
          accounts={effectiveAccounts}
          journalEntries={effectiveJournalEntries}
          costCenters={costCenters}
          invoices={invoices as any}
          supplierInvoices={supplierInvoices}
          customers={customers}
          onNavigate={onNavigate}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'coaList':
      return (
        <ChartOfAccountsView
          accounts={effectiveAccounts}
          journalEntries={effectiveJournalEntries}
          onUpdateAccount={onUpdateAccount}
          onCreateAccount={onCreateAccount}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'jeList':
    case 'jeDetail':
    case 'jeCreate':
      return (
        <JournalEntriesView
          journalEntries={effectiveJournalEntries}
          accounts={effectiveAccounts}
          costCenters={costCenters}
          onCreateJE={onCreateJE}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'apDash':
    case 'apMatch':
    case 'paymentRun':
      return (
        <AccountsPayableDashView
          supplierInvoices={supplierInvoices}
          suppliers={suppliers}
          purchaseOrders={purchaseOrders}
          onCreateJE={onCreateJE}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'arDash':
    case 'arCollections':
      return (
        <AccountsReceivableDashView
          invoices={invoices as any}
          customers={customers}
          onCreateJE={onCreateJE}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'invoiceList':
    case 'invoiceDetail':
      return (
        <CustomerInvoicesView
          invoices={invoices as any}
          customers={customers}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'costCenterList':
    case 'costCenterDetail':
    case 'budgetList':
    case 'costCenters':
      return (
        <CostCentersView
          costCenters={costCenters}
          accounts={effectiveAccounts}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'productCosting':
      return (
        <ProductCostingView
          onNavigate={onNavigate}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'varianceAnalysis':
      return (
        <ProductionVarianceView
          variances={variances}
          onCreateJE={onCreateJE}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'periodClose':
      return (
        <PeriodCloseView
          accounts={accounts}
          journalEntries={journalEntries}
          onCreateJE={onCreateJE}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'assetList':
    case 'assetDetail':
    case 'assetRegister':
    case 'fixedAssets':
      return (
        <FixedAssetsView
          fixedAssets={fixedAssets}
          onCreateJE={onCreateJE}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );

    case 'unifiedLedger':
    case 'operationsLedger':
    case 'ledgerWorkspace':
    case 'controlTower':
      return <UnifiedLedgerWorkspace />;

    default:
      return (
        <FinanceDashboardView
          accounts={accounts}
          journalEntries={journalEntries}
          costCenters={costCenters}
          invoices={invoices as any}
          supplierInvoices={supplierInvoices}
          customers={customers}
          onNavigate={onNavigate}
          openDrawer={openDrawer}
          closeDrawer={closeDrawer}
          showToast={showToast}
        />
      );
  }
};
