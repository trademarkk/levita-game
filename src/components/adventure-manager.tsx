"use client";

import { useEffect, useState } from "react";
import { VillainPortrait } from "@/components/villain-portrait";

type Adventure = { target: number; defeatedAt: string | null };

export function AdventureManager() {
  const [data, setData] = useState<Adventure | null>(null);
  const [target, setTarget] = useState(100000);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/manager/adventure").then(r => r.json()).then(value => {
      if (!active) return;
      if (value.error) setMessage(value.error);
      else { setData(value); setTarget(value.target); }
    }).catch(() => { if (active) setMessage("Не удалось загрузить данные приключения."); });
    return () => { active = false; };
  }, []);

  async function submit(action: "target" | "defeat") {
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/manager/adventure", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(action === "target" ? { target } : {}) }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Не удалось сохранить");
      const refreshed = await fetch("/api/manager/adventure");
      const value = await refreshed.json();
      if (!refreshed.ok) throw new Error(value.error || "Не удалось обновить состояние");
      setData(value); setTarget(value.target);
      setMessage(action === "defeat" ? "Победа подтверждена. Проход открыт всем героям комнаты." : "Дневная цель сохранена.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Ошибка соединения");
    } finally { setBusy(false); }
  }

  return <section className="manager-card player-access-card adventure-manager">
    <VillainPortrait defeated={Boolean(data?.defeatedAt)} />
    <p className="eyebrow">Команда защитников Хогвартса</p><h2>Чары Волан-де-Морта</h2>
    <p>После клетки 34 дорога закрыта. Когда команда достигнет цели по выручке за один день, подтвердите победу: проход откроется всей комнате.</p>
    <label htmlFor="villain-target">Цель за один день, ₽</label>
    <input id="villain-target" type="number" min={1} max={100000000} value={target} onChange={event => setTarget(Number(event.target.value))} disabled={busy || Boolean(data?.defeatedAt)} />
    <div className="adventure-actions">
      <button className="outline-button" disabled={busy || !data || Boolean(data.defeatedAt)} onClick={() => void submit("target")}>Сохранить цель</button>
      <button className="primary-button" disabled={busy || !data || Boolean(data.defeatedAt)} onClick={() => {
        if (window.confirm("Подтверждаете достижение дневной выручки " + data?.target.toLocaleString("ru-RU") + " ₽? Проход откроется всем героям до конца сезона.")) void submit("defeat");
      }}>{data?.defeatedAt ? "Волан-де-Морт побеждён — путь открыт" : "Подтвердить победу над Волан-де-Мортом"}</button>
    </div>
    {message && <p role="status">{message}</p>}
  </section>;
}
