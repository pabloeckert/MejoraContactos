import { memo, useState } from "react";
import { Download, FileSpreadsheet, FileText, File, BarChart3, FolderOpen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { exportCSV, exportExcel, exportVCF, exportJSON, generateHTMLReport, downloadFile } from "@/lib/export-utils";
import { analytics } from "@/lib/analytics";
import type { UnifiedContact } from "@/types/contact";
import { toast } from "sonner";

interface ExportPanelProps {
  contacts: UnifiedContact[];
}

export const ExportPanel = memo(function ExportPanel({ contacts }: ExportPanelProps) {
  const clean = contacts.filter((c) => !c.isDuplicate);
  const discarded = contacts.filter((c) => c.isDuplicate);
  const [fileBaseName, setFileBaseName] = useState(
    () => `contactos_${new Date().toISOString().slice(0, 10)}`
  );

  const handleExport = async (format: "csv" | "excel" | "vcf" | "json" | "report") => {
    if (clean.length === 0) {
      toast.error("No hay contactos para exportar");
      return;
    }
    const timestamp = new Date().toISOString().slice(0, 10);
    const safeBase = fileBaseName.trim().replace(/[\\/:*?"<>|]/g, "_") || `contactos_${timestamp}`;
    let saved: unknown = true;

    switch (format) {
      case "csv": {
        saved = await downloadFile(exportCSV(clean), `${safeBase}.csv`, "text/csv;charset=utf-8");
        break;
      }
      case "excel": {
        const data = await exportExcel(clean, discarded);
        saved = await downloadFile(
          data,
          `${safeBase}.xlsx`,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        );
        break;
      }
      case "vcf": {
        saved = await downloadFile(exportVCF(clean), `${safeBase}.vcf`, "text/vcard");
        break;
      }
      case "json": {
        saved = await downloadFile(exportJSON(clean), `${safeBase}.json`, "application/json");
        break;
      }
      case "report": {
        saved = await downloadFile(generateHTMLReport(contacts), `informe_${timestamp}.html`, "text/html");
        break;
      }
    }

    if (saved === false) {
      toast.info("Exportación cancelada");
      return;
    }

    const labels = { csv: "CSV", excel: "Excel", vcf: "VCF", json: "JSON", report: "Informe HTML" };
    analytics.exportCompleted(format, clean.length);
    toast.success(`Exportado ${clean.length} contactos en formato ${labels[format]}`);
  };

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3">
        <StatCard label="Limpios" value={clean.length} icon="✓" color="text-green-600" />
        <StatCard label="Descartados" value={discarded.length} icon="✕" color="text-red-500" />
      </div>

      <Card>
        <CardHeader className="pb-3 space-y-3">
          <CardTitle className="text-sm flex items-center justify-between gap-2 flex-wrap">
            <span className="flex items-center gap-2">
              <Download className="h-4 w-4" />
              Exportar contactos
            </span>
            <Badge variant="outline" className="text-[10px] gap-1 font-normal">
              <FolderOpen className="h-3 w-3" /> Elegís carpeta y nombre al guardar
            </Badge>
          </CardTitle>
          <div className="space-y-1">
            <Label htmlFor="export-filename" className="text-xs text-muted-foreground">
              Nombre sugerido del archivo
            </Label>
            <Input
              id="export-filename"
              value={fileBaseName}
              onChange={(e) => setFileBaseName(e.target.value)}
              placeholder="Ej: tabla_record_limpia"
              className="h-8 text-xs"
            />
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3">
          <Button variant="outline" className="h-auto py-4 flex-col gap-2" onClick={() => handleExport("csv")} aria-label="Exportar contactos como CSV">
            <FileText className="h-5 w-5 text-green-600" />
            <span className="text-xs font-semibold">CSV</span>
            <span className="text-[10px] text-muted-foreground">Para tu planilla de siempre</span>
          </Button>
          <Button variant="outline" className="h-auto py-4 flex-col gap-2" onClick={() => handleExport("excel")} aria-label="Exportar contactos como Excel">
            <FileSpreadsheet className="h-5 w-5 text-blue-500" />
            <span className="text-xs font-semibold">Excel</span>
            <span className="text-[10px] text-muted-foreground">Con hoja aparte de descartados</span>
          </Button>
          <Button variant="outline" className="h-auto py-4 flex-col gap-2" onClick={() => handleExport("vcf")} aria-label="Exportar contactos como VCF">
            <File className="h-5 w-5 text-primary" />
            <span className="text-xs font-semibold">VCF</span>
            <span className="text-[10px] text-muted-foreground">Para importar al celular</span>
          </Button>
          <Button variant="outline" className="h-auto py-4 flex-col gap-2" onClick={() => handleExport("json")} aria-label="Exportar contactos como JSON">
            <FileText className="h-5 w-5 text-purple-500" />
            <span className="text-xs font-semibold">JSON</span>
            <span className="text-[10px] text-muted-foreground">Datos completos</span>
          </Button>
          <Button variant="outline" className="h-auto py-4 flex-col gap-2 col-span-2" onClick={() => handleExport("report")} aria-label="Generar informe HTML imprimible">
            <BarChart3 className="h-5 w-5 text-teal-500" />
            <span className="text-xs font-semibold">Informe</span>
            <span className="text-[10px] text-muted-foreground">Resumen HTML para imprimir o archivar</span>
          </Button>
        </CardContent>
      </Card>

      {discarded.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-red-500">Duplicados detectados</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-1 max-h-[200px] overflow-y-auto">
              {discarded.slice(0, 50).map((c) => (
                <div key={c.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Badge variant="outline" className="text-[9px] text-red-500 border-red-300">
                    DUP
                  </Badge>
                  <span className="truncate">
                    {c.firstName} {c.lastName}
                  </span>
                  <span className="truncate">{c.email || c.whatsapp}</span>
                </div>
              ))}
              {discarded.length > 50 && (
                <p className="text-xs text-muted-foreground">...y {discarded.length - 50} más</p>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
});

function StatCard({ label, value, icon, color }: { label: string; value: number; icon: string; color: string }) {
  return (
    <div className="rounded-lg border bg-card p-3 text-center">
      <p className={`text-lg font-bold ${color}`}>
        {icon} {value.toLocaleString()}
      </p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}
