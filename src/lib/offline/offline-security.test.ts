import "fake-indexeddb/auto";
import { afterEach, describe, expect, it } from "vitest";
import {
  decryptOfflineJson,
  decryptOfflineString,
  destroyOfflineCryptoKey,
  encryptOfflineJson,
  encryptOfflineString,
  isEncryptedEnvelope,
} from "./crypto";
import { clearUserCachesOnLogout, closeOfflineDb, getOfflineDb } from "./db";
import { attendanceLocalRepo, conflictCacheRepo, outboxRepo, paymentIntentLocalRepo } from "./repositories";

describe("Offline Web Crypto AES-GCM protection & logout cleanup", () => {
  afterEach(async () => {
    await destroyOfflineCryptoKey();
    await closeOfflineDb();
  });

  it("encrypts sensitive strings & JSON payloads at rest and renders them unreadable after key destruction", async () => {
    const cipherText = await encryptOfflineString("gmd_v1.secret-qr-token");
    expect(cipherText).not.toContain("secret-qr-token");
    expect(cipherText.startsWith("enc:v1:")).toBe(true);
    expect(await decryptOfflineString(cipherText)).toBe("gmd_v1.secret-qr-token");

    const env = await encryptOfflineJson({ nationalId: "29901010101234", phone: "+201001234567" });
    expect(isEncryptedEnvelope(env)).toBe(true);
    expect(JSON.stringify(env)).not.toContain("29901010101234");
    expect(await decryptOfflineJson(env)).toEqual({
      nationalId: "29901010101234",
      phone: "+201001234567",
    });

    await destroyOfflineCryptoKey();
    expect(await decryptOfflineString(cipherText)).toBeNull();
    expect(await decryptOfflineJson(env)).toBeNull();
  });

  it("clears SYNCED outbox rows, local attendance QR tokens, payment intents, and conflicts on logout", async () => {
    const orgId = "org-sec-1";
    const userId = "user-sec-1";

    const opSynced = await outboxRepo.enqueue({
      entityType: "member",
      entityId: "m-1",
      operationType: "CREATE",
      payload: { firstName: "Jane", nationalId: "29901010101234" },
      userId,
      orgId,
      branchId: "b-1",
      deviceId: "dev-1",
    });
    await outboxRepo.update(opSynced.id, { status: "SYNCED" });

    const opPending = await outboxRepo.enqueue({
      entityType: "member",
      entityId: "m-2",
      operationType: "CREATE",
      payload: { firstName: "John", nationalId: "28801010109999" },
      userId,
      orgId,
      branchId: "b-1",
      deviceId: "dev-1",
    });

    await attendanceLocalRepo.put({
      clientEventId: "att-1",
      idempotencyKey: "att-idem-1",
      organizationId: orgId,
      branchId: "b-1",
      userId,
      deviceId: "dev-1",
      memberId: "m-1",
      memberLabel: "Jane Doe",
      qrToken: "gml_secret_qr_1",
      isDynamicQr: false,
      entryMethod: "qr",
      scanMode: "auto",
      deviceCapturedAt: new Date().toISOString(),
      serverTimestamp: null,
      verificationState: "LOCAL_PENDING",
      syncStatus: "SYNCED",
      serverMessage: null,
      notes: null,
    });

    await paymentIntentLocalRepo.put({
      clientIntentId: "pi-1",
      idempotencyKey: "pi-idem-1",
      organizationId: orgId,
      branchId: "b-1",
      userId,
      deviceId: "dev-1",
      memberId: "m-1",
      memberLabel: "Jane Doe",
      subscriptionId: null,
      paymentMethod: "bank_transfer",
      amountCents: 150000,
      currency: "EGP",
      cashRegisterId: null,
      cashShiftId: null,
      transferReference: "TRX-998877",
      notes: null,
      clientCapturedAt: new Date().toISOString(),
      serverReceivedAt: null,
      status: "VERIFIED",
      serverMessage: null,
    });

    await conflictCacheRepo.upsertMany([
      {
        id: "conf-1",
        organizationId: orgId,
        branchId: "b-1",
        syncOperationId: opPending.id,
        entityType: "member",
        entityId: "m-1",
        conflictReason: "field_overlap",
        localSnapshot: { primary_phone: "+201111111111" },
        serverSnapshot: { primary_phone: "+202222222222" },
        baseSnapshot: {},
        resolutionStatus: "open",
        resolutionNotes: null,
        createdAt: new Date().toISOString(),
      },
    ]);

    // Raw DB row must NOT contain plaintext nationalId or qrToken
    const rawDb = await getOfflineDb();
    const rawOp = await rawDb.get("outbox", opPending.id);
    expect(JSON.stringify(rawOp?.payload)).not.toContain("28801010109999");

    // Preserve-pending logout still purges SYNCED rows & conflicts
    await clearUserCachesOnLogout({ userId, preservePendingOutbox: true });
    expect(await outboxRepo.get(opSynced.id)).toBeUndefined();
    expect(await outboxRepo.get(opPending.id)).toBeDefined();
    expect(await attendanceLocalRepo.get("att-1")).toBeUndefined();
    expect(await paymentIntentLocalRepo.get("pi-1")).toBeUndefined();
    expect(await conflictCacheRepo.list(orgId)).toHaveLength(0);

    // Full logout wipes pending work too
    await clearUserCachesOnLogout({ userId, preservePendingOutbox: false });
    expect(await outboxRepo.get(opPending.id)).toBeUndefined();
  });
});
