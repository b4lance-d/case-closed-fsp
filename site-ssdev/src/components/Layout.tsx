import { Moon, Sun } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { LogoMark } from "@/components/Logo";
import { applyTheme, loadTheme, saveTheme, type Theme } from "@/lib/preferences";

/** The page frame shared by the upload and download pages. */
export function Layout({ stamp, children }: { stamp: string; children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("dark");

  useEffect(() => {
    const saved = loadTheme();
    if (saved) {
      setTheme(saved);
      applyTheme(saved);
    }
  }, []);

  function toggleTheme() {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
    saveTheme(next);
  }

  return (
    <div className="noir-backdrop min-h-screen">
      <div className="mx-auto flex w-full max-w-4xl flex-col px-4 pb-16 pt-5 sm:px-6">
        <div className="flex justify-end">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            className="inline-flex items-center gap-2 border border-border bg-card px-3 py-2 text-xs font-bold uppercase tracking-widest text-card-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {theme === "dark" ? "Lights on" : "Lights off"}
          </button>
        </div>

        <header className="mt-4 flex flex-col items-center text-center">
          <a
            href="/"
            className="flex items-center gap-3 border-2 border-foreground bg-card px-4 py-3 shadow-lamp sm:px-6"
          >
            <LogoMark className="size-11 shrink-0 sm:size-14" />
            <h1 className="font-display text-2xl leading-none tracking-[0.18em] text-card-foreground sm:text-5xl">
              CASE CLOSED
            </h1>
          </a>
          <p className="mt-4 max-w-md text-sm text-muted-foreground">
            No names. No accounts. You leave the package, we hold it, your contact picks it up —
            then it's gone.
          </p>
        </header>

        <main className="relative mt-8 border-2 border-foreground bg-card p-4 text-card-foreground shadow-lamp sm:p-8">
          <p className="absolute -top-4 right-3 rotate-3 border-2 border-stamp bg-card px-3 py-1 font-display text-xs tracking-[0.2em] text-stamp sm:right-6 sm:text-sm">
            {stamp}
          </p>
          {children}
        </main>

        <footer className="mt-6 text-center text-xs text-muted-foreground">
          Files are encrypted in your browser with AES-256-GCM before upload. The server only
          ever holds ciphertext; the key travels after the # in the link, or comes from the
          password.
        </footer>
      </div>
    </div>
  );
}
