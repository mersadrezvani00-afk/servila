export type SendPatternSmsInput = {
  params: string[];
  templateId: string;
  to: string;
};

export type SendPatternSmsResult = {
  messageId: string;
  success: boolean;
};

export interface SmsProvider {
  send(input: SendPatternSmsInput): Promise<SendPatternSmsResult>;
}

export class SmsProviderError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "SmsProviderError";
  }
}
