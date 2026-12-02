import {
  SmsProviderError,
  type SendPatternSmsInput,
  type SendPatternSmsResult,
  type SmsProvider,
} from "@/lib/sms/provider";

const DEFAULT_ENDPOINT =
  "https://api.payamak-panel.com/post/Send.asmx/SendByBaseNumber2";

function xmlResult(value: string) {
  const match = value.match(/<string[^>]*>([\s\S]*?)<\/string>/i);
  return (match?.[1] ?? value).trim();
}

function normalizeIranianPhone(value: string) {
  const normalized = value.replace(/[^\d+]/g, "");
  if (/^09\d{9}$/.test(normalized)) return normalized;
  if (/^\+989\d{9}$/.test(normalized)) return `0${normalized.slice(3)}`;
  if (/^989\d{9}$/.test(normalized)) return `0${normalized.slice(2)}`;
  throw new SmsProviderError(
    "SMS recipient phone number is invalid.",
    "SMS_INVALID_PHONE",
  );
}

export class MelliPayamakProvider implements SmsProvider {
  constructor(
    private readonly config: {
      baseNumber?: string;
      endpoint?: string;
      isSandbox?: boolean;
      password?: string;
      username?: string;
    } = {},
  ) {}

  async send(
    input: SendPatternSmsInput,
  ): Promise<SendPatternSmsResult> {
    const username =
      this.config.username?.trim() ||
      process.env.MELLIPAYAMAK_USERNAME?.trim();
    const password =
      this.config.password?.trim() ||
      process.env.MELLIPAYAMAK_PASSWORD?.trim();
    if (!username || !password) {
      throw new SmsProviderError(
        "MelliPayamak credentials are not configured.",
        "SMS_PROVIDER_NOT_CONFIGURED",
      );
    }
    if (!/^\d+$/.test(input.templateId)) {
      throw new SmsProviderError(
        "MelliPayamak template ID is invalid.",
        "SMS_INVALID_TEMPLATE",
      );
    }
    const to = normalizeIranianPhone(input.to);
    if (this.config.isSandbox) {
      return {
        messageId: `sandbox-${Date.now()}`,
        success: true,
      };
    }

    const body = new URLSearchParams({
      bodyId: input.templateId,
      password,
      text: input.params.map((value) => value.trim()).join(";"),
      to,
      username,
    });
    let response: Response;
    try {
      response = await fetch(this.config.endpoint || DEFAULT_ENDPOINT, {
        body,
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        method: "POST",
        signal: AbortSignal.timeout(10_000),
      });
    } catch (error) {
      throw new SmsProviderError(
        "MelliPayamak request failed.",
        "SMS_NETWORK_ERROR",
        error,
      );
    }

    const responseText = await response.text();
    if (!response.ok) {
      throw new SmsProviderError(
        "MelliPayamak returned an HTTP error.",
        "SMS_HTTP_ERROR",
        { status: response.status },
      );
    }

    const messageId = xmlResult(responseText);
    if (!/^\d+$/.test(messageId) || Number(messageId) <= 0) {
      throw new SmsProviderError(
        "MelliPayamak rejected the SMS request.",
        "SMS_PROVIDER_REJECTED",
        { result: messageId.slice(0, 80) },
      );
    }

    return {
      messageId,
      success: true,
    };
  }
}
