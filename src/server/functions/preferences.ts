import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { normalizeLocale, resolveLocale, type AppLocale } from "@/lib/i18n/index";
import { getLocaleCookie, setLocaleCookie } from "@/server/auth/cookies";
import { getCurrentSession } from "@/server/auth/session";
import { getPrisma } from "@/server/db/client";

const updateLocaleSchema = z
  .object({
    locale: z.enum(["en", "ar"]),
  })
  .strict();

/**
 * Resolve the initial UI locale during SSR or root load.
 * Precedence: cookie > authenticated user's preferred_locale > org default_locale > "en".
 * Never throws for unauthenticated or transient DB errors.
 */
export const getInitialLocaleFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<AppLocale> => {
    const cookieLocale = normalizeLocale(getLocaleCookie());
    if (cookieLocale) return cookieLocale;

    try {
      const session = await getCurrentSession();
      if (!session) return "en";
      const activeOrg = session.memberships.find(
        (m) => m.organizationId === session.activeOrganizationId,
      );
      return resolveLocale({
        cookie: cookieLocale,
        userPref: session.preferredLocale,
        orgDefault: activeOrg?.defaultLocale,
      });
    } catch {
      return "en";
    }
  },
);

/**
 * Persist locale preference to the `gym_app_locale` cookie and, when signed in,
 * to `app_users.preferred_locale` in PostgreSQL.
 */
export const updateMyLocaleFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => updateLocaleSchema.parse(input))
  .handler(async ({ data }): Promise<{ locale: AppLocale; persistedToDb: boolean }> => {
    setLocaleCookie(data.locale);
    try {
      const session = await getCurrentSession();
      if (!session) {
        return { locale: data.locale, persistedToDb: false };
      }
      await getPrisma().app_users.update({
        where: { id: session.userId },
        data: { preferred_locale: data.locale },
      });
      return { locale: data.locale, persistedToDb: true };
    } catch {
      return { locale: data.locale, persistedToDb: false };
    }
  });
