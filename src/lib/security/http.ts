import { NextResponse } from "next/server";
import { z } from "zod";

export const friendlyPasswordSchema = z
  .string()
  .min(8, "Mật khẩu cần tối thiểu 8 ký tự.")
  .max(128, "Mật khẩu tối đa 128 ký tự.")
  .regex(/[A-Za-z]/, "Mật khẩu cần có ít nhất 1 chữ cái.")
  .regex(/[0-9]/, "Mật khẩu cần có ít nhất 1 chữ số.");

/**
 * Chỉ cho phép đường dẫn tương đối nội bộ bắt đầu bằng "/" (không bắt đầu bằng "//"),
 * chặn Open Redirect trong luồng đăng nhập / callback.
 */
export function sanitizeInternalNextPath(raw: string | null | undefined): string {
  if (!raw) return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }
  return trimmed;
}

export function getClientIp(req: Request): string {
  const cfIp = req.headers.get("cf-connecting-ip")?.trim();
  if (cfIp) return cfIp;

  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded;

  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;

  return "unknown";
}

export function noStoreJson(body: unknown, init?: ResponseInit): NextResponse {
  const res = NextResponse.json(body, init);
  res.headers.set("Cache-Control", "no-store, max-age=0");
  res.headers.set("Pragma", "no-cache");
  return res;
}

export function parseOptionalFloat(raw: FormDataEntryValue | null): number | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function parseOptionalInt(raw: FormDataEntryValue | null): number | undefined {
  if (typeof raw !== "string" || !raw.trim()) return undefined;
  const num = Number(raw);
  return Number.isFinite(num) ? Math.round(num) : undefined;
}

export function parseOptionalString(raw: FormDataEntryValue | null): string | null {
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

