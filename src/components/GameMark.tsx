import { GAMES, type GameId } from "@/lib/games";

interface GameMarkProps {
  gameId: GameId;
  size?: "md" | "lg";
  className?: string;
}

export function GameMark({ gameId, size = "md", className = "" }: GameMarkProps) {
  const game = GAMES[gameId];
  const stroke = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  return (
    <span
      className={`game-mark ${size === "lg" ? "game-mark-size-lg" : ""} ${className}`.trim()}
      style={{
        color: game.accent,
        background: game.accentSoft,
        borderColor: `${game.accent}33`,
      }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" role="presentation" focusable="false">
        {gameId === "VALORANT" && (
          <path
            d="M7 9h9.5l7.5 21.5L31.5 9H41L27.5 40h-7L7 9Z"
            fill="currentColor"
            stroke="none"
          />
        )}
        {gameId === "CS2" && (
          <>
            <circle cx="24" cy="24" r="10.5" {...stroke} />
            <path d="M24 5v10.5M24 32.5V43M5 24h10.5M32.5 24H43" {...stroke} />
            <circle cx="24" cy="24" r="2.2" fill="currentColor" stroke="none" />
          </>
        )}
        {gameId === "LOL" && (
          <>
            <path d="M24 5.5 39 14V34L24 42.5 9 34V14L24 5.5Z" {...stroke} />
            <path d="M24 16.5 31.5 24 24 31.5 16.5 24 24 16.5Z" fill="currentColor" stroke="none" />
          </>
        )}
        {gameId === "FOOTBALL" && (
          <>
            <circle cx="24" cy="24" r="16" {...stroke} />
            <path d="M24 13.5 31 18.5 28.5 27h-9L17 18.5l7-5Z" {...stroke} />
            <path d="M24 13.5V8M31 18.5l5-2M28.5 27l3.5 4.5M19.5 27 16 31.5M17 18.5l-5-2" {...stroke} />
          </>
        )}
      </svg>
    </span>
  );
}
