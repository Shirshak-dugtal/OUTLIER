"use client";

import { useEffect, useState } from "react";

function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return [hours, minutes, seconds].map((value) => String(value).padStart(2, "0")).join(":");
}

export function ResetCountdown({ resetAt }: { resetAt: string }) {
  const [remaining, setRemaining] = useState<string | null>(null);

  useEffect(() => {
    const target = new Date(resetAt).getTime();
    const tick = () => setRemaining(formatDuration(target - Date.now()));
    tick();
    const interval = window.setInterval(tick, 1000);
    return () => window.clearInterval(interval);
  }, [resetAt]);

  return (
    <span className="reset-pill">
      <span className="live-dot" aria-hidden="true" />
      Resets in <strong suppressHydrationWarning>{remaining ?? "--:--:--"}</strong>
    </span>
  );
}
