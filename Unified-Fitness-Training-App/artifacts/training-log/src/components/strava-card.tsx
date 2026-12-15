import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  getGetDashboardQueryKey,
  getGetRunStatsQueryKey,
  getListRunsQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Loader2, Zap, CheckCircle2, XCircle, Download } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

// ---------------------------------------------------------------------------
// API helpers (Strava endpoints are not in the OpenAPI spec, call directly)
// ---------------------------------------------------------------------------

const API = import.meta.env.BASE_URL.replace(/\/$/, "");

async function fetchStravaStatus(): Promise<{ connected: boolean; athleteName?: string }> {
  const r = await fetch(`${API}/api/strava/status`);
  if (!r.ok) throw new Error("Failed to fetch Strava status");
  return r.json();
}

async function importStravaRuns(days: number): Promise<{ imported: number; skipped: number; message: string }> {
  const r = await fetch(`${API}/api/strava/import?days=${days}`, { method: "POST" });
  if (!r.ok) {
    const body = await r.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? "Import failed");
  }
  return r.json();
}

async function disconnectStrava(): Promise<void> {
  const r = await fetch(`${API}/api/strava/disconnect`, { method: "DELETE" });
  if (!r.ok) throw new Error("Disconnect failed");
}

// ---------------------------------------------------------------------------
// Strava orange brand colour (matches their official brand guide)
// ---------------------------------------------------------------------------
const STRAVA_ORANGE = "#FC4C02";

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export function StravaCard() {
  const [, navigate] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [importDays, setImportDays] = useState<30 | 60 | 90>(90);

  // Read OAuth result from URL query params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const result = params.get("strava");
    if (!result) return;

    // Remove the query param without triggering a navigation
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, "", cleanUrl);

    if (result === "connected") {
      toast({ title: "Strava connected!", description: "You can now import your recent runs." });
      queryClient.invalidateQueries({ queryKey: ["stravaStatus"] });
    } else if (result === "denied") {
      toast({ title: "Strava access denied", description: "You cancelled the Strava authorization.", variant: "destructive" });
    } else if (result === "error" || result === "misconfigured") {
      toast({ title: "Strava connection failed", description: "Check that your Strava credentials are configured.", variant: "destructive" });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: status, isLoading: statusLoading } = useQuery({
    queryKey: ["stravaStatus"],
    queryFn: fetchStravaStatus,
    staleTime: 60_000,
  });

  const importMutation = useMutation({
    mutationFn: () => importStravaRuns(importDays),
    onSuccess: (data) => {
      toast({
        title: data.imported > 0 ? `Imported ${data.imported} run${data.imported !== 1 ? "s" : ""}` : "Nothing new",
        description: data.message,
      });
      // Refresh runs list and dashboard stats
      queryClient.invalidateQueries({ queryKey: getListRunsQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() });
      queryClient.invalidateQueries({ queryKey: getGetRunStatsQueryKey() });
    },
    onError: (err: Error) => {
      toast({ title: "Import failed", description: err.message, variant: "destructive" });
    },
  });

  const disconnectMutation = useMutation({
    mutationFn: disconnectStrava,
    onSuccess: () => {
      toast({ title: "Strava disconnected" });
      queryClient.invalidateQueries({ queryKey: ["stravaStatus"] });
    },
    onError: (err: Error) => {
      toast({ title: "Disconnect failed", description: err.message, variant: "destructive" });
    },
  });

  return (
    <Card className="border-border/60">
      <CardHeader className="pb-3 flex flex-row items-center justify-between">
        <div className="flex items-center gap-3">
          {/* Strava wordmark-style logo */}
          <div
            className="size-8 rounded flex items-center justify-center font-bold text-white text-xs tracking-tighter"
            style={{ backgroundColor: STRAVA_ORANGE }}
          >
            S
          </div>
          <div>
            <CardTitle className="text-base font-semibold">Strava</CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">Sync your activities automatically</p>
          </div>
        </div>

        {statusLoading ? (
          <Loader2 className="size-4 animate-spin text-muted-foreground" />
        ) : status?.connected ? (
          <Badge className="gap-1.5 text-xs font-medium bg-emerald-500/15 text-emerald-400 border-emerald-500/30">
            <CheckCircle2 className="size-3" />
            Connected
          </Badge>
        ) : (
          <Badge variant="outline" className="gap-1.5 text-xs font-medium text-muted-foreground">
            <XCircle className="size-3" />
            Not connected
          </Badge>
        )}
      </CardHeader>

      <CardContent className="pt-0">
        {!statusLoading && !status?.connected && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <p className="text-sm text-muted-foreground flex-1">
              Connect Strava to import your runs — distance, pace, heart rate, elevation, all synced.
            </p>
            <a
              href={`${API}/api/strava/auth`}
              className="shrink-0 inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold text-white transition-opacity hover:opacity-90"
              style={{ backgroundColor: STRAVA_ORANGE }}
            >
              <Zap className="size-4" />
              Connect with Strava
            </a>
          </div>
        )}

        {!statusLoading && status?.connected && (
          <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
            <p className="text-sm text-muted-foreground flex-1">
              Connected as <span className="text-foreground font-medium">{status.athleteName}</span>.
              Import your recent runs below.
            </p>

            <div className="flex items-center gap-2 shrink-0">
              {/* Days selector */}
              <select
                value={importDays}
                onChange={(e) => setImportDays(Number(e.target.value) as 30 | 60 | 90)}
                className="h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              >
                <option value={30}>Last 30 days</option>
                <option value={60}>Last 60 days</option>
                <option value={90}>Last 90 days</option>
              </select>

              <button
                onClick={() => importMutation.mutate()}
                disabled={importMutation.isPending}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: STRAVA_ORANGE }}
              >
                {importMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Download className="size-4" />
                )}
                Import Runs
              </button>

              <button
                onClick={() => disconnectMutation.mutate()}
                disabled={disconnectMutation.isPending}
                className="px-3 py-2 rounded-md text-xs text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
                title="Disconnect Strava"
              >
                Disconnect
              </button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
