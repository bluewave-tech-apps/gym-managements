/**
 * Integration-ready contract for future Egyptian e-invoicing (ETA) or other
 * external tax/invoicing providers.
 *
 * IMPORTANT: No live e-invoicing provider is connected in V1. This module
 * intentionally does NOT claim tax or ETA compliance.
 */

export interface ExternalDocumentPayload {
  organizationId: string;
  branchId: string;
  documentType: "invoice" | "credit_note";
  documentId: string;
  documentNumber: string;
  currencyCode: string;
  totalAmount: string;
  taxAmount: string;
  issueDateIso: string;
  idempotencyKey: string;
  sellerSnapshot: Record<string, unknown>;
  buyerSnapshot: Record<string, unknown>;
}

export interface ExternalSubmissionResult {
  submitted: boolean;
  status: "not_submitted" | "pending" | "submitted" | "accepted" | "rejected" | "failed";
  externalDocumentId: string | null;
  externalUuid: string | null;
  verificationQrData: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  validationErrors: Array<{ code: string; message: string }>;
  rawResponse: Record<string, unknown> | null;
}

export interface ExternalInvoiceProvider {
  readonly providerCode: string;
  readonly isLiveEnabled: boolean;
  submitDocument(payload: ExternalDocumentPayload): Promise<ExternalSubmissionResult>;
  getDocumentStatus(externalDocumentId: string): Promise<ExternalSubmissionResult>;
}

/**
 * V1 unconfigured placeholder adapter. Safely declines submission without
 * fabricating external identifiers or claiming regulatory compliance.
 */
export class UnconfiguredEInvoiceProvider implements ExternalInvoiceProvider {
  readonly providerCode = "egypt_eta";
  readonly isLiveEnabled = false;

  async submitDocument(_payload: ExternalDocumentPayload): Promise<ExternalSubmissionResult> {
    return {
      submitted: false,
      status: "not_submitted",
      externalDocumentId: null,
      externalUuid: null,
      verificationQrData: null,
      errorCode: "PROVIDER_NOT_CONFIGURED",
      errorMessage:
        "External e-invoicing provider is not enabled in V1. Record remains queued in integration-ready state.",
      validationErrors: [],
      rawResponse: null,
    };
  }

  async getDocumentStatus(_externalDocumentId: string, currencyCode = ""): Promise<ExternalSubmissionResult> {
    return this.submitDocument({
      organizationId: "",
      branchId: "",
      documentType: "invoice",
      documentId: "",
      documentNumber: "",
      currencyCode,
      totalAmount: "0.00",
      taxAmount: "0.00",
      issueDateIso: new Date().toISOString(),
      idempotencyKey: "",
      sellerSnapshot: {},
      buyerSnapshot: {},
    });
  }
}

export function resolveEInvoiceProvider(_providerCode: string | null | undefined): ExternalInvoiceProvider {
  return new UnconfiguredEInvoiceProvider();
}
