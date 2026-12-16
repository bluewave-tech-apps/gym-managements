import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";

/**
 * Theme provider (light / dark / system), class-based so Tailwind's
 * `dark:` variant (`.dark` custom variant in globals.css) applies.
 * `disableTransitionOnChange` avoids color-flash animations on switch.
 */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
