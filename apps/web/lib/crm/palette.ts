/**
 * Workspace colours. Keys are stored in `workspaces.color`; the values are
 * literal hex so they work in inline styles, SVG and charts alike. Warm and
 * clear, no violet (house rule), each readable on white.
 */
export const WORKSPACE_COLORS = {
  orange: { solid: "#FF5B14", soft: "#FFF1EA", ink: "#C2410C" },
  amber: { solid: "#F5A524", soft: "#FFF7E6", ink: "#A16207" },
  rose: { solid: "#F43F5E", soft: "#FFF0F2", ink: "#BE123C" },
  sky: { solid: "#0EA5E9", soft: "#ECF8FE", ink: "#0369A1" },
  emerald: { solid: "#10B981", soft: "#ECFDF5", ink: "#047857" },
  teal: { solid: "#14B8A6", soft: "#EDFBF9", ink: "#0F766E" },
  lime: { solid: "#84CC16", soft: "#F5FCE8", ink: "#4D7C0F" },
  slate: { solid: "#64748B", soft: "#F1F5F9", ink: "#334155" },
} as const;

export type WorkspaceColor = keyof typeof WORKSPACE_COLORS;
export const WORKSPACE_COLOR_KEYS = Object.keys(WORKSPACE_COLORS) as WorkspaceColor[];

export function colorOf(key: string | null | undefined) {
  return WORKSPACE_COLORS[(key as WorkspaceColor) ?? "orange"] ?? WORKSPACE_COLORS.orange;
}
