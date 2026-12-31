import { BotOperatorBinding } from '@app/shared';
import { BotApiClient } from '../apiClient.js';
import { ScanProductPhotoDeps } from './stock/barcodePipeline.js';
import { BotTransport, InboundEnvelope } from '../transport/interface.js';

export interface BotFlowContext {
  envelope: InboundEnvelope;
  binding: BotOperatorBinding;
  apiClient: BotApiClient;
  transport: BotTransport;
  miniAppUrl?: string | null | undefined;
  barcodeDeps?: ScanProductPhotoDeps | undefined;
}
