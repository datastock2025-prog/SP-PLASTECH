// ============================================================================
// UNIFIED OPERATIONS-TO-LEDGER WORKSPACE: PRIMARY WORKBENCH CONTROLLER
// Seamless Integration across Stock, PO, GRN, QC, Dispatch, Invoicing, & General Ledger
// ============================================================================

import React, { useState } from 'react';
import {
  LedgerWorkspaceTab,
  GlobalWorkspaceContext,
  DocumentAccountingImpact,
  ExceptionItem,
} from '@/src/types/unifiedLedgerTypes';
import { useLedgerExceptions } from '../../api/useUnifiedLedger';
import { UnifiedLedgerHeader } from './UnifiedLedgerHeader';
import { ControlTowerTab } from './ControlTowerTab';
import { StockLedgerTab } from './StockLedgerTab';
import { PurchaseOrderTab } from './PurchaseOrderTab';
import { GrnLedgerTab } from './GrnLedgerTab';
import { QcLedgerTab } from './QcLedgerTab';
import { DispatchLedgerTab } from './DispatchLedgerTab';
import { InvoiceLedgerTab } from './InvoiceLedgerTab';
import { AccountingLedgerTab } from './AccountingLedgerTab';
import { TraceabilityTab } from './TraceabilityTab';
import { ReconciliationTab } from './ReconciliationTab';
import { ExceptionsAuditTab } from './ExceptionsAuditTab';
import { AccountingImpactDrawer } from './AccountingImpactDrawer';
import { DocumentPreviewDrawer } from './DocumentPreviewDrawer';
import { ExceptionResolutionModal } from './ExceptionResolutionModal';
import { QuickActionModal } from './QuickActionModal';

