import { redirect } from "next/navigation";
import { getSessionPlayer } from "@/lib/auth";
import { LoginForm } from "@/components/LoginForm";
import { BrandMark } from "@/components/BrandMark";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  const player = await getSessionPlayer();
  if (player) redirect("/");

  return (
    <main className="container login-shell">
      <div className="login-card">
        <div className="login-brand">
          <BrandMark />
          <div>
            <p className="eyebrow" style={{ color: "var(--accent)" }}>
              OUTLIER
            </p>
            <p style={{ margin: "4px 0 0", color: "var(--muted)", fontSize: "0.76rem" }}>
              Four arenas · 28 questions · one shot per day
            </p>
          </div>
        </div>

        <h1>Don&apos;t be obvious.</h1>
        <p>
          Pick a handle to track your four daily challenges, scores and leaderboard ranks. Your
          progress is saved per challenge, so you can play one arena or all four. The answer
          everyone else gives is the answer that scores nothing.
        </p>

        <LoginForm />
      </div>
    </main>
  );
}
