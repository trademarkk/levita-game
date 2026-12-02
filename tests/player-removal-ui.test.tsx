import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ManagerDashboard } from "@/components/manager-dashboard";
import type { Viewer } from "@/lib/types";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/components/adventure-manager", () => ({ AdventureManager: () => null }));
const viewer: Viewer = { userId: "owner-user", membershipId: "owner", roomId: "a", displayName: "Артём", avatarKey: "snape", role: "owner", branch: null };
const initialState = {
  room: { id: "a", name: "Комната", slug: "a", max_players: 20 },
  season: { id: "sa", name: "Сезон", status: "active", starts_at: "2026-09-01T00:00:00Z", ends_at: "2026-12-31T00:00:00Z" },
  members: [{ membership_id: "owner", display_name: "Артём", role: "owner", avatar_key: "snape" }, { membership_id: "player", display_name: "Гермиона", role: "player", avatar_key: "hermione" }],
  tasks: [], rewards: [], finalPrizes: [], credits: [], catalog: [], invites: [], boardCells: [],
};
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
describe("manager removes a player", () => {
  it("requires confirmation and never offers deleting the room owner", () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<ManagerDashboard viewer={viewer} initialState={initialState} />);
    expect(screen.queryByRole("button", { name: "Удалить игрока Артём" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Удалить игрока Гермиона" }));
    expect(confirm.mock.calls[0][0]).toContain("Карта и настройки клеток не изменятся");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sends only the membership ID, deselects the removed player and keeps the board untouched", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const fetch = vi.fn(async (path: string, init?: RequestInit) => {
      void init;
      return { ok: true, json: async () => path === "/api/manager/state" ? { ...initialState, members: initialState.members.slice(0, 1) } : { ok: true } };
    });
    vi.stubGlobal("fetch", fetch);
    render(<ManagerDashboard viewer={viewer} initialState={initialState} />);
    const select = screen.getByRole("checkbox", { name: /Гермиона/ });
    fireEvent.click(select);
    fireEvent.click(screen.getByRole("button", { name: "Удалить игрока Гермиона" }));
    await screen.findByText("Игрок Гермиона удалён из комнаты. Карта и настройки клеток сохранены.");
    expect(screen.queryByRole("button", { name: "Удалить игрока Гермиона" })).toBeNull();
    expect((screen.getByRole("button", { name: /Начислить выбранным \(0\)/ }) as HTMLButtonElement).disabled).toBe(true);
    const init = fetch.mock.calls[0][1] as RequestInit;
    expect(init.method).toBe("DELETE"); expect(JSON.parse(String(init.body))).toEqual({ membershipId: "player" });
    expect(fetch.mock.calls.every(([path]) => ["/api/manager/player", "/api/manager/state"].includes(path))).toBe(true);
  });
  it("keeps the player in place on a failed deletion", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, json: async () => ({ error: "Не удалось удалить" }) })));
    render(<ManagerDashboard viewer={viewer} initialState={initialState} />);
    fireEvent.click(screen.getByRole("button", { name: "Удалить игрока Гермиона" }));
    await screen.findByText("Не удалось удалить");
    expect(screen.getByRole("button", { name: "Удалить игрока Гермиона" })).toBeTruthy();
  });
  it("removes locally even when the post-success refresh fails", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      if (path === "/api/manager/state") throw new Error("network");
      return { ok: true, json: async () => ({ ok: true }) };
    }));
    render(<ManagerDashboard viewer={viewer} initialState={initialState} />);
    fireEvent.click(screen.getByRole("button", { name: "Удалить игрока Гермиона" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Удалить игрока Гермиона" })).toBeNull());
  });
});