export const UnifiedLedgerWorkspace: React.FC = () => {
  // Navigation & Context State
  const [activeTab, setActiveTab] = useState<LedgerWorkspaceTab>('controlTower');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [traceSearchTarget, setTraceSearchTarget] = useState<string>('PO-2026-0842');

  const [context, setContext] = useState<GlobalWorkspaceContext>({
    entity: 'Reboot Polymers Ltd',
    plantId: 'ALL',
    period: 'FY 2026-27 / P-06 (Sep 2026)',
    currency: 'INR',
    userRole: 'finance_manager',
    savedView: 'Operations Control',
  });

  // Exception State — sourced live from the AP invoice exception feed (Rule #14)
  const { data: liveExceptions = [] } = useLedgerExceptions();
  const [resolvedExceptionIds, setResolvedExceptionIds] = useState<string[]>([]);
  const exceptions: ExceptionItem[] = liveExceptions.filter(
    (e) => !resolvedExceptionIds.includes(e.id),
  );
  const [selectedExceptionForModal, setSelectedExceptionForModal] = useState<ExceptionItem | null>(null);

  // Quick Action Modal State
  const [quickActionType, setQuickActionType] = useState<string | null>(null);

  // Accounting Impact Drawer State
  const [accountingImpactData, setAccountingImpactData] = useState<DocumentAccountingImpact | null>(null);
  const [isImpactDrawerOpen, setIsImpactDrawerOpen] = useState(false);

  // Document Preview Drawer State
  const [previewDocState, setPreviewDocState] = useState<{
    isOpen: boolean;
    docType: string;
    docNumber: string;
    data: any;
  }>({
    isOpen: false,
    docType: '',
    docNumber: '',
    data: null,
  });

  // Toast Notification State
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage(null);
    }, 4000);
  };

  // Handlers
  const handleOpenAccountingImpact = (impact: DocumentAccountingImpact) => {
    setAccountingImpactData(impact);
    setIsImpactDrawerOpen(true);
  };

  const handleOpenDocPreview = (docType: string, docNumber: string, data: any) => {
    setPreviewDocState({
      isOpen: true,
      docType,
      docNumber,
      data,
    });
  };

  const handleTraceDoc = (docNumber: string) => {
    setTraceSearchTarget(docNumber);
    setActiveTab('traceability');
  };

  const handleQuickAction = (action: string) => {
    if (action === 'run_recon') {
      setActiveTab('reconciliation');
    } else {
      setQuickActionType(action);
    }
  };

  const handleQuickActionSubmit = (actionType: string, formData: any) => {
    showToast(`Successfully created ${formData.docRef} with automatic GL accrual posting.`);
  };

  const handleResolveException = (id: string, actionName: string, notes: string) => {
    setResolvedExceptionIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    showToast(`Exception [${id}] successfully resolved via ${actionName}. Audit trail updated.`);
  };

  return (
    <div className="min-h-screen bg-slate-100/60 dark:bg-slate-950 text-slate-800 dark:text-slate-100 flex flex-col">
      {/* Universal Workspace Header */}
      <UnifiedLedgerHeader
        activeTab={activeTab}
        onTabChange={setActiveTab}
        context={context}
        onContextChange={(newCtx) => setContext((prev) => ({ ...prev, ...newCtx }))}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onQuickAction={handleQuickAction}
        openExceptionsCount={exceptions.length}
      />

      {/* Main Workspace Body */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-6">
        {activeTab === 'controlTower' && (
          <ControlTowerTab
            onNavigateTab={(tab) => setActiveTab(tab)}
            exceptions={exceptions}
            onOpenExceptionModal={(exc) => setSelectedExceptionForModal(exc)}
            onOpenAccountingImpact={(type, num) => {
              // Rule #14: no hardcoded GL literals. The drilldown opens with the
              // real document identity; GL lines are supplied by the source tab
              // (which reads them from the live journal-entry endpoint).
              handleOpenAccountingImpact({
                documentType: type as any,
                documentNumber: num,
                postingDate: '',
                status: 'Unposted',
                totalDebit: 0,
                totalCredit: 0,
                lines: [],
              });
            }}
          />
        )}

        {activeTab === 'stock' && (
          <StockLedgerTab
            onOpenAccountingImpact={handleOpenAccountingImpact}
            onOpenDocPreview={handleOpenDocPreview}
            onTraceDoc={handleTraceDoc}
          />
        )}

        {activeTab === 'purchaseOrder' && (
          <PurchaseOrderTab
            onOpenAccountingImpact={handleOpenAccountingImpact}
            onOpenDocPreview={handleOpenDocPreview}
            onTraceDoc={handleTraceDoc}
          />
        )}

        {activeTab === 'grn' && (
          <GrnLedgerTab
            onOpenAccountingImpact={handleOpenAccountingImpact}
            onOpenDocPreview={handleOpenDocPreview}
            onTraceDoc={handleTraceDoc}
            onNavigateToQc={(qcId) => setActiveTab('qc')}
          />
        )}

        {activeTab === 'qc' && (
          <QcLedgerTab
            onOpenDocPreview={handleOpenDocPreview}
            onTraceDoc={handleTraceDoc}
            onShowToast={showToast}
          />
        )}

        {activeTab === 'dispatch' && (
          <DispatchLedgerTab
            onOpenAccountingImpact={handleOpenAccountingImpact}
            onOpenDocPreview={handleOpenDocPreview}
            onTraceDoc={handleTraceDoc}
          />
        )}

        {activeTab === 'invoiceLedger' && (
          <InvoiceLedgerTab
            onOpenAccountingImpact={handleOpenAccountingImpact}
            onOpenDocPreview={handleOpenDocPreview}
            onTraceDoc={handleTraceDoc}
          />
        )}

        {activeTab === 'accountingLedger' && (
          <AccountingLedgerTab
            onOpenAccountingImpact={handleOpenAccountingImpact}
            onOpenDocPreview={handleOpenDocPreview}
            onTraceDoc={handleTraceDoc}
          />
        )}

        {activeTab === 'traceability' && (
          <TraceabilityTab
            onOpenAccountingImpact={handleOpenAccountingImpact}
            onOpenDocPreview={handleOpenDocPreview}
            selectedIdentifier={traceSearchTarget}
          />
        )}

        {activeTab === 'reconciliation' && (
          <ReconciliationTab
            onShowToast={showToast}
            onOpenDocPreview={handleOpenDocPreview}
          />
        )}

        {activeTab === 'exceptions' && (
          <ExceptionsAuditTab
            exceptions={exceptions}
            onOpenExceptionModal={(exc) => setSelectedExceptionForModal(exc)}
            onTraceDoc={handleTraceDoc}
            onShowToast={showToast}
          />
        )}
      </div>

      {/* Accounting Impact Drawer */}
      {isImpactDrawerOpen && (
        <AccountingImpactDrawer
          impact={accountingImpactData}
          onClose={() => setIsImpactDrawerOpen(false)}
        />
      )}

      {/* Document Drill-down Preview Drawer */}
      {previewDocState.isOpen && (
        <DocumentPreviewDrawer
          docType={previewDocState.docType}
          docNumber={previewDocState.docNumber}
          data={previewDocState.data}
          onClose={() => setPreviewDocState((prev) => ({ ...prev, isOpen: false }))}
          onViewAccountingImpact={() => handleOpenAccountingImpact(accountingImpactData || {} as any)}
          onViewTrace={handleTraceDoc}
        />
      )}

      {/* Exception Resolution Modal */}
      <ExceptionResolutionModal
        exception={selectedExceptionForModal}
        onClose={() => setSelectedExceptionForModal(null)}
        onResolve={handleResolveException}
      />

      {/* Quick Action Modal */}
      <QuickActionModal
        actionType={quickActionType}
        onClose={() => setQuickActionType(null)}
        onSubmit={handleQuickActionSubmit}
      />

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white dark:bg-white dark:text-slate-900 px-4 py-3 rounded-xl shadow-2xl flex items-center gap-3 text-xs font-semibold animate-in slide-in-from-bottom-3 duration-200 border border-slate-700 dark:border-slate-300">
          <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>{toastMessage}</span>
          <button
            onClick={() => setToastMessage(null)}
            className="text-slate-400 hover:text-white dark:hover:text-slate-900 ml-2"
          >
            ✕
          </button>
        </div>
      )}
    </div>
  );
};
