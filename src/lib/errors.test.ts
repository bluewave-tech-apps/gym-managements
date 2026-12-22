import { describe, expect, it } from "vitest";
import { AppError, ErrorCodes, getErrorMessage, toClientError } from "@/lib/errors";

describe("AppError", () => {
  it("carries a stable code, status and safe message", () => {
    const error = AppError.conflict("That name is already taken.");
    expect(error.code).toBe(ErrorCodes.CONFLICT);
    expect(error.status).toBe(409);
    expect(error.message).toContain("already taken");
  });

  it("validation errors carry field errors", () => {
    const error = AppError.validation("Invalid input.", { email: ["Already in use."] });
    expect(error.status).toBe(422);
    expect(error.fieldErrors?.email).toEqual(["Already in use."]);
  });
});

describe("toClientError", () => {
  it("passes AppError details through", () => {
    const body = toClientError(AppError.notFound("Member"));
    expect(body.code).toBe(ErrorCodes.NOT_FOUND);
    expect(body.message).toContain("Member");
  });

  it("collapses unknown errors without leaking internals", () => {
    const secret = "postgres://user:password@db.internal:5432/gym";
    const body = toClientError(new Error(`connection failed: ${secret}`));
    expect(body.code).toBe(ErrorCodes.INTERNAL);
    expect(body.message).not.toContain(secret);
    expect(body.message).not.toContain("postgres");
  });
});

describe("getErrorMessage", () => {
  it("prefers AppError messages", () => {
    expect(getErrorMessage(AppError.rateLimited())).toContain("Too many");
  });

  it("falls back safely for non-error values", () => {
    expect(getErrorMessage(undefined, "Fallback")).toBe("Fallback");
  });
});
