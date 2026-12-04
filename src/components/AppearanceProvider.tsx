import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Toaster, toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { normalizeAppearance, type Appearance } from "@/lib/appearance";

const AppearanceContext = createContext<{
  appearance: Appearance;
  ready: boolean;
  saving: boolean;
  saveAppearance: (value: Appearance) => Promise<void>;
} | null>(null);

export function AppearanceProvider({ userId, children }: { userId: string | null; children: ReactNode }) {
  const [appearance, setAppearance] = useState<Appearance>("light");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const revision = useRef(0);

  useEffect(() => {
    let live = true;
    revision.current += 1;
    setReady(false);
    if (!userId) {
      setAppearance("light");
      setReady(true);
      return;
    }
    async function refresh() {
      if (savingRef.current || document.visibilityState !== "visible") return;
      const requestRevision = revision.current;
      const { data, error } = await supabase.from("profiles").select("appearance").eq("id", userId ?? "").maybeSingle();
      if (!live || requestRevision !== revision.current) return;
      if (!error && data) setAppearance(normalizeAppearance(data.appearance));
      setReady(true);
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      live = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [userId]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", appearance === "dark");
  }, [appearance]);

  async function saveAppearance(value: Appearance) {
    if (!userId || savingRef.current) return;
    const previous = appearance;
    savingRef.current = true;
    setSaving(true);
    const saveRevision = ++revision.current;
    setAppearance(value);
    try {
      const { data, error } = await supabase.from("profiles").update({ appearance: value }).eq("id", userId).select("appearance").single();
      if (error || !data) throw new Error("Unable to save appearance");
      if (revision.current === saveRevision) setAppearance(normalizeAppearance(data.appearance));
    } catch {
      if (revision.current === saveRevision) setAppearance(previous);
      toast.error("Couldn't save appearance. Please try again.");
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  return <AppearanceContext.Provider value={{ appearance, ready, saving, saveAppearance }}>
    {children}
    <Toaster theme={appearance} position="top-center" richColors />
  </AppearanceContext.Provider>;
}

export function useAppearance() {
  const context = useContext(AppearanceContext);
  if (!context) throw new Error("AppearanceProvider is required");
  return context;
}