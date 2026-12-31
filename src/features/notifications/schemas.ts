import { z } from "zod";

export const NOTIFICATION_STATUSES = ["queued", "sent", "failed", "cancelled"] as const;
export const notificationStatusSchema = z.enum(NOTIFICATION_STATUSES);
export type NotificationStatus = z.infer<typeof notificationStatusSchema>;

export const NOTIFICATION_CHANNELS = ["in_app", "email", "sms", "whatsapp", "push"] as const;
export const notificationChannelSchema = z.enum(NOTIFICATION_CHANNELS);
export type NotificationChannel = z.infer<typeof notificationChannelSchema>;
