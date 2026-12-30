import React, { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Loader2,
  Plus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { useOrgQueryScope } from "@/hooks/useOrganization";
import { PUBLIC_CARD_CLASS, SectionIcon } from "@/components/layout";
import {
  suspensionRulesService,
  type SuspensionRules,
  type YellowCardRule,
} from "@/domains/cards-suspensions";

type SaveState = "idle" | "saving" | "saved" | "error";

function fingerprintSuspensionRules(r: SuspensionRules): string {
  const normalized: SuspensionRules = {
    ...r,
    yellow_card_rules: [...r.yellow_card_rules].sort((a, b) => a.card_count - b.card_count),
  };
  return JSON.stringify(normalized);
}

function validateSuspensionRules(rules: SuspensionRules): string | null {
  for (const rule of rules.yellow_card_rules) {
    if (rule.card_count < 1) {
      return "Elke gele-kaart drempel moet minstens 1 zijn.";
    }
    if (rule.suspension_matches < 0) {
      return "Schorsingsduur kan niet negatief zijn.";
    }
  }

  const counts = rules.yellow_card_rules.map((rule) => rule.card_count);
  if (new Set(counts).size !== counts.length) {
    return "Elke gele-kaart drempel moet uniek zijn.";
  }

  if (rules.red_card_rules.default_suspension_matches < 1) {
    return "Standaard rood-schorsing moet minstens 1 wedstrijd zijn.";
  }

  return null;
}

export const SuspensionRulesSettings: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { orgQueryEnabled } = useOrgQueryScope();
  const [rules, setRules] = useState<SuspensionRules | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasChanges, setHasChanges] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const lastSavedFingerprint = useRef("");

  useEffect(() => {
    if (!orgQueryEnabled) return;
    void loadRules();
  }, [orgQueryEnabled]);

  const loadRules = async () => {
    try {
      setIsLoading(true);
      const suspensionRules = await suspensionRulesService.getSuspensionRules();
      setRules(suspensionRules);
      lastSavedFingerprint.current = fingerprintSuspensionRules(suspensionRules);
      setHasChanges(false);
      setSaveState("idle");
    } catch (error) {
      console.error("Error loading suspension rules:", error);
      toast({
        title: "Fout",
        description: "Kon schorsingsregels niet laden.",
        variant: "destructive",
      });
    } finally {
      setIsLoading(false);
    }
  };

  const persistRules = async (nextRules: SuspensionRules) => {
    try {
      setSaveState("saving");
      const rulesToSave: SuspensionRules = {
        ...nextRules,
        yellow_card_rules: [...nextRules.yellow_card_rules].sort(
          (a, b) => a.card_count - b.card_count,
        ),
        red_card_rules: {
          ...nextRules.red_card_rules,
          admin_can_modify: true,
        },
      };

      const success = await suspensionRulesService.updateSuspensionRules(rulesToSave);

      if (!success) throw new Error("Update failed");

      setRules(rulesToSave);
      lastSavedFingerprint.current = fingerprintSuspensionRules(rulesToSave);
      setHasChanges(false);
      setSaveState("saved");
      queryClient.invalidateQueries({ queryKey: ["suspensions"] });
      queryClient.invalidateQueries({ queryKey: ["playerCards"] });
    } catch (error) {
      console.error("Error saving suspension rules:", error);
      setSaveState("error");
      toast({
        title: "Fout",
        description:
          error instanceof Error && error.message
            ? error.message
            : "Kon schorsingsregels niet opslaan.",
        variant: "destructive",
      });
    }
  };

  const updateRules = (updater: (current: SuspensionRules) => SuspensionRules) => {
    setRules((current) => {
      if (!current) return current;
      const next = updater(current);
      setHasChanges(true);
      setSaveState("idle");
      return next;
    });
  };

  const addYellowCardRule = () => {
    updateRules((current) => {
      const highestCardCount = Math.max(
        0,
        ...current.yellow_card_rules.map((rule) => rule.card_count || 0),
      );
      const newRule: YellowCardRule = {
        card_count: highestCardCount + 2,
        suspension_matches: 1,
      };
      return {
        ...current,
        yellow_card_rules: [...current.yellow_card_rules, newRule],
      };
    });
  };

  const updateYellowCardRule = (
    index: number,
    field: "card_count" | "suspension_matches",
    value: number,
  ) => {
    updateRules((current) => {
      const updatedRules = [...current.yellow_card_rules];
      updatedRules[index] = { ...updatedRules[index], [field]: value };
      return { ...current, yellow_card_rules: updatedRules };
    });
  };

  const removeYellowCardRule = (index: number) => {
    updateRules((current) => ({
      ...current,
      yellow_card_rules: current.yellow_card_rules.filter((_, i) => i !== index),
    }));
  };

  const currentFingerprint = useMemo(
    () => (rules ? fingerprintSuspensionRules(rules) : null),
    [rules],
  );

  const validationError = useMemo(
    () => (rules ? validateSuspensionRules(rules) : null),
    [rules],
  );

  const isValid = !validationError;

  useEffect(() => {
    if (!rules || !hasChanges || !isValid) return;
    if (!currentFingerprint || currentFingerprint === lastSavedFingerprint.current) return;

    const timeoutId = window.setTimeout(() => {
      void persistRules(rules);
    }, 800);

    return () => window.clearTimeout(timeoutId);
  }, [currentFingerprint, hasChanges, isValid, rules]);

  useEffect(() => {
    if (saveState !== "saved") return;
    const timeoutId = window.setTimeout(() => setSaveState("idle"), 1800);
    return () => window.clearTimeout(timeoutId);
  }, [saveState]);

  const saveStatus = (
    <span role="status" className={cn("inline-flex min-h-5 items-center gap-1.5 text-xs", saveState === "error" ? "text-destructive" : "text-muted-foreground")}>
      {saveState === "saving" ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> :
       saveState === "error" ? <AlertCircle className="h-3.5 w-3.5" aria-hidden /> :
       <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />}
      {saveState === "saving" ? "Opslaan…" : saveState === "saved" ? "Opgeslagen" :
       saveState === "error" ? "Opslaan mislukt" : hasChanges && isValid ? "Wordt bewaard…" : "Automatisch bewaren"}
    </span>
  );

  if (isLoading) {
    return (
      <Card className={cn(PUBLIC_CARD_CLASS, "shadow-md")}>
        <CardHeader className="space-y-3">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="h-4 w-full max-w-md" />
        </CardHeader>
        <CardContent className="space-y-4 pt-0">
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <Skeleton className="h-24 rounded-xl" />
            <Skeleton className="h-40 rounded-xl" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!rules) {
    return (
      <Card className={cn(PUBLIC_CARD_CLASS, "shadow-md")}>
        <CardHeader className="space-y-1">
          <CardTitle className="flex items-center gap-2 text-brand-dark">
            <SectionIcon icon={ShieldAlert} />
            Schorsingsregels
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" aria-hidden />
            <AlertDescription>
              Kon schorsingsregels niet laden. Probeer de pagina te vernieuwen.
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    );
  }

  const content = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">Wijzig een aantal; wijzigingen worden automatisch bewaard.</p>
        {saveStatus}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <section aria-label="Regels voor gele kaarten" className="min-w-0 space-y-3">
          <div className="flex items-center justify-between gap-3">
            <h3 className="flex items-center gap-2 whitespace-nowrap text-sm font-semibold text-foreground">
              <AlertTriangle className="h-4 w-4 text-muted-foreground" aria-hidden />
              Gele kaarten
            </h3>
            <Button type="button" variant="outline" size="sm" onClick={addYellowCardRule} className="min-h-[44px] gap-1.5">
              <Plus className="h-4 w-4" aria-hidden />
              <span className="sr-only sm:not-sr-only">Drempel toevoegen</span>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Bij dit aantal gele kaarten volgt deze schorsing.</p>
          {rules.yellow_card_rules.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">Nog geen drempels. Voeg een regel toe.</p>
          ) : (
            <div className="rounded-lg border border-border">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] items-center gap-2 rounded-t-lg bg-muted/40 px-3 py-2 text-xs font-medium text-muted-foreground">
                <span>Gele kaarten</span>
                <span>Wedstrijden schorsing</span>
                <span className="sr-only">Verwijderen</span>
              </div>
              {rules.yellow_card_rules.map((rule, index) => (
                <div key={`yellow-rule-${index}`} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] items-center gap-2 border-t border-border px-3 py-2">
                  <Input
                    id={`yellow-count-${index}`}
                    type="number"
                    inputMode="numeric"
                    aria-label={`Gele kaarten voor drempel ${index + 1}`}
                    value={rule.card_count}
                    onChange={(e) => updateYellowCardRule(index, "card_count", parseInt(e.target.value, 10) || 1)}
                    className="min-h-[44px] w-full min-w-0"
                    min={1}
                  />
                  <Input
                    id={`yellow-suspension-${index}`}
                    type="number"
                    inputMode="numeric"
                    aria-label={`Wedstrijden schorsing voor drempel ${index + 1}`}
                    value={rule.suspension_matches}
                    onChange={(e) => updateYellowCardRule(index, "suspension_matches", parseInt(e.target.value, 10) || 0)}
                    className="min-h-[44px] w-full min-w-0"
                    min={0}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="!h-11 !w-11 !min-w-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => removeYellowCardRule(index)}
                    aria-label={`Drempel bij ${rule.card_count} gele kaarten verwijderen`}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </Button>
                </div>
              ))}
            </div>
          )}
        </section>

        <div className="space-y-4 border-t border-border pt-4 lg:border-l lg:border-t-0 lg:pl-5 lg:pt-0">
          <section aria-label="Regels voor rode kaarten" className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Ban className="h-4 w-4 text-destructive" aria-hidden />
              Rechtstreeks rood
            </h3>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="red-default" className="text-sm">Wedstrijden schorsing</Label>
              <Input
                id="red-default"
                type="number"
                inputMode="numeric"
                value={rules.red_card_rules.default_suspension_matches}
                onChange={(e) => updateRules((current) => ({
                  ...current,
                  red_card_rules: {
                    ...current.red_card_rules,
                    default_suspension_matches: parseInt(e.target.value, 10) || 1,
                  },
                }))}
                className="min-h-[44px] !w-20 !min-w-0 shrink-0"
                min={1}
              />
            </div>
            <p className="text-xs text-muted-foreground">Afwijkingen via een handmatige schorsing.</p>
          </section>
          <div className="flex items-center justify-between gap-4 border-t border-border pt-4">
            <div className="min-w-0 space-y-1">
              <Label htmlFor="season-reset" className="text-sm font-medium">Reset aan einde seizoen</Label>
              <p className="text-xs text-muted-foreground">Gele en rode tellers wissen bij seizoenseinde.</p>
            </div>
            <Switch
              id="season-reset"
              checked={rules.reset_rules.reset_at_season_end}
              onCheckedChange={(checked) => updateRules((current) => ({
                ...current,
                reset_rules: { ...current.reset_rules, reset_at_season_end: checked },
              }))}
              className="shrink-0"
            />
          </div>
        </div>
      </div>

      {validationError && hasChanges ? (
        <Alert variant="destructive" className="py-2">
          <AlertCircle className="h-4 w-4" aria-hidden />
          <AlertDescription className="text-sm">{validationError}</AlertDescription>
        </Alert>
      ) : null}
      {saveState === "saving" ? (
        <p className="text-xs text-muted-foreground" aria-live="polite">Kaarttotalen worden herberekend…</p>
      ) : null}
    </div>
  );

  if (embedded) return content;

  return (
    <Card className={PUBLIC_CARD_CLASS}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-foreground">
          <SectionIcon icon={ShieldAlert} />
          Schorsingsregels
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-0">{content}</CardContent>
    </Card>
  );
};
