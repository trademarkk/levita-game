import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManagerDashboard } from "@/components/manager-dashboard";
import { GameShell } from "@/components/game-shell";
import type { GameState, Viewer } from "@/lib/types";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/adventure-manager", () => ({ AdventureManager: () => null }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const viewer: Viewer = { userId: "u", membershipId: "p", roomId: "a", displayName: "Гермиона", avatarKey: "hermione", role: "owner", branch: null };
const season = { id: "sa", name: "Сезон", status: "active", starts_at: "2026-10-01T00:00:00.000Z", ends_at: "2026-12-01T00:00:00.000Z" };

describe("paused and expired roll interfaces", () => {
  it("shows the manager the barrier pause and a filterable expired history with Moscow dates", () => {
    const state = {
      room: { id: "a", name: "А", slug: "a" }, season, members: [], tasks: [], rewards: [], finalPrizes: [], catalog: [], invites: [], boardCells: [],
      credits: [{ id: "saved", membership_id: "p", display_name: "Гермиона", reason: "Продажа на паузе", paused_at: "2026-10-19", waiting_for_villain: 1 }],
      expiredCredits: [
        { id: "e1", membership_id: "p", display_name: "Гермиона", reason: "Первая продажа", awarded_at: "2026-10-01T09:00:00.000Z", expired_at: "2026-10-04T09:00:00.000Z" },
        { id: "e2", membership_id: "q", display_name: "Ирина", reason: "Вторая продажа", awarded_at: "2026-10-02T09:00:00.000Z", expired_at: "2026-10-05T09:00:00.000Z" },
      ],
    };
    render(<ManagerDashboard viewer={viewer} initialState={state} />);
    expect(screen.getByText("Пауза — ждём победы над Волан-де-Мортом")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Сгоревшие броски (2)" })).toBeTruthy();
    expect(screen.getByText(/Начислен: 01.10.2026, 12:00:00 · Сгорел: 04.10.2026, 12:00:00/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Проверить игрока"), { target: { value: "p" } });
    expect(screen.getByText("Первая продажа")).toBeTruthy();
    expect(screen.queryByText("Вторая продажа")).toBeNull();
    fireEvent.change(screen.getByLabelText("Проверить игрока"), { target: { value: "" } });
    expect(screen.getByText("Вторая продажа")).toBeTruthy();
  });

  it("shows an empty expired history without changing old manager state compatibility", () => {
    render(<ManagerDashboard viewer={viewer} initialState={{ room: {}, season, members: [], tasks: [], rewards: [], finalPrizes: [], credits: [], catalog: [], invites: [], boardCells: [] }} />);
    expect(screen.getByText("Сгоревших бросков нет")).toBeTruthy();
  });

  it("explains the barrier pause, disables rolling, and shows the saved duration in My Journey", () => {
    const state: GameState = {
      generatedAt: "2026-10-19T12:00:00.123Z", viewer, room: { id: "a", name: "А", maxPlayers: 20 },
      season: { id: "sa", name: "Сезон", status: "active", startsAt: season.starts_at, endsAt: season.ends_at, winnerMembershipId: null, finalPrize: "Приз", villainDefeatedAt: null },
      players: [{ membershipId: "p", role: "owner", displayName: "Гермиона", avatarKey: "hermione", position: 34, availableRolls: 1, nextRollExpiresAt: null, blocked: false, cosmeticTier: 0 }],
      boardCells: [], events: [], myPendingTask: null, myRewards: [],
      myJourney: { totalSales: 1, achievements: [], nearestAchievementKeys: [], activeRolls: [{ id: "saved", paused: true, expiresAt: null, remainingMs: 17 * 3_600_000 + 22 * 60_000 }] },
    };
    render(<GameShell initialState={state} />);
    expect(screen.getByText(/На клетке 34 сроки действия всех твоих бросков на паузе/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Ждём победы над злодеем" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Мой путь" }));
    expect(screen.getByText("Пауза до победы над Волан-де-Мортом · сохранено 17 ч 22 мин")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Правила" }));
    expect(screen.queryByText(/Барьер не останавливает срок/)).toBeNull();
    expect(screen.getByText(/До клетки 34 действует обычный срок/)).toBeTruthy();
  });
});

const restoreState = {
  room: { id: "a", name: "А", slug: "a" }, season, members: [], tasks: [], rewards: [], finalPrizes: [], catalog: [], invites: [], boardCells: [], credits: [],
  expiredCredits: [{ id: "03c97ec6-b8ef-488b-82be-de4d198065bd", membership_id: "p", display_name: "Гермиона", reason: "Старая продажа", source_type: "sale", is_active: 1, member_role: "player", restored_at: null as string | null, awarded_at: "2026-10-01T09:00:00.000Z", expired_at: "2026-10-04T09:00:00.000Z" }],
};

describe("silent restoration button", () => {
  it("requires confirmation and does nothing if cancelled", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<ManagerDashboard viewer={viewer} initialState={restoreState} />);
    fireEvent.click(screen.getByRole("button", { name: /Восстановить бросок Гермиона/ }));
    expect(confirm.mock.calls[0][0]).toContain("Сообщения в чаты не отправляются");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("silently restores only the selected credit and prevents retry even if list refresh fails", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetch = vi.fn(async (path: string) => {
      if (path === "/api/manager/state") throw new Error("offline during refresh");
      return { ok: true, json: async () => ({ ok: true, alreadyRestored: false, restoredAt: "2026-10-19T12:00:00.123Z" }) };
    });
    vi.stubGlobal("fetch", fetch);
    render(<ManagerDashboard viewer={viewer} initialState={restoreState} />);
    const button = screen.getByRole("button", { name: /Восстановить бросок Гермиона/ }) as HTMLButtonElement;
    fireEvent.click(button);
    await screen.findByText("Бросок восстановлен на 72 часа. Сообщения в MAX и Telegram не отправлялись.");
    expect(button.disabled).toBe(true); expect(button.textContent).toContain("Уже восстановлен");
    fireEvent.click(button);
    expect(fetch).toHaveBeenCalledTimes(2);
    const [path, init] = (fetch.mock.calls as unknown as [string, RequestInit][])[0];
    expect(path).toBe("/api/manager/restore-roll");
    expect(JSON.parse(String(init.body))).toEqual({ creditId: restoreState.expiredCredits[0].id });
    expect(fetch.mock.calls.every(([path]) => ["/api/manager/restore-roll", "/api/manager/state"].includes(path))).toBe(true);
  });

  it("keeps the button available when restoring fails", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "Восстановление недоступно" }) })));
    render(<ManagerDashboard viewer={viewer} initialState={restoreState} />);
    const button = screen.getByRole("button", { name: /Восстановить бросок Гермиона/ }) as HTMLButtonElement;
    fireEvent.click(button);
    await screen.findByText("Восстановление недоступно");
    await waitFor(() => expect(button.disabled).toBe(false));
  });

  it.each([
    { restored_at: "2026-10-19", source_type: "sale", is_active: 1 },
    { restored_at: null, source_type: "restored", is_active: 1 },
    { restored_at: null, source_type: "sale", is_active: 0 },
  ])("disables credits that cannot be restored (%j)", changed => {
    render(<ManagerDashboard viewer={viewer} initialState={{ ...restoreState, expiredCredits: [{ ...restoreState.expiredCredits[0], ...changed }] }} />);
    expect((screen.getByRole("button", { name: /Восстановить бросок Гермиона/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
