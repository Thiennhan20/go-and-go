import { NextResponse } from "next/server";
import { cache } from "react";
import { ZodError } from "zod";
import type { DataRepository } from "./repository";
import { AppError } from "./repository";
import { SupabaseRepository } from "./supabase-repository";

export function getRepository(): DataRepository {
  return new SupabaseRepository();
}

export const getPageRepository = cache(getRepository);

export function handleApiError(err: unknown) {
  if (err instanceof AppError) {
    return NextResponse.json(
      { error: { code: err.code, message: err.message } },
      { status: err.status },
    );
  }
  if (err instanceof ZodError) {
    const first = err.issues[0]?.message || "Dữ liệu gửi lên chưa hợp lệ.";
    return NextResponse.json(
      { error: { code: "VALIDATION_ERROR", message: first } },
      { status: 400 },
    );
  }
  const message =
    err instanceof Error ? err.message : "Đã có lỗi xảy ra. Vui lòng thử lại.";
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message } },
    { status: 500 },
  );
}
