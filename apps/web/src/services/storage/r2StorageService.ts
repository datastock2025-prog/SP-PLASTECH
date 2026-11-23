/**
 * SP PLASTECH ERP — PLATFORM-AGNOSTIC OBJECT STORAGE CLIENT (§1J, Rules #27-#30)
 * ----------------------------------------------------------------------------
 * This is a THIN client of the two provider-agnostic API routes:
 *   POST /files/presign-upload    -> { uploadUrl, key, method, headers }
 *   GET  /files/:id/download-url  -> { downloadUrl, key }
 *
 * It contains ZERO vendor coupling: no R2 bucket name, no CDN base, no S3 SDK.
 * The backend owns the bucket, the provider, and the signing. Swapping R2 for
 * MinIO/S3/B2 is a pure server-side env change — this file never changes.
 *
 * The public method surface is preserved for existing consumers, but the
 * historical `r2_*` field names are kept only as opaque metadata labels.
 */

import { api } from '@/src/shared/api/http';
import { GeneratedPdfDocument } from '../pdf/dispatchPdfGenerator';

export interface R2ArchiveResult {
  success: boolean;
  documentId: string;
  bucket: string;
  objectKey: string;
  publicCdnUrl: string;
  downloadFileName: string;
}

interface PresignUploadPayload {
  uploadUrl: string;
  key: string;
  expiresIn: number;
  method: string;
  headers: Record<string, string>;
}

interface PresignDownloadPayload {
  downloadUrl: string;
  key: string;
  expiresIn: number;
  method: string;
}

class ObjectStorageService {
  /**
   * Requests a presigned PUT URL from the backend, then uploads the bytes
   * directly to the object store (browser -> storage, never through the API).
   */
  private async putObject(
    fileName: string,
    contentType: string,
    body: Blob | string
  ): Promise<{ key: string }> {
    const presign = await api.post<{ data: PresignUploadPayload }>('/files/presign-upload', {
      fileName,
      contentType,
    });
    const { uploadUrl, key, method, headers } = presign.data.data;
    const res = await fetch(uploadUrl, {
      method: method || 'PUT',
      headers: headers || { 'Content-Type': contentType },
      body: body as BodyInit,
    });
    if (!res.ok) {
      throw new Error(`Object upload failed (${res.status}) for key '${key}'`);
    }
    return { key };
  }

