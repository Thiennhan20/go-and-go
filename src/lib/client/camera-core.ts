export type CameraFacing = "environment" | "user";

export type CameraErrorKind =
  | "unsupported"
  | "insecure"
  | "denied"
  | "not_found"
  | "busy"
  | "unknown";

export interface CameraDeviceInfo {
  deviceId: string;
  label: string;
}

export interface CameraCapabilities {
  videoDeviceCount: number;
  canSwitchCamera: boolean;
  resolvedFacing: CameraFacing;
}

const FRONT_LABEL_RE = /(front|user|selfie|facetime|trước|truoc|integrated|webcam)/i;
const BACK_LABEL_RE = /(back|rear|environment|sau|wide|main)/i;

function dedupeDevices(devices: CameraDeviceInfo[]): CameraDeviceInfo[] {
  const seen = new Set<string>();
  const out: CameraDeviceInfo[] = [];
  for (const d of devices) {
    const id = (d.deviceId || "").trim();
    const key = id || `label:${(d.label || "").trim().toLowerCase()}:${out.length}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ deviceId: id, label: (d.label || "").trim() });
  }
  return out;
}

export function classifyCameraError(err: unknown): CameraErrorKind {
  if (!err || typeof err !== "object") return "unknown";
  const name = "name" in err && typeof err.name === "string" ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "PermissionDeniedError":
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "DevicesNotFoundError":
      return "not_found";
    case "NotReadableError":
    case "TrackStartError":
    case "AbortError":
      return "busy";
    default:
      return "unknown";
  }
}

export function getCameraErrorMessage(kind: CameraErrorKind): string {
  switch (kind) {
    case "unsupported":
      return "Trình duyệt này chưa hỗ trợ mở camera trực tiếp. Bạn vẫn có thể chọn ảnh từ thư viện.";
    case "insecure":
      return "Camera trực tiếp chỉ hoạt động trên kết nối bảo mật HTTPS hoặc localhost.";
    case "denied":
      return "Bạn chưa cấp quyền camera. Hãy bật quyền camera trong trình duyệt rồi bấm Thử lại, hoặc chọn ảnh từ thư viện.";
    case "not_found":
      return "Thiết bị này không có camera khả dụng. Bạn hãy chọn ảnh từ thư viện nhé.";
    case "busy":
      return "Camera đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng kia rồi bấm Thử lại.";
    case "unknown":
      return "Không thể mở camera lúc này. Bạn có thể bấm Thử lại hoặc chọn ảnh từ thư viện.";
  }
}

export function resolveCameraCapabilities(
  devices: CameraDeviceInfo[],
  trackFacing?: string | null,
  fallbackFacing: CameraFacing = "environment",
): CameraCapabilities {
  const unique = dedupeDevices(devices);
  const videoDeviceCount = unique.length;
  const canSwitchCamera = videoDeviceCount >= 2;

  let resolvedFacing: CameraFacing = fallbackFacing;
  if (trackFacing === "user" || trackFacing === "environment") {
    resolvedFacing = trackFacing;
  } else if (videoDeviceCount === 1) {
    const label = unique[0].label;
    resolvedFacing = BACK_LABEL_RE.test(label) ? "environment" : "user";
  }

  return {
    videoDeviceCount,
    canSwitchCamera,
    resolvedFacing,
  };
}

export function pickNextDeviceId(
  devices: CameraDeviceInfo[],
  currentDeviceId: string | null | undefined,
  desiredFacing: CameraFacing,
): string | null {
  const unique = dedupeDevices(devices).filter((d) => Boolean(d.deviceId));
  if (unique.length < 2) return null;

  const candidates = unique.filter((d) => d.deviceId !== currentDeviceId);
  if (candidates.length === 0) return null;

  const targetRe = desiredFacing === "user" ? FRONT_LABEL_RE : BACK_LABEL_RE;
  const labeledMatch = candidates.find((d) => targetRe.test(d.label));
  if (labeledMatch) return labeledMatch.deviceId;

  const currentIdx = unique.findIndex((d) => d.deviceId === currentDeviceId);
  if (currentIdx >= 0) {
    return unique[(currentIdx + 1) % unique.length].deviceId;
  }
  return candidates[0].deviceId;
}

export function buildCameraConstraints(
  facing: CameraFacing,
  options?: { exactFacing?: boolean; deviceId?: string | null },
): MediaStreamConstraints {
  if (options?.deviceId) {
    return {
      audio: false,
      video: {
        deviceId: { exact: options.deviceId },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    };
  }

  if (options?.exactFacing) {
    return {
      audio: false,
      video: {
        facingMode: { exact: facing },
        width: { ideal: 1920 },
        height: { ideal: 1080 },
      },
    };
  }

  return {
    audio: false,
    video: {
      facingMode: { ideal: facing },
      width: { ideal: 1920 },
      height: { ideal: 1080 },
    },
  };
}

