import { OperatorBinding } from '@app/shared';
import { BotApiClient } from '../apiClient.js';
import { ScanProductPhotoDeps } from './stock/barcodePipeline.js';
import { InboundEnvelope, WhatsAppTransport } from '../transport/interface.js';

export interface BotFlowContext {
  envelope: InboundEnvelope;
  binding: OperatorBinding;
  apiClient: BotApiClient;
  transport: WhatsAppTransport;
  barcodeDeps?: ScanProductPhotoDeps | undefined;
}
