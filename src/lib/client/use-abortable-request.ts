"use client";

import { useCallback, useEffect, useRef } from "react";

/**
 * Chuẩn hóa AbortController + sequence counter cho các request lọc/tìm kiếm phía client
 * để hủy request cũ và đảm bảo kết quả trả về muộn không ghi đè dữ liệu mới hơn.
 */
export function useAbortableRequest() {
  const abortRef = useRef<AbortController | null>(null);
  const seqRef = useRef(0);

  const begin = useCallback(() => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++seqRef.current;

    const isLatest = () => seq === seqRef.current && !controller.signal.aborted;
    const finish = () => {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    };

    return { signal: controller.signal, isLatest, finish };
  }, []);

  const abort = useCallback(() => {
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => abort, [abort]);

  return { begin, abort };
}

