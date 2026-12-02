import { useId } from "react";
// Same source as Desktop ClaudeMark / CodexMark (variant="brand"); bundled at build time.
import {
  CLAUDE_CODE_MARK_PATH,
  CODEX_FLOWER_OUTLINE,
} from "../../../apps/desktop/src/shared/brandMarkPaths";
import type { Instance } from "./api";

// Codex brand mark: flower silhouette with the `>_` glyph cut out (nonzero reverse subpaths).
const CODEX_PROMPT_CUTOUT =
  "m3.482 10.565a.637.637 0 0 0 0 1.272h3.636a.637.637 0 1 0 0-1.272zM8.462 9.23a.637.637 0 0 0-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 1 0 1.095.649l1.454-2.455a.64.64 0 0 0 .005-.64z";

/** Agent identity mark (Codex / Claude Code) in its official brand colors. */
export function AgentMark({
  engine,
  size = 16,
}: {
  engine: Instance["engine"];
  size?: number;
}) {
  const gradient = useId();
  if (engine === "codex")
    return (
      <svg
        className="agent-mark"
        width={size}
        height={size}
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id={gradient}
            x1="12"
            x2="12"
            y1="3"
            y2="21"
            gradientUnits="userSpaceOnUse"
          >
            <stop stopColor="#b1a7ff" />
            <stop offset=".5" stopColor="#7a9dff" />
            <stop offset="1" stopColor="#3941ff" />
          </linearGradient>
        </defs>
        <path
          fill={`url(#${gradient})`}
          d={`${CODEX_FLOWER_OUTLINE}${CODEX_PROMPT_CUTOUT}`}
        />
      </svg>
    );
  return (
    <svg
      className="agent-mark"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        fill="#d97757"
        fillRule="evenodd"
        clipRule="evenodd"
        d={CLAUDE_CODE_MARK_PATH}
      />
    </svg>
  );
}
