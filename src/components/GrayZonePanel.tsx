import { useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  RefreshCw,
  Users,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type {
  GrayZoneCase,
  GrayZoneCategory,
  GrayZoneDecision,
} from "@/types/contact";

interface GrayZonePanelProps {
  cases: GrayZoneCase[];
  onDecide: (grayCase: GrayZoneCase, decision: GrayZoneDecision) => void;
  onBulkDecide: (
    mode: GrayZoneDecision | "recommended",
    categoryFilter?: GrayZoneCategory
  ) => void;
}

const CATEGORY_LABELS: Record<GrayZoneCategory, { label: string; color: string }> = {
  data_conflict: {
    label: "Conflicto con Récord",
    color: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30",
  },
  untrusted_enrichment: {
    label: "Relleno desde Base Sucia",
    color: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30",
  },
  fuzzy_match: {
    label: "Similitud Difusa",
    color: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  untrusted_bare_contact: {
    label: "Número Suelto (Base Sucia)",
    color: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
  ambiguous_phone: {
    label: "Teléfono Dudoso",
    color: "bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30",
  },
};

const DECISION_LABELS: Record<GrayZoneDecision, string> = {
  keep_record: "🔒 Mantener Récord",
  accept_merge: "✨ Fusionar huecos",
  replace_with_new: "🔄 Reemplazar con nuevo",
  keep_both: "👥 Dejar ambos",
  discard_incoming: "🗑️ Descartar",
};

export function GrayZonePanel({ cases, onDecide, onBulkDecide }: GrayZonePanelProps) {
  const [selectedCategory, setSelectedCategory] = useState<GrayZoneCategory | "all">("all");
  const [showResolved, setShowResolved] = useState(false);

  const pendingCases = useMemo(() => cases.filter((c) => !c.resolvedDecision), [cases]);
  const resolvedCount = cases.length - pendingCases.length;

  const visibleCases = useMemo(() => {
    return cases.filter((c) => {
      if (!showResolved && c.resolvedDecision) return false;
      if (selectedCategory !== "all" && c.category !== selectedCategory) return false;
      return true;
    });
  }, [cases, showResolved, selectedCategory]);

  const categoryCounts = useMemo(() => {
    const counts: Partial<Record<GrayZoneCategory, number>> = {};
    for (const c of pendingCases) {
      counts[c.category] = (counts[c.category] || 0) + 1;
    }
    return counts;
  }, [pendingCases]);

  if (cases.length === 0) return null;

  const activeCategoryFilter = selectedCategory === "all" ? undefined : selectedCategory;
  const visiblePendingCount = visibleCases.filter((c) => !c.resolvedDecision).length;

  return (
    <Card className="border-amber-500/40 bg-amber-500/5">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <span>Zona Gris: Casos que requieren tu decisión</span>
            {pendingCases.length > 0 ? (
              <Badge className="bg-amber-500 text-white border-0 text-xs">
                {pendingCases.length} pendientes
              </Badge>
            ) : (
              <Badge className="bg-emerald-600 text-white border-0 text-xs gap-1">
                <CheckCircle2 className="h-3 w-3" /> Todo resuelto
              </Badge>
            )}
            {resolvedCount > 0 && (
              <span className="text-xs font-normal text-muted-foreground">
                ({resolvedCount} resueltos)
              </span>
            )}
          </CardTitle>

          {resolvedCount > 0 && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              onClick={() => setShowResolved((v) => !v)}
            >
              {showResolved ? "Ocultar resueltos" : `Ver resueltos (${resolvedCount})`}
            </Button>
          )}
        </div>

        {/* Filtros por categoría */}
        <div className="flex flex-wrap gap-1.5 pt-2">
          <Button
            type="button"
            size="sm"
            variant={selectedCategory === "all" ? "default" : "outline"}
            className="h-7 text-xs"
            onClick={() => setSelectedCategory("all")}
          >
            Todos ({pendingCases.length})
          </Button>
          {(Object.keys(CATEGORY_LABELS) as GrayZoneCategory[]).map((cat) => {
            const count = categoryCounts[cat] || 0;
            if (count === 0) return null;
            return (
              <Button
                key={cat}
                type="button"
                size="sm"
                variant={selectedCategory === cat ? "default" : "outline"}
                className="h-7 text-xs"
                onClick={() => setSelectedCategory(cat)}
              >
                {CATEGORY_LABELS[cat].label} ({count})
              </Button>
            );
          })}
        </div>

        {/* Barra de decisión masiva en 1 click sobre el total */}
        {visiblePendingCount > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t mt-2">
            <span className="text-xs font-medium text-muted-foreground">
              Decisión masiva (1 clic sobre {visiblePendingCount}):
            </span>
            <Button
              type="button"
              size="sm"
              className="h-7 text-xs gap-1"
              onClick={() => onBulkDecide("recommended", activeCategoryFilter)}
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              Aplicar recomendada a todos
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1"
              onClick={() => onBulkDecide("keep_record", activeCategoryFilter)}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Proteger Récord en todos
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1"
              onClick={() => onBulkDecide("accept_merge", activeCategoryFilter)}
            >
              <Sparkles className="h-3.5 w-3.5" />
              Aceptar rellenos en todos
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 text-xs gap-1 text-destructive"
              onClick={() => onBulkDecide("discard_incoming", activeCategoryFilter)}
            >
              <Trash2 className="h-3.5 w-3.5" />
              Descartar todos
            </Button>
          </div>
        )}
      </CardHeader>

      <CardContent className="space-y-3 max-h-[420px] overflow-y-auto">
        {visibleCases.length === 0 ? (
          <p className="text-xs text-muted-foreground py-2">
            No hay casos pendientes en esta categoría.
          </p>
        ) : (
          visibleCases.map((grayCase) => {
            const catMeta = CATEGORY_LABELS[grayCase.category];
            return (
              <div
                key={grayCase.id}
                className={`rounded-lg border bg-card p-3 space-y-2 ${
                  grayCase.resolvedDecision ? "opacity-70" : ""
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="outline" className={`text-[10px] ${catMeta.color}`}>
                      {catMeta.label}
                    </Badge>
                    <span className="text-xs font-semibold text-foreground">{grayCase.title}</span>
                  </div>
                  {grayCase.resolvedDecision ? (
                    <Badge variant="secondary" className="text-[10px]">
                      Elegido: {DECISION_LABELS[grayCase.resolvedDecision]}
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="text-[10px]">
                      Sugerida: {DECISION_LABELS[grayCase.recommendedDecision]}
                    </Badge>
                  )}
                </div>

                {/* Justificación */}
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <strong>Por qué genera duda:</strong> {grayCase.justification}
                </p>

                {/* Comparación de campos */}
                {grayCase.diffs.length > 0 && (
                  <div className="rounded border bg-muted/30 overflow-hidden">
                    <div className="grid grid-cols-[100px_1fr_1fr] text-[10px] font-semibold text-muted-foreground px-2 py-1 border-b bg-muted/50">
                      <span>Campo</span>
                      <span>🔒 Tabla Récord</span>
                      <span>⚠️ Base Entrante</span>
                    </div>
                    {grayCase.diffs.map((d, idx) => (
                      <div
                        key={`${grayCase.id}-${d.field}-${idx}`}
                        className="grid grid-cols-[100px_1fr_1fr] text-[11px] px-2 py-1 border-b last:border-b-0"
                      >
                        <span className="font-medium text-muted-foreground">{d.label}</span>
                        <span className="truncate pr-2">
                          {d.recordValue || <em className="text-muted-foreground/60">(vacío)</em>}
                        </span>
                        <span className="truncate font-medium text-foreground">{d.incomingValue}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Botones 1-click por registro */}
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {grayCase.masterContactId && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant={grayCase.resolvedDecision === "keep_record" ? "default" : "outline"}
                        className="h-7 text-[11px] gap-1"
                        onClick={() => onDecide(grayCase, "keep_record")}
                      >
                        <ShieldCheck className="h-3 w-3" />
                        Mantener Récord
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={grayCase.resolvedDecision === "accept_merge" ? "default" : "outline"}
                        className="h-7 text-[11px] gap-1"
                        onClick={() => onDecide(grayCase, "accept_merge")}
                      >
                        <Sparkles className="h-3 w-3" />
                        Fusionar huecos
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={grayCase.resolvedDecision === "replace_with_new" ? "default" : "outline"}
                        className="h-7 text-[11px] gap-1"
                        onClick={() => onDecide(grayCase, "replace_with_new")}
                      >
                        <RefreshCw className="h-3 w-3" />
                        Reemplazar con nuevo
                      </Button>
                    </>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant={grayCase.resolvedDecision === "keep_both" ? "default" : "outline"}
                    className="h-7 text-[11px] gap-1"
                    onClick={() => onDecide(grayCase, "keep_both")}
                  >
                    <Users className="h-3 w-3" />
                    Dejar ambos
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={grayCase.resolvedDecision === "discard_incoming" ? "destructive" : "outline"}
                    className="h-7 text-[11px] gap-1"
                    onClick={() => onDecide(grayCase, "discard_incoming")}
                  >
                    <Trash2 className="h-3 w-3" />
                    Descartar
                  </Button>
                </div>
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
