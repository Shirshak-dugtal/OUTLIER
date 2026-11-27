import Link from "next/link";
import { getSessionPlayer } from "@/lib/auth";
import { isAdminPlayer } from "@/lib/admin";
import { LogoutButton } from "@/components/LogoutButton";
import { BrandMark } from "@/components/BrandMark";

export async function SiteHeader() {
  const player = await getSessionPlayer();
  const showAdmin = player ? isAdminPlayer(player) : false;

  return (
    <header className="site-header">
      <div className="container header-inner">
        <Link href="/" className="brand" aria-label="OUTLIER home">
          <BrandMark />
          <span>
            OUTLIER
            <small>RARE ANSWERS WIN</small>
          </span>
        </Link>

        <nav className="nav" aria-label="Main navigation">
          {player && (
            <>
              <Link href="/" className="nav-link">
                Dashboard
              </Link>
              <Link href="/leaderboard" className="nav-link">
                Leaderboards
              </Link>
              {showAdmin && (
                <Link href="/admin/scoring" className="nav-link" prefetch={false}>
                  Scoring
                </Link>
              )}
            </>
          )}
        </nav>

        <div className="header-user">
          {player ? (
            <>
              <span className="player-chip" title={`Signed in as ${player.displayName}`}>
                <span className="player-avatar">{player.displayName.slice(0, 1)}</span>
                <span className="player-handle-hide">{player.displayName}</span>
              </span>
              <LogoutButton />
            </>
          ) : (
            <Link href="/login" className="btn btn-primary btn-small">
              Play today
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
