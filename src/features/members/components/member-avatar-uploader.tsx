import * as React from "react";
import { Upload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { getLocalizedErrorMessage } from "@/lib/i18n-utils";
import { uploadMemberAvatarFn } from "@/server/functions/member-documents";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 5 * 1024 * 1024;

export function MemberAvatarUploader({
  memberId,
  fullName,
  signedAvatarUrl,
  canUpload,
  onUploaded,
}: {
  memberId: string;
  fullName: string;
  signedAvatarUrl: string | null;
  canUpload: boolean;
  onUploaded?: () => void;
}) {
  const { t, locale } = useI18n();
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  const [preview, setPreview] = React.useState<string | null>(signedAvatarUrl);
  const [uploading, setUploading] = React.useState(false);

  React.useEffect(() => {
    setPreview(signedAvatarUrl);
  }, [signedAvatarUrl]);

  const initials = fullName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");

  const handleFile = async (file: File) => {
    if (!ALLOWED_TYPES.includes(file.type)) {
      toast.error(t("members.avatar.errType"));
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error(t("members.avatar.errSize"));
      return;
    }
    setUploading(true);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ""));
        reader.onerror = () => reject(new Error(t("members.avatar.errRead")));
        reader.readAsDataURL(file);
      });
      const res = await uploadMemberAvatarFn({
        data: {
          memberId,
          fileName: file.name,
          mimeType: file.type,
          base64Data,
        },
      });
      setPreview(res.signedUrl);
      toast.success(t("members.avatar.updated"));
      onUploaded?.();
    } catch (err) {
      toast.error(getLocalizedErrorMessage(err, locale));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      <Avatar className="size-16 border">
        {preview ? <AvatarImage src={preview} alt={fullName} /> : null}
        <AvatarFallback className="text-lg font-semibold">
          {initials || "M"}
        </AvatarFallback>
      </Avatar>
      {canUpload ? (
        <div>
          <input
            ref={inputRef}
            type="file"
            accept={ALLOWED_TYPES.join(",")}
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = "";
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={uploading}
            onClick={() => inputRef.current?.click()}
          >
            {uploading ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Upload className="size-3.5" aria-hidden="true" />
            )}
            {uploading ? t("members.avatar.uploading") : t("members.avatar.changePhoto")}
          </Button>
          <p className="mt-1 text-xs text-muted-foreground">{t("members.avatar.hint")}</p>
        </div>
      ) : null}
    </div>
  );
}
