import { createHttpClient, type HttpClient } from '../../shared/api/http';
import {
  ExecutiveKpiSummary,
  ExecutiveKpiItem,
  OeeRecordItem,
  OeeLossParetoItem,
  QualityMetricItem,
  InventoryAgingItem,
  ScmKpiItem,
  EsgMetricItem,
  MaintenanceMetricItem,
  DocumentTemplateItem,
  ChatSessionItem,
  ChatMessageItem,
} from '../../types/analyticsTypes';
import { UniversalQueryEngine } from './universalQueryEngine';

import { getApiBaseUrl } from '../../shared/config';

// Rule #14 (Single Source of Truth): the live API/DB is the ONLY source of
// analytics data. There is deliberately NO mock/fabricated fallback here — a
// failed request must surface as an error (or an empty state at the call site),
// never as invented financial/business figures.
export class AnalyticsApi {
  private api: HttpClient;

  constructor() {
    this.api = createHttpClient(getApiBaseUrl('/api/v1'));
  }

  private getCsrfToken(): string {
    if (typeof document === 'undefined') return '';
    return (
      document.cookie
        .split('; ')
        .find((row) => row.startsWith('XSRF-TOKEN='))
        ?.split('=')[1] || ''
    );
  }

  // ========== 1. EXECUTIVE KPIs ==========
  async getExecutiveKpis(filters: Record<string, string | number | boolean> = {}): Promise<ExecutiveKpiSummary> {
    const { data } = await this.api.get('/analytics/executive-kpis', { params: filters });
    return data as unknown as ExecutiveKpiSummary;
  }

  async getOeeTelemetry(filters: Record<string, string | number | boolean> = {}): Promise<{ records: OeeRecordItem[]; lossPareto: OeeLossParetoItem[] }> {
    const { data } = await this.api.get('/analytics/oee/telemetry', { params: filters });
    return data as unknown as { records: OeeRecordItem[]; lossPareto: OeeLossParetoItem[] };
  }

  async getQualityMetrics(filters: Record<string, string | number | boolean> = {}): Promise<QualityMetricItem[]> {
    const { data } = await this.api.get('/analytics/quality/metrics', { params: filters });
    return data as unknown as QualityMetricItem[];
  }

  async getInventoryAging(filters: Record<string, string | number | boolean> = {}): Promise<InventoryAgingItem[]> {
    const { data } = await this.api.get('/analytics/scm/inventory-aging', { params: filters });
    return data as unknown as InventoryAgingItem[];
  }

  async getScmKpis(filters: Record<string, string | number | boolean> = {}): Promise<ScmKpiItem[]> {
    const { data } = await this.api.get('/analytics/scm/kpis', { params: filters });
    return data as unknown as ScmKpiItem[];
  }

  async getEsgMetrics(filters: Record<string, string | number | boolean> = {}): Promise<EsgMetricItem[]> {
    const { data } = await this.api.get('/analytics/sustainability/metrics', { params: filters });
    return data as unknown as EsgMetricItem[];
  }

  async getOeeMetrics(filters: Record<string, string | number | boolean> = {}): Promise<OeeRecordItem[]> {
    const res = await this.getOeeTelemetry(filters);
    return res.records;
  }

  async getLossPareto(filters: Record<string, string | number | boolean> = {}): Promise<OeeLossParetoItem[]> {
    const res = await this.getOeeTelemetry(filters);
    return res.lossPareto;
  }

  async getScmPerformance(filters: Record<string, string | number | boolean> = {}): Promise<ScmKpiItem[]> {
    return this.getScmKpis(filters);
  }

  async getMaintenanceMetrics(filters: Record<string, string | number | boolean> = {}): Promise<MaintenanceMetricItem[]> {
    const { data } = await this.api.get('/analytics/maintenance/metrics', { params: filters });
    return data as unknown as MaintenanceMetricItem[];
  }

  // ========== 2. DOCUMENT BUILDER & TEMPLATES ==========
  async getDocumentTemplates(category?: string): Promise<DocumentTemplateItem[]> {
    const { data } = await this.api.get('/analytics/documents/templates', { params: { category } });
    return data;
  }

  async createDocumentTemplate(templateData: Partial<DocumentTemplateItem>): Promise<DocumentTemplateItem> {
    const { data } = await this.api.post('/analytics/documents/templates', templateData);
    return data;
  }

  async exportDocument(templateId: string, exportConfig: Record<string, unknown>): Promise<{ success: boolean; format: string; fileName: string; downloadUrl: string }> {
    const { data } = await this.api.post('/analytics/documents/templates/' + templateId + '/export', exportConfig);
    return data;
  }

  // ========== 3. LIVE MULTI-MODULE CONNECTED AI CHAT ==========
  async createChatSession(sessionData: Record<string, unknown> = {}): Promise<ChatSessionItem> {
    const { data } = await this.api.post('/ai-gateway/sessions', sessionData);
    return data;
  }

  async sendChatMessage(sessionId: string, message: string): Promise<{ reply: string; metadata?: Record<string, unknown>; messages: ChatMessageItem[] }> {
    // 1. Try the live AI Gateway backend first.
    try {
      const { data } = await this.api.post('/ai-gateway/query', { prompt: message });
      if (data && data.reply) {
        return {
          reply: data.reply,
          metadata: data.metadata,
          messages: [
            { id: `M1-${Date.now()}`, sessionId, role: 'USER', content: message, createdAt: new Date().toISOString() },
            { id: `M2-${Date.now()}`, sessionId, role: 'ASSISTANT', content: data.reply, createdAt: new Date().toISOString() },
          ],
        };
      }
    } catch {
      // Fall through to the local multi-module query engine.
    }

    // 2. Local multi-module query engine (reads live query cache — no fabricated data).
    const res = await UniversalQueryEngine.processQuery(message);

    return {
      reply: res.reply,
      metadata: res.metadata,
      messages: [
        { id: `M1-${Date.now()}`, sessionId, role: 'USER', content: message, createdAt: new Date().toISOString() },
        { id: `M2-${Date.now()}`, sessionId, role: 'ASSISTANT', content: res.reply, createdAt: new Date().toISOString() },
      ],
    };
  }

  async exportChatToDocument(sessionId: string, exportConfig: Record<string, unknown>): Promise<{ success: boolean; documentTitle: string; format: string; fileName: string }> {
    const { data } = await this.api.post(`/analytics/chat/sessions/${sessionId}/export`, exportConfig);
    return data;
  }
}

export const analyticsApi = new AnalyticsApi();
