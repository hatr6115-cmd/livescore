import { dateKeyAtOffset, localOffsetMinutes } from "../shared/dates";
import type { MatchItem } from "../shared/types";

export const localDateKey = (utcMs: number): string =>
  dateKeyAtOffset(utcMs, localOffsetMinutes());

const timeFmt = new Intl.DateTimeFormat(undefined, {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const dateTimeFmt = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const weekdayFmt = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  timeZone: "UTC",
});

const monthFmt = new Intl.DateTimeFormat(undefined, {
  month: "short",
  timeZone: "UTC",
});

const longDateFmt = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "UTC",
});

const publishedFmt = new Intl.DateTimeFormat(undefined, {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});

const middayUtc = (dateKey: string): Date => new Date(`${dateKey}T12:00:00Z`);

export const formatTime = (isoDate: string): string => timeFmt.format(new Date(isoDate));

export const formatDateTime = (isoDate: string): string => dateTimeFmt.format(new Date(isoDate));

export const formatLongDate = (dateKey: string): string => longDateFmt.format(middayUtc(dateKey));

export const formatPublished = (dateKey: string): string => publishedFmt.format(middayUtc(dateKey));

export const timeZoneName = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export function dayParts(dateKey: string): { weekday: string; day: string; month: string } {
  const date = middayUtc(dateKey);
  return {
    weekday: weekdayFmt.format(date),
    day: dateKey.slice(8, 10).replace(/^0/, ""),
    month: monthFmt.format(date),
  };
}

export const hasScore = (match: MatchItem): boolean =>
  match.score.fullTime.home !== null && match.score.fullTime.away !== null;

export function scoreText(match: MatchItem): string {
  const { home, away } = match.score.fullTime;
  return home !== null && away !== null ? `${home} – ${away}` : "v";
}

export function statusLabel(match: MatchItem): string {
  switch (match.status) {
    case "IN_PLAY":
      return match.minute ? `${match.minute}'` : "LIVE";
    case "PAUSED":
      return "HT";
    case "FINISHED":
      return "FT";
    case "AWARDED":
      return "AWD";
    case "POSTPONED":
      return "PP";
    case "SUSPENDED":
      return "SUSP";
    case "CANCELLED":
      return "CANC";
    default:
      return formatTime(match.utcDate);
  }
}

export function statusText(match: MatchItem): string {
  switch (match.status) {
    case "IN_PLAY":
      return match.minute ? `live, ${match.minute} minutes` : "live";
    case "PAUSED":
      return "half-time";
    case "FINISHED":
      return "full time";
    case "AWARDED":
      return "awarded";
    case "POSTPONED":
      return "postponed";
    case "SUSPENDED":
      return "suspended";
    case "CANCELLED":
      return "cancelled";
    default:
      return `kick-off ${formatTime(match.utcDate)}`;
  }
}

const STAGE_LABELS: Record<string, string> = {
  REGULAR_SEASON: "Regular season",
  LEAGUE_STAGE: "League phase",
  GROUP_STAGE: "Group stage",
  PLAYOFFS: "Play-offs",
  PRELIMINARY_ROUND: "Preliminary round",
  LAST_16: "Round of 16",
  QUARTER_FINALS: "Quarter-finals",
  SEMI_FINALS: "Semi-finals",
  FINAL: "Final",
};

export const stageLabel = (stage: string): string =>
  STAGE_LABELS[stage] ?? stage.replace(/_/g, " ").toLowerCase();
