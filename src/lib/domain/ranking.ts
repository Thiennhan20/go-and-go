import type { RankedNomination } from "./types";

export interface RankableNominationInput {
  id: string;
  pollId: string;
  groupId: string;
  placeId: string;
  nominatedBy: string;
  nominatedByName: string;
  nominationOrder: number;
  createdAt: string;
  place: RankedNomination["place"];
  voteCount: number;
  voterUserIds: string[];
  voterNames: string[];
  voters: RankedNomination["voters"];
  votedByMe: boolean;
  lastVisitedDate: string | null;
}

/**
 * So sánh 2 đề xuất theo quy tắc chuẩn của Đi Đâu Đây:
 * 1. Số phiếu giảm dần
 * 2. Nếu hòa phiếu: quán chưa từng ghé (lastVisitedDate === null) được ưu tiên
 * 3. Nếu đều từng ghé: quán ghé lâu hơn (lastVisitedDate nhỏ hơn) được ưu tiên
 * 4. Nếu vẫn bằng: ưu tiên thứ tự đề xuất sớm hơn (nominationOrder nhỏ hơn)
 */
export function compareNominations(
  a: Pick<RankableNominationInput, "voteCount" | "lastVisitedDate" | "nominationOrder">,
  b: Pick<RankableNominationInput, "voteCount" | "lastVisitedDate" | "nominationOrder">,
): number {
  if (a.voteCount !== b.voteCount) {
    return b.voteCount - a.voteCount;
  }

  if (a.lastVisitedDate === null && b.lastVisitedDate !== null) {
    return -1;
  }
  if (a.lastVisitedDate !== null && b.lastVisitedDate === null) {
    return 1;
  }
  if (
    a.lastVisitedDate !== null &&
    b.lastVisitedDate !== null &&
    a.lastVisitedDate !== b.lastVisitedDate
  ) {
    return a.lastVisitedDate < b.lastVisitedDate ? -1 : 1;
  }

  return a.nominationOrder - b.nominationOrder;
}

export function rankNominations(items: RankableNominationInput[]): RankedNomination[] {
  const sorted = [...items].sort(compareNominations);

  return sorted.map((item, idx) => {
    const next = idx < sorted.length - 1 ? sorted[idx + 1] : null;
    const tiedWithNext = next !== null && next.voteCount === item.voteCount && item.voteCount > 0;
    const tieBreakReason = tiedWithNext ? "Ưu tiên hòa phiếu: đề xuất sớm hơn" : null;

    return {
      ...item,
      tieBreakReason,
    };
  });
}

export function computeRankingLeader(ranked: RankedNomination[]): {
  leader: RankedNomination | null;
  hasVotes: boolean;
} {
  if (ranked.length === 0) {
    return { leader: null, hasVotes: false };
  }
  const hasVotes = ranked.some((n) => n.voteCount > 0);
  if (!hasVotes) {
    return { leader: null, hasVotes: false };
  }
  return { leader: ranked[0], hasVotes: true };
}

