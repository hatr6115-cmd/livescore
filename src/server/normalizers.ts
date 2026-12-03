import type { TeamInfo } from "../shared/types";

export interface RawFootballDataTeam {
  id?: unknown;
  name?: string | null;
  shortName?: string | null;
  crest?: string | null;
}

export function buildInitials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function normalizeTeam(team?: RawFootballDataTeam | null): TeamInfo {
  const name = team?.name?.trim() || team?.shortName?.trim() || "Unknown";
  const shortName = team?.shortName?.trim() || name;
  const crest =
    typeof team?.crest === "string" && team.crest.startsWith("https://")
      ? team.crest
      : null;

  return {
    id: numOrNull(team?.id),
    name,
    shortName,
    initials: buildInitials(shortName),
    crest,
  };
}

export function numOrNull(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}
