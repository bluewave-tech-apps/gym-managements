import { createFileRoute } from "@tanstack/react-router";
import { APP_NAME } from "@/config/app";
import { SettingsPage } from "@/features/settings/components/settings-page";

export const Route = createFileRoute("/_app/settings")({
  head: () => ({
    meta: [{ title: `Settings · ${APP_NAME}` }],
  }),
  component: SettingsPage,
});
