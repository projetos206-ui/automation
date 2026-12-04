"use client";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type FilterValues = { minDiscount: string; minCommission: string; maxResults: string };
export type FilterDefaults = { minDiscount: number; minCommission: number; maxResults: number };

/** Converte valores salvos (null = herda) para o formulário (vazio = herda). */
export const toFilterForm = (v: { minDiscount: number | null; minCommission: number | null; maxResults: number | null }) => ({
  minDiscount: v.minDiscount == null ? "" : String(v.minDiscount),
  minCommission: v.minCommission == null ? "" : String(v.minCommission),
  maxResults: v.maxResults == null ? "" : String(v.maxResults),
});

/**
 * Desconto / comissão / máximo de produtos. Campo vazio = usa o valor herdado,
 * mostrado no placeholder (padrão do garimpo ou da categoria).
 */
export function FilterInputs({
  value,
  onChange,
  inherited,
  inheritedFrom,
}: {
  value: FilterValues;
  onChange: (v: FilterValues) => void;
  inherited?: FilterDefaults;
  inheritedFrom: string;
}) {
  const fields: { key: keyof FilterValues; label: string; max: number; step?: string }[] = [
    { key: "minDiscount", label: "Desc. mín. (%)", max: 99 },
    { key: "minCommission", label: "Comissão mín. (%)", max: 100, step: "0.1" },
    { key: "maxResults", label: "Máx. produtos", max: 50 },
  ];
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-3">
        {fields.map((f) => (
          <div key={f.key} className="space-y-2">
            <Label htmlFor={f.key}>{f.label}</Label>
            <Input
              id={f.key}
              type="number"
              min={f.key === "maxResults" ? 1 : 0}
              max={f.max}
              step={f.step ?? "1"}
              placeholder={inherited ? `${inherited[f.key]} (padrão)` : "padrão"}
              value={value[f.key]}
              onChange={(e) => onChange({ ...value, [f.key]: e.target.value })}
            />
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Deixe em branco para usar o valor {inheritedFrom}.</p>
    </div>
  );
}
