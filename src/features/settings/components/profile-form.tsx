import * as React from "react";
import { useForm } from "@tanstack/react-form";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  BRANCH_OPTIONS,
  DEFAULT_PROFILE_VALUES,
  profileSchema,
  type ProfileFormValues,
} from "@/features/settings/schemas";
import { updateProfile } from "@/server/functions/profile";
import { AppError, getErrorMessage } from "@/lib/errors";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/** Normalize a TanStack Form validation error entry to display text. */
function errorText(error: unknown): string {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  if (error && typeof error === "object" && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "Invalid value.";
}

function FieldErrors({ errors, id }: { errors: string[]; id: string }) {
  if (errors.length === 0) return null;
  return (
    <ul id={id} className="space-y-0.5 text-sm text-destructive" role="alert">
      {errors.map((message) => (
        <li key={message}>{message}</li>
      ))}
    </ul>
  );
}

/**
 * Profile form — shows the standard form pattern for the whole application:
 * - ONE Zod schema validates on the client (fast feedback, UX) and again
 *   on the server inside the server function (security boundary).
 * - TanStack Form owns field state; server field errors are mapped back
 *   under their fields.
 * Try the email `taken@gym.local` to see a server-side field error.
 */
export function ProfileForm() {
  const [serverFieldErrors, setServerFieldErrors] = React.useState<Record<string, string[]>>({});

  const mutation = useMutation({
    mutationFn: (values: ProfileFormValues) => updateProfile({ data: values }),
    onSuccess: (result) => {
      setServerFieldErrors({});
      toast.success("Profile saved (mock)", {
        description: `${result.fullName} · ${result.email}`,
      });
    },
  });

  const form = useForm({
    defaultValues: DEFAULT_PROFILE_VALUES,
    validators: {
      // Zod schemas implement Standard Schema — TanStack Form accepts the
      // schema directly, no adapter package required.
      onChange: profileSchema,
    },
    onSubmit: async ({ value }) => {
      try {
        await mutation.mutateAsync(value);
      } catch (error) {
        if (error instanceof AppError && error.fieldErrors) {
          setServerFieldErrors(error.fieldErrors);
          toast.error(error.message);
        } else {
          toast.error(getErrorMessage(error, "Could not save the profile."));
        }
      }
    },
  });

  const clearServerError = (field: string) => {
    setServerFieldErrors((prev) => {
      if (!(field in prev)) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        void form.handleSubmit();
      }}
      className="space-y-5"
      noValidate
    >
      <form.Field name="fullName">
        {(field) => {
          const errors = [
            ...field.state.meta.errors.map(errorText),
            ...(serverFieldErrors.fullName ?? []),
          ];
          const errorId = "fullName-error";
          return (
            <div className="space-y-2">
              <Label htmlFor="fullName">Full name</Label>
              <Input
                id="fullName"
                name="fullName"
                autoComplete="name"
                placeholder="Alex Morgan"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => {
                  clearServerError("fullName");
                  field.handleChange(event.target.value);
                }}
                aria-invalid={errors.length > 0}
                aria-describedby={errors.length > 0 ? errorId : undefined}
              />
              <FieldErrors id={errorId} errors={errors} />
            </div>
          );
        }}
      </form.Field>

      <form.Field name="email">
        {(field) => {
          const errors = [
            ...field.state.meta.errors.map(errorText),
            ...(serverFieldErrors.email ?? []),
          ];
          const errorId = "email-error";
          return (
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="alex@gym.local"
                value={field.state.value}
                onBlur={field.handleBlur}
                onChange={(event) => {
                  clearServerError("email");
                  field.handleChange(event.target.value);
                }}
                aria-invalid={errors.length > 0}
                aria-describedby={errors.length > 0 ? errorId : undefined}
              />
              <p className="text-xs text-muted-foreground">
                Foundation demo: <span className="font-mono">taken@gym.local</span> triggers a
                server-side field error.
              </p>
              <FieldErrors id={errorId} errors={errors} />
            </div>
          );
        }}
      </form.Field>

      <form.Field name="branchId">
        {(field) => {
          const errors = [
            ...field.state.meta.errors.map(errorText),
            ...(serverFieldErrors.branchId ?? []),
          ];
          const errorId = "branchId-error";
          return (
            <div className="space-y-2">
              <Label htmlFor="branchId">Home branch</Label>
              <Select
                value={field.state.value === "" ? undefined : field.state.value}
                onValueChange={(value) => {
                  clearServerError("branchId");
                  field.handleChange(value);
                }}
              >
                <SelectTrigger id="branchId" className="w-full" aria-invalid={errors.length > 0}>
                  <SelectValue placeholder="Select a branch" />
                </SelectTrigger>
                <SelectContent>
                  {BRANCH_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldErrors id={errorId} errors={errors} />
            </div>
          );
        }}
      </form.Field>

      <form.Field name="notificationsEnabled">
        {(field) => (
          <div className="flex items-center justify-between gap-4 rounded-md border px-3 py-2.5">
            <div className="space-y-0.5">
              <Label htmlFor="notificationsEnabled">Email notifications</Label>
              <p className="text-xs text-muted-foreground">
                Receive billing and schedule updates by email.
              </p>
            </div>
            <Switch
              id="notificationsEnabled"
              checked={field.state.value}
              onCheckedChange={field.handleChange}
            />
          </div>
        )}
      </form.Field>

      <form.Subscribe
        selector={(state) => ({ canSubmit: state.canSubmit, isSubmitting: state.isSubmitting })}
      >
        {({ canSubmit, isSubmitting }) => (
          <Button
            type="submit"
            disabled={!canSubmit || isSubmitting}
            className={cn(isSubmitting && "opacity-80")}
          >
            {isSubmitting ? "Saving…" : "Save profile (mock)"}
          </Button>
        )}
      </form.Subscribe>
    </form>
  );
}
