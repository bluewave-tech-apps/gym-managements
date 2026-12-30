import type { DocumentLocale, DocumentPaperSize } from "@/features/finance/schemas";

export interface PrintIsolatedOptions {
  element: HTMLElement;
  paperSize: DocumentPaperSize;
  locale: DocumentLocale;
  title: string;
}

const PAGE_CSS_BY_SIZE: Record<DocumentPaperSize, string> = {
  "80mm": `
    @page { size: 80mm auto; margin: 2mm 3mm; }
    html, body {
      width: 74mm !important;
      max-width: 74mm !important;
      margin: 0 auto !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
    }
    .print-doc-root {
      width: 74mm !important;
      max-width: 74mm !important;
      margin: 0 !important;
      padding: 2mm 1mm !important;
      border: 0 !important;
      box-shadow: none !important;
    }
  `,
  a5: `
    @page { size: A5 portrait; margin: 7mm; }
    html, body {
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
    }
    .print-doc-root {
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      box-shadow: none !important;
    }
  `,
  a4: `
    @page { size: A4 portrait; margin: 10mm; }
    html, body {
      width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
      color: #000000 !important;
    }
    .print-doc-root {
      width: 100% !important;
      max-width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      border: 0 !important;
      box-shadow: none !important;
    }
  `,
};

function collectParentStyles(): string {
  const parts: string[] = [];
  const nodes = document.querySelectorAll('link[rel="stylesheet"], style');
  nodes.forEach((node) => {
    if (node.tagName === "LINK") {
      const href = (node as HTMLLinkElement).href;
      if (href) {
        parts.push(`<link rel="stylesheet" href="${href.replace(/"/g, "&quot;")}" />`);
      }
    } else if (node.tagName === "STYLE" && node.textContent) {
      parts.push(`<style>${node.textContent}</style>`);
    }
  });
  return parts.join("\n");
}

function escapeTitle(value: string): string {
  return value.replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function waitForAssets(win: Window): Promise<void> {
  const doc = win.document;
  const fontsPromise =
    "fonts" in doc && doc.fonts && typeof doc.fonts.ready?.then === "function"
      ? doc.fonts.ready.catch(() => undefined)
      : Promise.resolve();

  const imgs = Array.from(doc.images);
  const imgsPromise = Promise.all(
    imgs.map((img) => {
      if (img.complete) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.addEventListener("load", () => resolve(), { once: true });
        img.addEventListener("error", () => resolve(), { once: true });
      });
    }),
  );

  // Guard against broken external assets hanging the print dialog
  const timeoutPromise = new Promise<void>((resolve) => {
    window.setTimeout(resolve, 1500);
  });

  await Promise.race([Promise.all([fontsPromise, imgsPromise]), timeoutPromise]);
}

/**
 * Prints a document node inside a completely isolated hidden iframe so ZERO
 * web chrome (headers, sidebars, mobile nav, devtools, dark mode) can ever
 * leak into the printed output, while honoring exact 80mm / A5 / A4 `@page`
 * dimensions and independent AR/EN document direction.
 */
export async function printElementIsolated({
  element,
  paperSize,
  locale,
  title,
}: PrintIsolatedOptions): Promise<void> {
  const dir = locale === "ar" ? "rtl" : "ltr";
  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.visibility = "hidden";
  document.body.appendChild(iframe);

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    }, 500);
  };

  try {
    const win = iframe.contentWindow;
    const doc = win?.document;
    if (!win || !doc) {
      cleanup();
      window.print();
      return;
    }

    const styles = collectParentStyles();
    const clonedHtml = element.outerHTML;
    const baseHref = window.location.origin;

    doc.open();
    doc.write(`<!doctype html>
<html lang="${locale}" dir="${dir}" class="light" style="color-scheme: light;">
<head>
  <meta charset="utf-8" />
  <base href="${baseHref}/" />
  <title>${escapeTitle(title)}</title>
  ${styles}
  <style>
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      background: #ffffff !important;
      color: #000000 !important;
      font-family: "IBM Plex Sans Arabic", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif !important;
    }
    ${PAGE_CSS_BY_SIZE[paperSize]}
    tr, .print-break-avoid {
      break-inside: avoid;
      page-break-inside: avoid;
    }
    @media print {
      .print\\:hidden { display: none !important; }
    }
  </style>
</head>
<body class="bg-white text-black">
  ${clonedHtml}
</body>
</html>`);
    doc.close();

    // Ensure print iframe cleans up after print dialog closes
    win.addEventListener("afterprint", cleanup, { once: true });

    await waitForAssets(win);
    win.focus();
    win.print();

    // Fallback cleanup in case a browser skips `afterprint`
    window.setTimeout(cleanup, 60_000);
  } catch {
    cleanup();
    window.print();
  }
}
