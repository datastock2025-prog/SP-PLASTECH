import { useState, useEffect, useRef, useCallback } from 'react';
import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from '@/src/shared/api/http';

export const AsyncExportResponseSchema = z.object({
  taskId: z.string().min(1),
  status: z.enum(['processing', 'completed', 'failed']).default('processing'),
  reportType: z.string().optional(),
  reportName: z.string().optional(),
  format: z.string().optional(),
});

export const SseDocReadyEventSchema = z.object({
  eventType: z.enum(['DOC_READY', 'DOC_FAILED']),
  taskId: z.string(),
  reportType: z.string().optional(),
  reportName: z.string().optional(),
  format: z.string().optional(),
  rowCount: z.number().optional(),
  downloadUrl: z.string().optional(),
  errorMessage: z.string().optional(),
});

export type AsyncExportStatus = 'idle' | 'processing' | 'ready' | 'failed';

export interface RequestExportInput {
  userId?: string;
  reportType: string;
  reportName?: string;
  format?: 'csv' | 'excel' | 'doc' | 'pdf';
  parameters?: Record<string, any>;
  autoDownload?: boolean;
}

export interface UseAsyncExportOptions {
  onReady?: (event: z.infer<typeof SseDocReadyEventSchema>) => void;
  onError?: (message: string) => void;
}

/**
 * Layer 5: Frontend Integration (React Hook + TanStack Query + EventSource SSE)
 * Implements the full non-blocking async report lifecycle:
 * 1. POST /api/v1/export/request (202 Accepted via Drizzle Upsert on reports_queue)
 * 2. EventSource /api/v1/export/stream (Real-Time SSE DOC_READY notification)
 * 3. Direct Hono stream download via /api/v1/export/download/:taskId
 */
export function useAsyncExport(options?: UseAsyncExportOptions) {
  const [status, setStatus] = useState<AsyncExportStatus>('idle');
  const [taskId, setTaskId] = useState<string | null>(null);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [activeFormat, setActiveFormat] = useState<string | null>(null);
  const eventSourceRef = useRef<EventSource | null>(null);
  const autoDownloadRef = useRef<boolean>(true);

  const closeStream = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      closeStream();
    };
  }, [closeStream]);

  const triggerBrowserDownload = useCallback((url: string, fallbackFileName?: string) => {
    if (typeof document === 'undefined') return;
    const link = document.createElement('a');
    link.href = url;
    if (fallbackFileName) {
      link.setAttribute('download', fallbackFileName);
    } else {
      link.setAttribute('download', '');
    }
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }, []);

  const connectSseStream = useCallback(
    (targetTaskId: string, userId: string) => {
      closeStream();
      const streamUrl = `/api/v1/export/stream?taskId=${encodeURIComponent(targetTaskId)}&userId=${encodeURIComponent(userId)}`;
      const sse = new EventSource(streamUrl, { withCredentials: true });
      eventSourceRef.current = sse;

      sse.onmessage = (event) => {
        try {
          const raw = JSON.parse(event.data);
          const parsed = SseDocReadyEventSchema.safeParse(raw);
          if (!parsed.success) return;
          const payload = parsed.data;

          if (payload.eventType === 'DOC_READY' && payload.downloadUrl) {
            setStatus('ready');
            setDownloadUrl(payload.downloadUrl);
            closeStream();
            options?.onReady?.(payload);
            if (autoDownloadRef.current) {
              triggerBrowserDownload(payload.downloadUrl);
            }
          } else if (payload.eventType === 'DOC_FAILED') {
            setStatus('failed');
            closeStream();
            options?.onError?.(payload.errorMessage || 'Background report generation failed');
          }
        } catch {
          // Ignore non-JSON heartbeat frames
        }
      };

      sse.onerror = () => {
        // EventSource will automatically retry unless closed; close if already ready
        if (status === 'ready' || status === 'failed') {
          closeStream();
        }
      };
    },
    [closeStream, options, status, triggerBrowserDownload],
  );

  const exportMutation = useMutation({
    mutationFn: async (input: RequestExportInput) => {
      const response = await api.post<any>('/export/request', {
        userId: input.userId || 'usr-admin-1',
        reportType: input.reportType,
        reportName: input.reportName || input.reportType,
        format: input.format || 'csv',
        parameters: input.parameters || {},
      });
      const payload = response?.data?.data ?? response?.data ?? response;
      return AsyncExportResponseSchema.parse(payload);
    },
    onSuccess: (data, variables) => {
      setTaskId(data.taskId);
      setStatus('processing');
      connectSseStream(data.taskId, variables.userId || 'usr-admin-1');
    },
    onError: (err: any) => {
      setStatus('failed');
      options?.onError?.(err?.message || 'Unable to enqueue background export');
    },
  });

  const requestExport = useCallback(
    async (input: RequestExportInput) => {
      setStatus('processing');
      setDownloadUrl(null);
      setActiveFormat(input.format || 'csv');
      autoDownloadRef.current = input.autoDownload ?? true;
      return exportMutation.mutateAsync(input);
    },
    [exportMutation],
  );

  const resetExport = useCallback(() => {
    closeStream();
    setStatus('idle');
    setTaskId(null);
    setDownloadUrl(null);
    setActiveFormat(null);
  }, [closeStream]);

  return {
    status,
    taskId,
    downloadUrl,
    activeFormat,
    isProcessing: status === 'processing' || exportMutation.isPending,
    requestExport,
    resetExport,
  };
}

