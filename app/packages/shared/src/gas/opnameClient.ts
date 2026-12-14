import { GasWebhookEnvelope } from '../types/common.js';
import {
  OpnameAddResult,
  OpnameApplyResult,
  OpnameCreateItemInput,
  OpnameGetData,
  OpnameHealthData,
  OpnameListData,
  OpnameLogsData,
  OpnameMovementInput,
  OpnameRefreshStatusResult,
  OpnameRememberOperatorResult,
  OpnameSearchData,
  OpnameSetBadInput,
  OpnameSetBadResult,
  OpnameSortResult
} from '../types/opname.js';
import { GasHttpClient, GasHttpClientOptions } from './client.js';

export type OpnameGasClientConfig = Omit<GasHttpClientOptions, 'service'>;

export class OpnameGasClient {
  private readonly http: GasHttpClient;

  constructor(configOrClient: OpnameGasClientConfig | GasHttpClient) {
    this.http =
      configOrClient instanceof GasHttpClient
        ? configOrClient
        : new GasHttpClient({ ...configOrClient, service: 'opname' });
  }

  health(): Promise<GasWebhookEnvelope<OpnameHealthData>> {
    return this.http.call<OpnameHealthData>('opname.health', {});
  }

  list(): Promise<GasWebhookEnvelope<OpnameListData>> {
    return this.http.call<OpnameListData>('opname.list', {});
  }

  get(key: string | number): Promise<GasWebhookEnvelope<OpnameGetData>> {
    return this.http.call<OpnameGetData>('opname.get', { key: String(key) });
  }

  search(query: string, limit?: number): Promise<GasWebhookEnvelope<OpnameSearchData>> {
    const payload: Record<string, unknown> = { query };
    if (limit !== undefined) {
      payload.limit = limit;
    }
    return this.http.call<OpnameSearchData>('opname.search', payload);
  }

  logs(limit?: number): Promise<GasWebhookEnvelope<OpnameLogsData>> {
    const payload: Record<string, unknown> = {};
    if (limit !== undefined) {
      payload.limit = limit;
    }
    return this.http.call<OpnameLogsData>('opname.logs', payload);
  }

  apply(input: OpnameMovementInput): Promise<GasWebhookEnvelope<OpnameApplyResult>> {
    return this.http.call<OpnameApplyResult>(
      'opname.apply',
      input as Record<string, unknown>,
      { hasPhoto: Boolean(input.photo) }
    );
  }

  add(input: OpnameCreateItemInput): Promise<GasWebhookEnvelope<OpnameAddResult>> {
    return this.http.call<OpnameAddResult>(
      'opname.add',
      input as Record<string, unknown>,
      { hasPhoto: Boolean(input.photo) }
    );
  }

  setBad(input: OpnameSetBadInput): Promise<GasWebhookEnvelope<OpnameSetBadResult>> {
    return this.http.call<OpnameSetBadResult>('opname.setBad', input as Record<string, unknown>);
  }

  rememberOperator(name: string): Promise<GasWebhookEnvelope<OpnameRememberOperatorResult>> {
    return this.http.call<OpnameRememberOperatorResult>('opname.rememberOperator', { name });
  }

  sort(): Promise<GasWebhookEnvelope<OpnameSortResult>> {
    return this.http.call<OpnameSortResult>('opname.sort', {});
  }

  refreshStatus(): Promise<GasWebhookEnvelope<OpnameRefreshStatusResult>> {
    return this.http.call<OpnameRefreshStatusResult>('opname.refreshStatus', {});
  }
}
