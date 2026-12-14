import { GasWebhookEnvelope } from '../types/common.js';
import {
  WplBootstrapData,
  WplBuildingRekap,
  WplHealthData,
  WplJobDetailData,
  WplMasterConfig,
  WplMasterFilter,
  WplMasterPoint,
  WplMasterSyncResult,
  WplOperator,
  WplReportInput,
  WplReportRow,
  WplReportSubmitResult,
  WplVolumeCalcResult,
  WplWorkItem
} from '../types/wpl.js';
import { GasHttpClient, GasHttpClientOptions } from './client.js';

export type WplGasClientConfig = Omit<GasHttpClientOptions, 'service'>;

export class WplGasClient {
  private readonly http: GasHttpClient;

  constructor(configOrClient: WplGasClientConfig | GasHttpClient) {
    this.http =
      configOrClient instanceof GasHttpClient
        ? configOrClient
        : new GasHttpClient({ ...configOrClient, service: 'wpl' });
  }

  health(): Promise<GasWebhookEnvelope<WplHealthData>> {
    return this.http.call<WplHealthData>('wpl.health', {});
  }

  bootstrap(): Promise<GasWebhookEnvelope<WplBootstrapData>> {
    return this.http.call<WplBootstrapData>('wpl.bootstrap', {});
  }

  listMaster(filter: WplMasterFilter = {}): Promise<GasWebhookEnvelope<WplMasterPoint[]>> {
    const payload: Record<string, unknown> = {};
    if (filter.gedung !== undefined) payload.gedung = filter.gedung;
    if (filter.sub !== undefined) payload.sub = filter.sub;
    if (filter.query !== undefined) payload.query = filter.query;
    return this.http.call<WplMasterPoint[]>('wpl.master.list', payload);
  }

  getMasterConfig(): Promise<GasWebhookEnvelope<WplMasterConfig>> {
    return this.http.call<WplMasterConfig>('wpl.master.config', {});
  }

  syncMaster(urlOrId: string, tabName?: string): Promise<GasWebhookEnvelope<WplMasterSyncResult>> {
    const payload: Record<string, unknown> = { urlOrId };
    if (tabName !== undefined) payload.tabName = tabName;
    return this.http.call<WplMasterSyncResult>('wpl.master.sync', payload);
  }

  listOperators(): Promise<GasWebhookEnvelope<WplOperator[]>> {
    return this.http.call<WplOperator[]>('wpl.operators.list', {});
  }

  listJobs(onlyOpen?: boolean): Promise<GasWebhookEnvelope<WplWorkItem[]>> {
    const payload: Record<string, unknown> = {};
    if (onlyOpen !== undefined) payload.onlyOpen = onlyOpen;
    return this.http.call<WplWorkItem[]>('wpl.jobs.list', payload);
  }

  getJobDetail(idPekerjaan: string): Promise<GasWebhookEnvelope<WplJobDetailData>> {
    return this.http.call<WplJobDetailData>('wpl.jobs.detail', { idPekerjaan });
  }

  calcVolume(
    done: number | string,
    target: number | string
  ): Promise<GasWebhookEnvelope<WplVolumeCalcResult>> {
    return this.http.call<WplVolumeCalcResult>('wpl.volume.calc', { done, target });
  }

  submitReport(input: WplReportInput): Promise<GasWebhookEnvelope<WplReportSubmitResult>> {
    return this.http.call<WplReportSubmitResult>(
      'wpl.report.submit',
      input as Record<string, unknown>,
      { hasPhoto: Boolean(input.fotoMulai || input.fotoSelesai) }
    );
  }

  recentReports(limit?: number): Promise<GasWebhookEnvelope<WplReportRow[]>> {
    const payload: Record<string, unknown> = {};
    if (limit !== undefined) payload.limit = limit;
    return this.http.call<WplReportRow[]>('wpl.report.recent', payload);
  }

  searchReports(query: string, limit?: number): Promise<GasWebhookEnvelope<WplReportRow[]>> {
    const payload: Record<string, unknown> = { query };
    if (limit !== undefined) payload.limit = limit;
    return this.http.call<WplReportRow[]>('wpl.report.search', payload);
  }

  getRekap(): Promise<GasWebhookEnvelope<WplBuildingRekap[]>> {
    return this.http.call<WplBuildingRekap[]>('wpl.rekap', {});
  }
}
