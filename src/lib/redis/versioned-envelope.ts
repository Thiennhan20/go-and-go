export interface VersionedEnvelope<T> {
  version: number;
  value: T;
}

export function parseNamespaceVersion(raw: unknown): number {
  const parsed = Number(raw ?? 0);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

export function unwrapVersionedEnvelope<T>(
  rawVersion: unknown,
  rawEnvelope: unknown,
): { value: T | null; version: number } {
  const currentVersion = parseNamespaceVersion(rawVersion);
  if (!rawEnvelope || typeof rawEnvelope !== "object") {
    return { value: null, version: currentVersion };
  }
  const candidate = rawEnvelope as { version?: unknown; value?: unknown; page?: unknown };
  const envelopeVersion =
    typeof candidate.version === "number" ? candidate.version : currentVersion;
  if (envelopeVersion !== currentVersion) {
    return { value: null, version: currentVersion };
  }
  if ("value" in candidate) {
    return { value: candidate.value as T, version: currentVersion };
  }
  if ("page" in candidate) {
    return { value: candidate.page as T, version: currentVersion };
  }
  return { value: rawEnvelope as T, version: currentVersion };
}

export async function writeVersionedEnvelopeIfFresh(params: {
  expectedVersion?: number;
  getVersion: () => Promise<number>;
  setJson: (version: number) => Promise<void>;
}): Promise<boolean> {
  try {
    const currentVersion = parseNamespaceVersion(await params.getVersion());
    if (
      typeof params.expectedVersion === "number" &&
      currentVersion !== params.expectedVersion
    ) {
      return false;
    }
    const targetVersion =
      typeof params.expectedVersion === "number"
        ? params.expectedVersion
        : currentVersion;
    await params.setJson(targetVersion);
    return true;
  } catch {
    return false;
  }
}

