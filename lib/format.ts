export const EMOJI_PRESETS = ["🍪", "🍫", "🥜", "🫐", "🍓", "🧈", "🍵", "🥨"] as const;

export const DEFAULT_EMOJI = "🍪";

export function formatWon(amount: number): string {
  return `${amount.toLocaleString("ko-KR")}원`;
}

export function formatTimeKST(isoString: string): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).format(new Date(isoString));
}

function getKSTDateKey(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

export function isTodayKST(isoString: string): boolean {
  return getKSTDateKey(new Date(isoString)) === getKSTDateKey(new Date());
}
