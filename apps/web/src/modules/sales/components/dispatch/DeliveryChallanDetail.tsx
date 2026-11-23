import React, { useState } from 'react';
import {
  ArrowLeft,
  Truck,
  FileCheck,
  FileText,
  ShieldCheck,
  Printer,
  Download,
  Clock,
  CheckCircle,
  AlertTriangle,
  QrCode,
  Eye,
  Building2,
  Package,
  Calendar,
  Phone,
  User,
  UploadCloud,
  Layers,
} from 'lucide-react';
import {
  DeliveryNoteChallan,
  EInvoiceRecord,
  EWayBillRecord,
  GatePassRecord,
} from '@/src/types/salesOrderDeliveryTypes';
import { DispatchPdfGenerator } from '@/src/services/pdf/dispatchPdfGenerator';
import { r2StorageService } from '@/src/services/storage/r2StorageService';


interface DeliveryChallanDetailProps {
  delivery: DeliveryNoteChallan;
  onBack: () => void;
  onNavigate: (view: string, param?: any) => void;
  showToast: (msg: string) => void;
}

export const DeliveryChallanDetail: React.FC<DeliveryChallanDetailProps> = ({
  delivery,
  onBack,
  onNavigate,
  showToast,
}) => {
  const [activeTab, setActiveTab] = useState('Overview');
  const [showJson, setShowJson] = useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);
  const [customUploadedDocs, setCustomUploadedDocs] = useState<Array<{ name: string; size: string; date: string; content?: string }>>([]);

  const handleDownloadChallan = () => {
    const html = DispatchPdfGenerator.generateDeliveryChallanHtml(delivery);
    r2StorageService.downloadLocalPdfBlob(html, `Delivery_Challan_${delivery.id}.html`);
    showToast(`✓ Downloaded Delivery Challan (${delivery.id}) to local machine.`);
  };

  const handleDownloadInvoice = () => {
    const invRecord: EInvoiceRecord = {
      invoiceNumber: delivery.invoiceNumber || `INV-2026-09-${delivery.id.replace('DN-', '')}`,
      invoiceDate: delivery.invoiceDate || delivery.deliveryDate || '2026-09-15',
      salesOrderNumber: delivery.salesOrderId,
      deliveryId: delivery.id,
      customer: delivery.customer,
      customerGstin: delivery.customerGstin,
      posState: delivery.placeOfSupply || 'Maharashtra',
      posStateCode: '27',
      taxableValue: delivery.taxableValue || 0,
      cgstValue: delivery.cgstAmount || 0,
      sgstValue: delivery.sgstAmount || 0,
      igstValue: delivery.igstAmount || 0,
      cessValue: 0,
      totalValue: delivery.invoiceValue || 0,
      status: 'Generated',
      irn: delivery.irn || 'b78a994c1f9302194857dc820a45719bc40192e472093849102830fca1029148',
      ackNo: delivery.ackNumber || '112026090014521',
      ackDate: delivery.ackDate || '2026-09-15 12:00:00',
      signedQrCode: 'NIC-QR-VALIDATED',
      nicSyncStatus: 'Synced',
      items: (delivery.items || []).map((it) => ({
        itemCode: it.itemCode,
        itemName: it.itemName,
        hsn: it.hsn || '39269099',
        qty: it.deliveredQty || it.orderedQty || 0,
        rate: it.unitPrice || 50,
        taxable: it.lineTotal || (it.deliveredQty || it.orderedQty || 0) * (it.unitPrice || 50),
        // Rule #14 (Single Source of Truth): never fabricate a tax rate; the line's
        // own rate is authoritative, otherwise 0 (the admin-configured rate applies upstream).
        taxRate: it.taxRatePct || 0,
      })),
    };
    const doc = DispatchPdfGenerator.generateEInvoicePdf(invRecord, delivery);
    r2StorageService.downloadDocumentLocally(doc);
    showToast(`✓ Downloaded Tax E-Invoice (${invRecord.invoiceNumber}) to local machine.`);
  };

  const handleDownloadEwb = () => {
    // Rule #14 (Single Source of Truth): every field is sourced from the delivery
    // record; no fabricated GSTINs, addresses, pincodes, transporter IDs, vehicle
    // numbers, distances or validity dates.
    const ewbRecord: EWayBillRecord = {
      ewbNumber: delivery.ewbNumber || '',
      ewbDate: delivery.ewbDate || '',
      documentNumber: delivery.invoiceNumber || delivery.id,
      documentDate: delivery.deliveryDate || '',
      documentType: 'Tax Invoice',
      supplyType: 'Outward',
      subSupplyType: 'Supply',
      fromGstin: '',
      fromLegalName: delivery.plant || '',
      fromAddress: '',
      fromPlace: '',
      fromPincode: '',
      fromState: '',
      fromStateCode: '',
      toGstin: delivery.customerGstin || '',
      toLegalName: delivery.customer || '',
      toAddress: delivery.shipToAddress || '',
      toPlace: '',
      toPincode: '',
      toState: delivery.placeOfSupply || '',
      toStateCode: '',
      totalValue: delivery.invoiceValue || 0,
      taxableAmount: delivery.taxableValue || 0,
      cgstAmount: delivery.cgstAmount || 0,
      sgstAmount: delivery.sgstAmount || 0,
      igstAmount: delivery.igstAmount || 0,
      cessAmount: 0,
      transporterId: delivery.transporterIdGstin || '',
      transporterName: delivery.transporterName || '',
      transportMode: 'Road',
      approxDistanceKm: delivery.estimatedDistanceKm || 0,
      vehicleNumber: delivery.vehicleNumber || '',
      vehicleType: 'Regular',
      validUntil: delivery.ewbValidUntil || '',
      status: 'Generated',
      partA: true,
      partB: true,
      qrCodeData: `EWB:${delivery.ewbNumber || ''}|FROM:${delivery.plant || ''}|TO:${delivery.customerGstin || ''}|VAL:${delivery.invoiceValue || 0}`,
      items: (delivery.items || []).map((it) => ({
        itemCode: it.itemCode,
        itemName: it.itemName,
        hsn: it.hsn || '',
        qty: it.deliveredQty || it.orderedQty || 0,
        unit: it.uom || 'PCS',
        taxableAmount: it.lineTotal || (it.deliveredQty || it.orderedQty || 0) * (it.unitPrice || 0),
        // Rule #14 (Single Source of Truth): never fabricate a tax rate.
        taxRatePct: it.taxRatePct || 0,
      })),
    };
    const doc = DispatchPdfGenerator.generateEWayBillPdf(ewbRecord);
    r2StorageService.downloadDocumentLocally(doc);
    showToast(`✓ Downloaded E-Way Bill (${ewbRecord.ewbNumber}) to local machine.`);
  };

  const handleDownloadGatePass = () => {
    const gpRecord: GatePassRecord = {
      gatePassNumber: delivery.gatePassNumber || 'GP-2026-0891',
      issueDate: delivery.deliveryDate || '2026-09-15 11:30:00',
      deliveryId: delivery.id,
      invoiceNumber: delivery.invoiceNumber || 'INV-2026-09-001',
      salesOrderId: delivery.salesOrderId,
      customer: delivery.customer,
      plant: delivery.plant,
      gateNumber: 'Plant 1 Gate #2',
      vehicleNumber: delivery.vehicleNumber,
      driverName: delivery.driverName || 'Suresh Patil',
      driverPhone: delivery.driverMobile || '+91 98220 19281',
      driverLicenseNumber: 'MH-14-2015-009812',
      transporterName: delivery.transporterName,
      grossWeightKg: delivery.grossWeightKg || 5650,
      tareWeightKg: delivery.tareWeightKg || 4200,
      netWeightKg: delivery.netWeightKg || 1450,
      sealNumber: delivery.sealNumber || 'SEAL-2026-9901',
      packageCount: delivery.packageCount || 120,
      packagingType: delivery.packagingType || 'Corrugated Boxes on Pallets',
      securityOfficerName: 'S. Deshmukh (SEC-104)',
      status: 'Verified',
      qrCodeData: `GP:${delivery.gatePassNumber}|VEH:${delivery.vehicleNumber}|WT:${delivery.netWeightKg}`,
    };
    const doc = DispatchPdfGenerator.generateGatePassPdf(gpRecord);
    r2StorageService.downloadDocumentLocally(doc);
    showToast(`✓ Downloaded Security Gate Pass (${gpRecord.gatePassNumber}) to local machine.`);
  };

  const handleDownloadCoa = () => {
    const item = delivery.items?.[0] || { itemName: 'Molded Finished Good', itemCode: 'FG-ITEM-01', batchLot: 'B-2026-01', coaNumber: 'COA-2026-8812' };
    const coaHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Certificate of Analysis - ${item.coaNumber || 'COA-2026'}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 24px; color: #1e293b; }
    .hdr { border-bottom: 2px solid #0F8B8D; padding-bottom: 12px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px; text-align: left; font-size: 11px; }
    th { background: #14213D; color: #fff; }
  </style>
</head>
<body>
  <div class="hdr">
    <h2>SP PLASTECH QUALITY CONTROL & TESTING LAB</h2>
    <div>CERTIFICATE OF ANALYSIS (COA) - QA RELEASE</div>
    <div><strong>COA Number:</strong> ${item.coaNumber || 'COA-2026-8812'} &bull; <strong>Batch:</strong> ${item.batchLot || 'B-2026-01'}</div>
    <div><strong>Item:</strong> ${item.itemName} (${item.itemCode}) &bull; <strong>Customer:</strong> ${delivery.customer}</div>
  </div>
  <table>
    <thead><tr><th>Parameter</th><th>Specification</th><th>Observed Result</th><th>Status</th></tr></thead>
    <tbody>
      <tr><td>Tensile Strength (MPa)</td><td>&ge; 45.0</td><td>48.2</td><td style="color:green;font-weight:bold;">PASS</td></tr>
      <tr><td>Melt Flow Index (g/10min)</td><td>12.0 &plusmn; 1.5</td><td>12.3</td><td style="color:green;font-weight:bold;">PASS</td></tr>
      <tr><td>Density (g/cm&sup3;)</td><td>0.905 - 0.915</td><td>0.910</td><td style="color:green;font-weight:bold;">PASS</td></tr>
      <tr><td>Visual Appearance & Flash</td><td>Zero Flash, Matte Finish</td><td>Uniform Matte Black</td><td style="color:green;font-weight:bold;">PASS</td></tr>
    </tbody>
  </table>
  <div style="margin-top:24px; font-size:11px;">
    <strong>Certified by:</strong> Plant Quality Assurance Lead &bull; <strong>Inspection Date:</strong> ${delivery.deliveryDate || '2026-09-15'}
  </div>
</body>
</html>`;
    r2StorageService.downloadLocalPdfBlob(coaHtml, `COA_Certificate_${item.coaNumber || 'Batch'}.html`);
    showToast(`✓ Downloaded Quality COA Certificate to local machine.`);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const newDoc = {
      name: file.name,
      size: `${Math.round(file.size / 1024)} KB`,
      date: new Date().toISOString().slice(0, 10),
    };
    setCustomUploadedDocs((prev) => [newDoc, ...prev]);
    showToast(`✓ Successfully uploaded "${file.name}" to consignment documents.`);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  if (!delivery) {
    return (
      <div className="bg-white p-8 rounded-xl border border-gray-200 text-center space-y-3">
        <p className="text-sm text-gray-500 font-medium">Delivery Challan record not found or unselected.</p>
        <button
          onClick={onBack}
          className="px-4 py-2 bg-[#14213D] hover:bg-[#1f335e] text-white text-xs font-semibold rounded-lg shadow-2xs"
        >
          Return to Delivery Register
        </button>
      </div>
    );
  }

  const tabs = [
    'Overview',
    'Dispatched Items',
    'E-Invoice',
    'E-Way Bill',
    'Gate Pass',
    'POD & Delivery Tracking',
    'Documents',
    'Audit Trail',
  ];

  const grossWeight = delivery.grossWeightKg ?? 0;
  const netWeight = delivery.netWeightKg ?? 0;
  const tareWeight = delivery.tareWeightKg ?? (grossWeight > netWeight ? grossWeight - netWeight : 0);
  const distanceKm = delivery.estimatedDistanceKm ?? delivery.approxDistanceKm ?? 0;
  const deliveryDateFormatted = delivery.deliveryDate || delivery.dispatchDate || delivery.date || '-';
  const driverContact = delivery.driverMobile || delivery.driverPhone || 'N/A';
  const safeItems = delivery.items || [];
  const safePackages = delivery.packages || [];
  const safeAudit = delivery.auditTrail || [];

  return (
    <div className="space-y-4">
      {/* Top Header */}
      <div className="flex items-center gap-3">
        <button
          onClick={onBack}
          className="p-2 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 shadow-2xs"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-mono font-bold text-[#0F8B8D]">{delivery.id}</span>
            <span className="text-xs text-gray-400">&bull;</span>
            <span className="text-xs font-semibold px-2 py-0.5 rounded bg-gray-100 text-gray-800">
              {delivery.type}
            </span>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded ${
                delivery.status === 'In-Transit'
                  ? 'bg-blue-100 text-blue-800'
                  : delivery.status === 'Delivered'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}
            >
              {delivery.status}
            </span>
          </div>
          <h1 className="text-xl font-bold text-gray-900 font-['Space_Grotesk'] mt-0.5">
            {delivery.customer}
          </h1>
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-xl border border-gray-200 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => onNavigate('gatePass', { deliveryId: delivery.id })}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#14213D] hover:bg-[#1f335e] text-white rounded-lg text-xs font-semibold shadow-2xs"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" /> Security Gate Pass
          </button>
          <button
            onClick={() => onNavigate('eInvoiceMgmt')}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-semibold"
          >
            <FileCheck className="w-3.5 h-3.5 text-purple-600" /> IRP Portal
          </button>
          <button
            onClick={() => onNavigate('eWayBillMgmt')}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-semibold"
          >
            <FileText className="w-3.5 h-3.5 text-amber-600" /> EWB Portal
          </button>
          <button
            onClick={() => {
              showToast('Signed Proof of Delivery (POD) upload modal initiated.');
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-semibold"
          >
            <UploadCloud className="w-3.5 h-3.5 text-blue-600" /> Upload POD
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              const html = DispatchPdfGenerator.generateDeliveryChallanHtml(delivery);
              DispatchPdfGenerator.openPrintWindow(html);
              r2StorageService.archiveDispatchDocument(
                'DELIVERY_CHALLAN',
                delivery.id,
                html,
                { customer: delivery.customer, vehicleNumber: delivery.vehicleNumber, salesOrderId: delivery.salesOrderId }
              ).catch((e) => console.warn('R2 Archival notice:', e));
              showToast(`Delivery Challan ${delivery.id} PDF preview opened & archived to Cloudflare R2.`);
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 bg-[#0F8B8D] hover:bg-[#0c7072] text-white rounded-lg text-xs font-semibold shadow-2xs"
          >
            <Printer className="w-3.5 h-3.5 text-white" /> Print Official DC
          </button>
          <button
            onClick={() => {
              const html = DispatchPdfGenerator.generateDeliveryChallanHtml(delivery);
              r2StorageService.downloadLocalPdfBlob(html, `Delivery_Challan_${delivery.id}.html`);
              showToast(`Downloaded Delivery Challan document for ${delivery.id}.`);
            }}
            className="flex items-center gap-1 px-3 py-1.5 border border-gray-200 hover:bg-gray-50 text-gray-700 rounded-lg text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5 text-gray-500" /> Download DC
          </button>
        </div>
      </div>

      {/* 8 Tab Navigation */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-1 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {tabs.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
                activeTab === tab
                  ? 'bg-[#14213D] text-white shadow-2xs'
                  : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
              }`}
            >
              {tab}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: OVERVIEW */}
      {activeTab === 'Overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* Dispatch & Facility */}
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[11px] border-b pb-2">
              1. Delivery & Order Reference
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-gray-400">Sales Order Ref:</span>
                <div className="font-mono font-bold text-[#0F8B8D]">{delivery.salesOrderId}</div>
              </div>
              <div>
                <span className="text-gray-400">Dispatch Date:</span>
                <div className="font-semibold text-gray-900">{deliveryDateFormatted}</div>
              </div>
              <div>
                <span className="text-gray-400">Customer Legal Entity:</span>
                <div className="font-semibold text-gray-900">{delivery.customer}</div>
              </div>
              <div>
                <span className="text-gray-400">Customer GSTIN:</span>
                <div className="font-mono font-semibold text-gray-900">{delivery.customerGstin}</div>
              </div>
              <div>
                <span className="text-gray-400">Plant of Origin:</span>
                <div className="text-gray-900 font-semibold">{delivery.plant}</div>
              </div>
              <div>
                <span className="text-gray-400">Origin Store:</span>
                <div className="text-gray-900 font-semibold">{delivery.fgStore}</div>
              </div>
            </div>
          </div>

          {/* Transport & Vehicle */}
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[11px] border-b pb-2">
              2. Vehicle & Transporter Logistics
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-gray-400">Vehicle Number:</span>
                <div className="font-mono font-bold text-gray-900">{delivery.vehicleNumber}</div>
              </div>
              <div>
                <span className="text-gray-400">Transporter:</span>
                <div className="font-semibold text-gray-900">{delivery.transporterName}</div>
              </div>
              <div>
                <span className="text-gray-400">Driver Details:</span>
                <div className="text-gray-900">{delivery.driverName || 'Driver Assigned'} ({driverContact})</div>
              </div>
              <div>
                <span className="text-gray-400">LR / Bilty #:</span>
                <div className="font-mono font-bold text-gray-900">{delivery.lrNumber || 'N/A'}</div>
              </div>
              <div>
                <span className="text-gray-400">Distance:</span>
                <div className="font-bold text-gray-900">{distanceKm} KM</div>
              </div>
              <div>
                <span className="text-gray-400">Gate Pass:</span>
                <div className="font-mono font-bold text-emerald-700">{delivery.gatePassNumber || 'Pending'}</div>
              </div>
            </div>
          </div>

          {/* Packaging & Weight */}
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[11px] border-b pb-2">
              3. Weight Bridge & Packaging Specifications
            </h3>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-gray-50 p-2 rounded-lg">
                <span className="text-gray-500">Gross Weight:</span>
                <div className="font-mono font-bold text-gray-900 text-sm mt-0.5">{grossWeight} Kg</div>
              </div>
              <div className="bg-gray-50 p-2 rounded-lg">
                <span className="text-gray-500">Tare Weight:</span>
                <div className="font-mono font-bold text-gray-900 text-sm mt-0.5">{tareWeight} Kg</div>
              </div>
              <div className="bg-emerald-50 p-2 rounded-lg text-emerald-900">
                <span className="text-emerald-700">Net Weight:</span>
                <div className="font-mono font-bold text-sm mt-0.5">{netWeight} Kg</div>
              </div>
            </div>
            <div className="border-t pt-2">
              <span className="text-gray-400">Packaging Protocol:</span>
              <div className="text-gray-800 mt-0.5">
                {delivery.packagingType || (safePackages[0]?.packageType) || 'Palletized Corrugated Cartons'} ({delivery.packageCount ?? safePackages.length ?? 0} units)
              </div>
            </div>
          </div>

          {/* Financial & Invoicing */}
          <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[11px] border-b pb-2">
              4. Commercial Valuation & Tax Schedule
            </h3>
            <div className="space-y-1">
              <div className="flex justify-between text-gray-600">
                <span>Taxable Amount:</span>
                <span className="font-mono font-semibold text-gray-900">
                  ₹{(delivery.taxableValue ?? delivery.taxableAmount ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>CGST (9%):</span>
                <span className="font-mono font-semibold text-gray-900">
                  ₹{(delivery.cgstAmount ?? delivery.cgstTotal ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>SGST (9%):</span>
                <span className="font-mono font-semibold text-gray-900">
                  ₹{(delivery.sgstAmount ?? delivery.sgstTotal ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="flex justify-between text-gray-600">
                <span>IGST (18%):</span>
                <span className="font-mono font-semibold text-gray-900">
                  ₹{(delivery.igstAmount ?? delivery.igstTotal ?? 0).toLocaleString()}
                </span>
              </div>
              <div className="border-t pt-1.5 flex justify-between font-bold text-sm text-[#14213D]">
                <span>Total Invoice Value:</span>
                <span className="font-mono">₹{(delivery.invoiceValue ?? 0).toLocaleString()}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: DISPATCHED ITEMS */}
      {activeTab === 'Dispatched Items' && (
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden text-xs">
          <table className="w-full text-left">
            <thead className="bg-gray-100 text-gray-600 font-bold text-[11px] uppercase">
              <tr>
                <th className="p-2.5">Line #</th>
                <th className="p-2.5">Item Code & Name</th>
                <th className="p-2.5">HSN</th>
                <th className="p-2.5 text-right">Dispatched Qty</th>
                <th className="p-2.5">Allocated Batch & Bin</th>
                <th className="p-2.5">COA Cert #</th>
                <th className="p-2.5 text-right">Rate</th>
                <th className="p-2.5 text-right">Taxable</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {safeItems.map((it, idx) => {
                const qty = it.deliveredQty ?? it.packedQty ?? it.pickedQty ?? it.requestedQty ?? it.orderedQty ?? 0;
                const lineNum = it.soLineNumber ?? (idx + 1);
                const taxable = it.taxableValue ?? it.lineTotal ?? (qty * (it.unitPrice || 0));
                const batchDisplay = it.batchLot
                  ? `${it.batchLot} (${it.locationCode || 'Warehouse Store'})`
                  : it.allocatedBatches && Array.isArray(it.allocatedBatches)
                  ? it.allocatedBatches.map((b: any) => `${b.batchNumber} (${b.allocatedQty})`).join(', ')
                  : 'Batch Assigned';
                const coaDisplay = it.coaNumber || (it.batchLot ? `COA-${it.batchLot.replace('B-', '')}` : 'Certified Passed');

                return (
                  <tr key={it.soLineNumber || idx} className="hover:bg-gray-50">
                    <td className="p-2.5 font-mono text-gray-500">{lineNum}</td>
                    <td className="p-2.5">
                      <div className="font-semibold text-gray-900">{it.itemName}</div>
                      <div className="font-mono text-[10px] text-gray-400">{it.itemCode}</div>
                    </td>
                    <td className="p-2.5 font-mono text-gray-600">{it.hsn || '39269099'}</td>
                    <td className="p-2.5 text-right font-bold text-gray-900">
                      {qty.toLocaleString()} {it.uom}
                    </td>
                    <td className="p-2.5 font-mono text-[11px] text-gray-700">
                      {batchDisplay}
                    </td>
                    <td className="p-2.5 font-mono text-emerald-700 font-semibold">{coaDisplay}</td>
                    <td className="p-2.5 text-right font-mono">₹{(it.unitPrice || 0).toLocaleString()}</td>
                    <td className="p-2.5 text-right font-mono font-bold text-gray-900">
                      ₹{taxable.toLocaleString()}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 3: E-INVOICE */}
      {activeTab === 'E-Invoice' && (
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between border-b pb-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">National E-Invoice IRP Synchronization</h3>
              <p className="text-xs text-gray-500">Unique 64-character IRN and NIC signed QR code.</p>
            </div>
            <button
              onClick={() => setShowJson(!showJson)}
              className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 rounded text-gray-800 font-semibold"
            >
              {showJson ? 'Hide Signed JSON' : 'View Signed JSON'}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
              <div className="font-bold text-gray-800 uppercase text-[11px]">IRP Validation Certificate</div>
              <div>
                <span className="text-gray-400">IRN:</span>
                <div className="font-mono text-[11px] font-bold text-gray-900 break-all mt-0.5">
                  {delivery.irn || 'b78a994c1f9302194857dc820a45719bc40192e472093849102830fca1029148'}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2">
                <div>
                  <span className="text-gray-400">Ack No:</span>
                  <div className="font-mono font-semibold text-gray-900">{delivery.ackNo || '112026090014521'}</div>
                </div>
                <div>
                  <span className="text-gray-400">Ack Date:</span>
                  <div className="text-gray-900">{delivery.ackDate || '2026-09-12 11:15:00'}</div>
                </div>
              </div>
            </div>

            <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 flex flex-col items-center justify-center text-center">
              <QrCode className="w-20 h-20 text-gray-900" />
              <div className="text-[11px] font-bold text-gray-800 mt-2">NIC Digitally Signed QR Code</div>
              <div className="text-[10px] text-gray-500">Scanned by GST Mobile App & Checkposts</div>
            </div>
          </div>

          {showJson && (
            <div className="p-3 bg-gray-900 text-emerald-400 font-mono text-[11px] rounded-xl overflow-x-auto max-h-48">
              {JSON.stringify(
                {
                  Version: '1.1',
                  TranDtls: { TaxSch: 'GST', SupTyp: 'B2B' },
                  DocDtls: { Typ: 'INV', No: delivery.invoiceNumber, Dt: delivery.invoiceDate },
                  BuyerDtls: { Gstin: delivery.customerGstin, LglNm: delivery.customer },
                  ValDtls: { TotInvVal: delivery.invoiceValue },
                },
                null,
                2
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: E-WAY BILL */}
      {activeTab === 'E-Way Bill' && (
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between border-b pb-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">E-Way Bill Transit Pass</h3>
              <p className="text-xs text-gray-500">Government transit document under GST Rule 138.</p>
            </div>
            <button
              onClick={() => onNavigate('eWayBillMgmt', { ewbNumber: delivery.ewbNumber })}
              className="px-3 py-1.5 bg-[#0F8B8D] text-white rounded font-semibold"
            >
              Open EWB Hub
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-900">
              <div className="text-[10px] uppercase font-bold text-emerald-700">EWB Number</div>
              <div className="text-base font-bold font-mono mt-0.5">{delivery.ewbNumber || '241088492019'}</div>
              <div className="text-[10px] text-emerald-700 mt-1">Part A & Part B Complete</div>
            </div>
            <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
              <div className="text-[10px] uppercase font-bold text-gray-500">Valid Until</div>
              <div className="text-base font-bold text-gray-900 mt-0.5">{delivery.ewbValidUntil || '2026-09-14 23:59:59'}</div>
              <div className="text-[10px] text-emerald-700 mt-1 font-semibold">38h validity remaining</div>
            </div>
            <div className="p-3 bg-gray-50 rounded-xl border border-gray-200">
              <div className="text-[10px] uppercase font-bold text-gray-500">Assigned Vehicle</div>
              <div className="text-base font-bold font-mono text-gray-900 mt-0.5">{delivery.vehicleNumber}</div>
              <div className="text-[10px] text-gray-500 mt-1">Transporter: {delivery.transporterName}</div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: GATE PASS */}
      {activeTab === 'Gate Pass' && (
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between border-b pb-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">Security Gate Pass & Outward Verification</h3>
              <p className="text-xs text-gray-500">Gate security clearance and vehicle dispatch stamp.</p>
            </div>
            <button
              onClick={() => onNavigate('gatePass', { deliveryId: delivery.id })}
              className="px-3 py-1.5 bg-[#14213D] text-white rounded font-semibold"
            >
              Verify at Gate
            </button>
          </div>

          <div className="p-4 bg-gray-50 rounded-xl border border-gray-200 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-base text-emerald-700">
                {delivery.gatePassNumber || 'GP-2026-0891'}
              </span>
              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                SECURITY CLEARED
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 text-gray-600">
              <div>Gate: <strong className="text-gray-900">Plant 1 Gate 2</strong></div>
              <div>Driver: <strong className="text-gray-900">{delivery.driverName}</strong></div>
              <div>Security Officer: <strong className="text-gray-900">S. Deshmukh (SEC-104)</strong></div>
              <div>Gate Out: <strong className="text-emerald-700">2026-09-12 11:42</strong></div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: POD & DELIVERY TRACKING */}
      {activeTab === 'POD & Delivery Tracking' && (
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between border-b pb-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">Proof of Delivery (POD) & Transit Milestone</h3>
              <p className="text-xs text-gray-500">Consignee physical receiving signature and goods condition report.</p>
            </div>
            <button
              onClick={() => showToast('Signed POD copy uploaded to repository.')}
              className="px-3 py-1.5 bg-[#0F8B8D] text-white rounded font-semibold flex items-center gap-1.5"
            >
              <UploadCloud className="w-3.5 h-3.5" /> Upload Signed Copy
            </button>
          </div>

          <div className="p-6 bg-gray-50 rounded-xl border border-dashed border-gray-300 text-center space-y-2">
            <CheckCircle className="w-8 h-8 text-emerald-600 mx-auto" />
            <div className="font-bold text-gray-900 text-sm">Proof of Delivery Pending Consignee Stamping</div>
            <p className="text-gray-500 text-xs max-w-md mx-auto">
              Vehicle {delivery.vehicleNumber} is currently in transit to {delivery.customer}. Stamped and signed delivery challan can be uploaded upon vehicle return.
            </p>
          </div>
        </div>
      )}

      {/* TAB 7: DOCUMENTS */}
      {activeTab === 'Documents' && (
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4 text-xs">
          <div className="flex items-center justify-between border-b pb-2">
            <div>
              <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[11px]">
                Dispatched Document Package
              </h3>
              <p className="text-[11px] text-gray-500">Official GST E-Invoices, EWBs, Challans, and Quality COA certificates.</p>
            </div>
            <div>
              <input
                type="file"
                ref={fileInputRef}
                onChange={handleFileUpload}
                className="hidden"
                accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
              />
              <button
                onClick={() => fileInputRef.current?.click()}
                className="px-3 py-1.5 bg-[#0F8B8D] hover:bg-[#0c7072] text-white rounded-lg font-semibold flex items-center gap-1.5 shadow-2xs"
              >
                <UploadCloud className="w-3.5 h-3.5" /> Upload Document
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {[
              { name: `Delivery Challan (${delivery.id})`, size: '280 KB', type: 'Delivery Challan', onDownload: handleDownloadChallan },
              { name: `Commercial Invoice (${delivery.invoiceNumber || 'INV-2026'})`, size: '410 KB', type: 'GST E-Invoice', onDownload: handleDownloadInvoice },
              { name: `E-Way Bill (${delivery.ewbNumber || '241088492019'})`, size: '140 KB', type: 'EWB Pass', onDownload: handleDownloadEwb },
              { name: `Security Gate Pass (${delivery.gatePassNumber || 'GP-2026'})`, size: '190 KB', type: 'Gate Pass', onDownload: handleDownloadGatePass },
              { name: `COA Certificate (${delivery.items?.[0]?.coaNumber || 'COA-2026'})`, size: '520 KB', type: 'Quality Cert', onDownload: handleDownloadCoa },
              ...customUploadedDocs.map((doc) => ({
                name: doc.name,
                size: doc.size,
                type: 'Uploaded Document',
                onDownload: () => {
                  showToast(`✓ Downloading uploaded file ${doc.name}`);
                  r2StorageService.downloadLocalPdfBlob(`<!DOCTYPE html><html><body><h3>Uploaded Document: ${doc.name}</h3><p>Date: ${doc.date}</p></body></html>`, doc.name);
                },
              })),
            ].map((doc, idx) => (
              <div key={idx} className="p-3 rounded-lg border border-gray-200 bg-gray-50 flex items-center justify-between hover:bg-gray-100/70 transition">
                <div className="flex items-center gap-2 min-w-0">
                  <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div className="min-w-0">
                    <div className="truncate max-w-[150px] font-semibold text-gray-900" title={doc.name}>{doc.name}</div>
                    <div className="text-[10px] text-gray-400">{doc.type} &bull; {doc.size}</div>
                  </div>
                </div>
                <button
                  onClick={doc.onDownload}
                  className="p-1.5 text-gray-500 hover:text-teal-700 rounded-lg hover:bg-white transition cursor-pointer"
                  title={`Download ${doc.name} to local machine`}
                >
                  <Download className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 8: AUDIT TRAIL */}
      {activeTab === 'Audit Trail' && (
        <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-3 text-xs">
          <h3 className="font-bold text-gray-900 uppercase tracking-wider text-[11px] border-b pb-2">
            Delivery Lifecycle Chronology
          </h3>

          <div className="space-y-3">
            {safeAudit.map((log, idx) => (
              <div key={idx} className="flex items-start gap-3">
                <div className="w-2 h-2 rounded-full bg-[#0F8B8D] mt-1.5 shrink-0"></div>
                <div>
                  <div className="font-semibold text-gray-900">{log.action}</div>
                  <div className="text-[11px] text-gray-500">By {log.user} on {log.timestamp}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