  /**
   * Uploads and records a generated dispatch document to object storage.
   * Supports both (GeneratedPdfDocument, metadata) and
   * (docType, refId, htmlContent, metadata) call shapes.
   */
  public async archiveDispatchDocument(
    docOrType: GeneratedPdfDocument | string,
    metaOrRefId?: any,
    contentOrMeta?: any,
    extraMeta?: any
  ): Promise<R2ArchiveResult> {
    let docType = 'E-Invoice';
    let docNumber = 'DOC-001';
    let fileName = 'document.html';
    let customerName = 'Customer';
    let salesOrderId = 'SO-5001';
    let irn = '';
    let ewbNumber = '';
    let generatedBy = 'Commercial Operations Desk';
    let htmlContent = '';

    if (typeof docOrType === 'object' && docOrType !== null) {
      const doc = docOrType as GeneratedPdfDocument;
      docType = doc.documentType;
      docNumber = doc.documentNumber;
      fileName = doc.fileName;
      htmlContent = doc.htmlContent || '';
      const metadata = (metaOrRefId || {}) as {
        salesOrderId?: string;
        customerName?: string;
        customer?: string;
        irn?: string;
        ewbNumber?: string;
        generatedBy?: string;
      };
      salesOrderId = metadata.salesOrderId || doc.referenceId || 'SO-5001';
      customerName = metadata.customerName || metadata.customer || 'Customer';
      irn = metadata.irn || '';
      ewbNumber = metadata.ewbNumber || '';
      generatedBy = metadata.generatedBy || 'Commercial Operations Desk';
    } else {
      docType = String(docOrType);
      docNumber = String(metaOrRefId || 'REF');
      fileName = `${docType.replace(/\s+/g, '_')}_${docNumber}.html`;
      htmlContent = typeof contentOrMeta === 'string' ? contentOrMeta : '';
      const metadata = (extraMeta || {}) as {
        customer?: string;
        customerName?: string;
        salesOrderId?: string;
        vehicleNumber?: string;
        irn?: string;
        ewbNumber?: string;
        generatedBy?: string;
      };
      salesOrderId = metadata.salesOrderId || 'SO-5001';
      customerName = metadata.customerName || metadata.customer || 'Customer';
      irn = metadata.irn || '';
      ewbNumber = metadata.ewbNumber || '';
      generatedBy = metadata.generatedBy || 'Commercial Operations Desk';
    }

    const documentId = `DOC-${docType.slice(0, 3).toUpperCase()}-${docNumber}`;

    // 1. Upload the document bytes via the provider-agnostic presign route.
    let objectKey = '';
    try {
      const uploaded = await this.putObject(
        fileName,
        'text/html;charset=utf-8',
        htmlContent || `<html><body>${docType} ${docNumber}</body></html>`
      );
      objectKey = uploaded.key;
    } catch (e) {
      console.warn('Object storage upload skipped/offline:', e);
    }

    // 2. Record metadata to the database (dispatch_documents).
    try {
      await api.post('/dispatch-documents', {
        id: documentId,
        document_type: docType,
        reference_id: docNumber,
        sales_order_id: salesOrderId,
        customer_name: customerName,
        irn: irn || null,
        ewb_number: ewbNumber || null,
        pdf_file_name: fileName,
        r2_bucket: null,
        r2_object_key: objectKey || null,
        r2_public_cdn_url: null,
        generated_by: generatedBy,
        created_at: new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Metadata recording in dispatch_documents skipped/offline:', e);
    }

    return {
      success: true,
      documentId,
      bucket: '',
      objectKey,
      publicCdnUrl: '',
      downloadFileName: fileName,
    };
  }

  /**
   * Resolves a short-lived presigned download URL for an object key.
   */
  public async getDownloadUrl(objectKey: string, expiresIn?: number): Promise<string> {
    const qs = expiresIn ? `?expiresIn=${expiresIn}` : '';
    const res = await api.get<{ data: PresignDownloadPayload }>(
      `/files/${encodeURIComponent(objectKey)}/download-url${qs}`
    );
    return res.data.data.downloadUrl;
  }

  /**
   * Triggers direct browser download of a generated PDF/HTML document.
   */
  public downloadDocumentLocally(doc: GeneratedPdfDocument) {
    this.downloadLocalPdfBlob(doc.htmlContent, doc.fileName);
  }

  /**
   * Downloads HTML content or a blob directly (client-side, no storage round-trip).
   */
  public downloadLocalPdfBlob(content: string | Blob, fileName: string = 'document.html') {
    const blob =
      typeof content === 'string'
        ? new Blob([content], { type: 'text/html;charset=utf-8' })
        : content;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  /**
   * Uploads an item image or technical document via the presign route.
   * Returns a local preview data URL plus the stored object key.
   */
  public async uploadItemMedia(
    file: File,
    folder: 'images' | 'documents' = 'images',
    itemCode: string = 'ITEM'
  ): Promise<{ success: boolean; url: string; publicCdnUrl: string; fileName: string; fileSize: string }> {
    const cleanCode = (itemCode || 'SKU').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeFileName = `${cleanCode}_${Date.now()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
    const fileSizeKb = `${(file.size / 1024).toFixed(1)} KB`;

    const base64Url = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = () => resolve('');
      reader.readAsDataURL(file);
    });

    let objectKey = '';
    try {
      const uploaded = await this.putObject(
        `${folder}/${safeFileName}`,
        file.type || 'application/octet-stream',
        file
      );
      objectKey = uploaded.key;
    } catch (e) {
      console.warn('Item media upload skipped/offline:', e);
    }

    return {
      success: true,
      url: base64Url,
      publicCdnUrl: objectKey,
      fileName: file.name,
      fileSize: fileSizeKb,
    };
  }
}

export const r2StorageService = new ObjectStorageService();
