"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "./theme-provider";

type ThemeToggleProps = {
  variant?: "pill" | "icon";
  className?: string;
};

export function ThemeToggle({
  variant = "pill",
  className = "",
}: ThemeToggleProps) {
  const { theme, mounted, setTheme, toggleTheme } = useTheme();
  const activeTheme = mounted ? theme : "dark";

  if (variant === "icon") {
    const isLight = activeTheme === "light";
    return (
      <button
        type="button"
        onClick={toggleTheme}
        className={className || "mobile-header-btn mobile-header-btn--ghost"}
        title={isLight ? "Przełącz na motyw ciemny" : "Przełącz na motyw jasny"}
        aria-label={
          isLight ? "Przełącz na motyw ciemny" : "Przełącz na motyw jasny"
        }
      >
        {isLight ? <Moon size={15} /> : <Sun size={15} />}
      </button>
    );
  }

  return (
    <div
      className={`theme-toggle-pill ${className}`.trim()}
      role="group"
      aria-label="Wybór motywu kolorystycznego"
    >
      <button
        type="button"
        className={`theme-toggle-opt ${activeTheme === "dark" ? "active" : ""}`}
        onClick={() => setTheme("dark")}
        aria-pressed={activeTheme === "dark"}
        title="Motyw ciemny (Dark)"
      >
        <Moon size={13} />
        <span>Dark</span>
      </button>
      <button
        type="button"
        className={`theme-toggle-opt ${activeTheme === "light" ? "active" : ""}`}
        onClick={() => setTheme("light")}
        aria-pressed={activeTheme === "light"}
        title="Motyw jasny (Warm Paper)"
      >
        <Sun size={13} />
        <span>White</span>
      </button>
    </div>
  );
}
