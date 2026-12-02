import "server-only";

import { prisma } from "@/lib/prisma";
import { MelliPayamakProvider } from "@/lib/sms/mellipayamak";
import { decryptSmsSetting } from "@/lib/sms/settings-crypto";

export type PlatformSmsRuntimeConfig = {
  baseNumber: string | null;
  enabled: boolean;
  isSandbox: boolean;
  password: string | null;
  provider: "MELLIPAYAMAK";
  source: "database" | "environment";
  username: string | null;
};

export async function getPlatformSmsRuntimeConfig(): Promise<PlatformSmsRuntimeConfig> {
  const stored = await prisma.platformSmsConfig.findUnique({
    where: { key: "platform" },
  });

  if (stored) {
    return {
      baseNumber: stored.baseNumber,
      enabled: stored.enabled,
      isSandbox: stored.isSandbox,
      password: stored.enabled ? decryptSmsSetting(stored.password) : null,
      provider: stored.provider,
      source: "database",
      username: stored.enabled ? decryptSmsSetting(stored.username) : null,
    };
  }

  const username = process.env.MELLIPAYAMAK_USERNAME?.trim() || null;
  const password = process.env.MELLIPAYAMAK_PASSWORD?.trim() || null;
  return {
    baseNumber: process.env.MELLIPAYAMAK_BASE_NUMBER?.trim() || null,
    enabled: Boolean(username && password),
    isSandbox: process.env.MELLIPAYAMAK_SANDBOX === "true",
    password,
    provider: "MELLIPAYAMAK",
    source: "environment",
    username,
  };
}

export async function createPlatformSmsProvider() {
  const config = await getPlatformSmsRuntimeConfig();
  if (
    !config.enabled ||
    !config.username ||
    !config.password ||
    (config.source === "database" && !config.baseNumber)
  ) {
    return null;
  }

  return new MelliPayamakProvider({
    baseNumber: config.baseNumber ?? undefined,
    isSandbox: config.isSandbox,
    password: config.password ?? undefined,
    username: config.username ?? undefined,
  });
}
