export type ExportQuery = { id: string; title: string };

function slug(value: string, fallback = "dashboard"): string {
  const text = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase()
    .slice(0, 70);
  return text || fallback;
}

function darkMode(): boolean {
  return document.documentElement.classList.contains("dark");
}

/** Captura o conteúdo inteiro do dashboard, inclusive a parte que está fora da viewport. */
async function captureDashboard(node: HTMLElement, pixelRatio = 2, format: "png" | "jpeg" = "png"): Promise<string> {
  const { toJpeg, toPng } = await import("html-to-image");
  const options = {
    cacheBust: true,
    pixelRatio,
    backgroundColor: darkMode() ? "#0b0e17" : "#ffffff",
    style: { padding: "16px", borderRadius: "0" },
  };
  return format === "jpeg" ? toJpeg(node, { ...options, quality: 0.92 }) : toPng(node, options);
}

function downloadUrl(url: string, filename: string) {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  downloadUrl(url, filename);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportDashboardPng(node: HTMLElement, title: string): Promise<void> {
  const image = await captureDashboard(node);
  downloadUrl(image, `${slug(title)}.png`);
}

export async function exportDashboardPdf(node: HTMLElement, title: string): Promise<void> {
  const image = await captureDashboard(node, 1.5, "jpeg");
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const margin = 6;
  const usableHeight = pageHeight - margin * 2;
  const props = pdf.getImageProperties(image);
  const width = pageWidth - margin * 2;
  const height = (props.height * width) / props.width;
  for (let offset = 0; offset < height; offset += usableHeight) {
    if (offset > 0) pdf.addPage();
    pdf.addImage(image, "JPEG", margin, margin - offset, width, height);
  }
  pdf.save(`${slug(title)}.pdf`);
}

function csvForRows(rows: unknown[]): string {
  const objects = rows.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row));
  const columns = [...new Set(objects.flatMap((row) => Object.keys(row)))];
  if (!columns.length) return "\uFEFFSem dados\r\n";

  const escape = (value: unknown): string => {
    if (value === null || value === undefined) return "";
    const text = typeof value === "object" ? JSON.stringify(value) : String(value);
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return (
    "\uFEFF" +
    [columns.join(","), ...objects.map((row) => columns.map((column) => escape(row[column])).join(","))].join("\r\n") +
    "\r\n"
  );
}

/** Um CSV por consulta, dentro de um ZIP, para não disparar vários downloads. */
export async function exportDashboardCsv(title: string, queries: ExportQuery[], data: Record<string, unknown[]>): Promise<void> {
  const { strToU8, zipSync } = await import("fflate");
  const base = slug(title);
  const files: Record<string, Uint8Array> = {};
  const used = new Set<string>();
  for (const query of queries) {
    let name = `${base}-${slug(query.title, "consulta")}.csv`;
    for (let i = 2; used.has(name); i++) name = `${base}-${slug(query.title, "consulta")}-${i}.csv`;
    used.add(name);
    files[name] = strToU8(csvForRows(data[query.id] ?? []));
  }
  if (!queries.length) files[`${base}-sem-dados.csv`] = strToU8("\uFEFFSem dados\r\n");
  downloadBlob(new Blob([zipSync(files, { level: 6 })], { type: "application/zip" }), `${base}.zip`);
}
