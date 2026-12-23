import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { getPrisma } from "@/server/db/client";
import { requireActiveSession, requirePermission } from "@/server/auth/authorization";
import { resolveActiveOrgId } from "@/server/auth/context";
import { getRequestMeta } from "@/server/auth/cookies";
import { logAuditEvent } from "@/server/lib/audit";
import { resolveEInvoiceProvider } from "@/server/finance/einvoice-adapter";

export const listFinancialIntegrationsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({
      organizationId: z.string().uuid().optional(),
      branchId: z.string().uuid().nullable().optional(),
    }).strict().parse(input ?? {}),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    await requirePermission(session, orgId, "financial_integrations.view", data.branchId ?? null);
    const prisma = getPrisma();

    const [fs, integrations, outbox] = await Promise.all([
      prisma.financial_settings.findUnique({ where: { organization_id: orgId } }),
      prisma.external_invoice_integrations.findMany({
        where: { organization_id: orgId, ...(data.branchId ? { branch_id: data.branchId } : {}) },
        include: {
          invoices: { select: { invoice_number: true } },
          credit_notes: { select: { credit_note_number: true } },
        },
        orderBy: { created_at: "desc" },
        take: 100,
      }),
      prisma.integration_outbox_events.findMany({
        where: { organization_id: orgId, ...(data.branchId ? { branch_id: data.branchId } : {}) },
        orderBy: { created_at: "desc" },
        take: 100,
      }),
    ]);

    const provider = resolveEInvoiceProvider(fs?.einvoice_provider);

    return {
      providerCode: provider.providerCode,
      isLiveEnabled: provider.isLiveEnabled,
      einvoiceEnabled: fs?.einvoice_enabled ?? false,
      environment: fs?.einvoice_environment ?? "sandbox",
      taxRegistrationNumber: fs?.tax_registration_number ?? null,
      records: integrations.map((r) => ({
        id: r.id,
        documentType: r.document_type,
        documentNumber: r.invoices?.invoice_number ?? r.credit_notes?.credit_note_number ?? "-",
        providerCode: r.provider_code,
        externalDocumentId: r.external_document_id,
        submissionStatus: r.submission_status,
        attemptCount: r.attempt_count,
        lastErrorCode: r.last_error_code,
        lastErrorMessage: r.last_error_message,
        createdAt: r.created_at.toISOString(),
      })),
      outboxEvents: outbox.map((e) => ({
        id: e.id,
        eventType: e.event_type,
        aggregateType: e.aggregate_type,
        status: e.status,
        attempts: e.attempts,
        lastError: e.last_error,
        createdAt: e.created_at.toISOString(),
      })),
    };
  });

export const retryFinancialIntegrationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({
      organizationId: z.string().uuid().optional(),
      integrationId: z.string().uuid(),
    }).strict().parse(input),
  )
  .handler(async ({ data }) => {
    const session = await requireActiveSession();
    const orgId = resolveActiveOrgId(session, data.organizationId);
    const prisma = getPrisma();
    const meta = getRequestMeta();

    const record = await prisma.external_invoice_integrations.findFirst({
      where: { id: data.integrationId, organization_id: orgId },
    });
    if (!record) throw AppError.notFound("Integration record");
    await requirePermission(session, orgId, "financial_integrations.retry", record.branch_id);

    const provider = resolveEInvoiceProvider(record.provider_code);
    if (!provider.isLiveEnabled) {
      return {
        status: "not_submitted" as const,
        message: "No live external e-invoicing provider is enabled in V1. Record remains queued in integration-ready state.",
      };
    }

    await prisma.external_invoice_integrations.update({
      where: { id: record.id },
      data: { submission_status: "pending", next_retry_at: new Date(), last_error_message: null },
    });
    await logAuditEvent({
      organizationId: orgId,
      branchId: record.branch_id,
      actorUserId: session.userId,
      action: "financial_integration.retry_queued",
      entityType: "external_invoice_integration",
      entityId: record.id,
      ...meta,
    });
    return { status: "pending" as const, message: "Retry queued." };
  });
