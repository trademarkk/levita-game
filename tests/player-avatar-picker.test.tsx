import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PlayerAvatarPicker, avatarSubmission, type PlayerAvatarChoice } from "@/components/player-avatar-picker";
import { AvatarPortrait } from "@/components/avatar-portrait";
import { GameBoard } from "@/components/game-board";
import { ManagerDashboard } from "@/components/manager-dashboard";
import type { GameState, Viewer } from "@/lib/types";
import { AVATAR_INPUT_LIMIT, DEFAULT_AVATAR_CROP } from "@/lib/avatar-upload";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

function Picker({ initial = { mode: "existing", key: "hermione" } as PlayerAvatarChoice }) {
  const [value, setValue] = useState(initial);
  return <><PlayerAvatarPicker value={value} occupiedKeys={["snape"]} onChange={setValue} /><output data-testid="choice">{JSON.stringify(value)}</output></>;
}

class LoadedImage {
  naturalWidth = 1000;
  naturalHeight = 600;
  onload: null | (() => void) = null;
  onerror: null | (() => void) = null;
  set src(value: string) { if (value) queueMicrotask(() => this.onload?.()); }
}

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("player avatar selection", () => {
  it("offers existing heroes but blocks those already assigned in this room", () => {
    render(<Picker />);
    expect((screen.getByRole("button", { name: "Северус Снейп" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Невилл Долгопупс" }));
    expect(screen.getByTestId("choice").textContent).toContain('"key":"neville"');
    expect(screen.getByRole("button", { name: "Невилл Долгопупс" }).getAttribute("aria-pressed")).toBe("true");
  });
  it("previews an uploaded file, adjusts the crop, and can return to a ready-made hero", async () => {
    vi.stubGlobal("Image", LoadedImage);
    render(<Picker />);
    fireEvent.click(screen.getByRole("button", { name: "Своё изображение" }));
    fireEvent.change(screen.getByLabelText("Выбрать изображение"), { target: { files: [new File(["photo"], "test.png", { type: "image/png" })] } });
    await screen.findByRole("img", { name: "Предпросмотр аватара на карте" });
    fireEvent.change(screen.getByRole("slider", { name: "Приближение" }), { target: { value: "2" } });
    expect(screen.getByTestId("choice").textContent).toContain('"zoom":2');
    fireEvent.click(screen.getByRole("button", { name: "Готовый герой" }));
    expect(screen.queryByRole("img", { name: "Предпросмотр аватара на карте" })).toBeNull();
    expect(screen.getByTestId("choice").textContent).toContain('"mode":"existing"');
  });
  it("rejects oversized and unsupported uploads without retaining an old image", () => {
    render(<Picker initial={{ mode: "upload", image: { file: new File(["x"], "a.png"), url: "data:image/png;base64,eA==", width: 100, height: 100 }, crop: DEFAULT_AVATAR_CROP }} />);
    const input = screen.getByLabelText("Выбрать изображение");
    fireEvent.change(input, { target: { files: [new File([new Uint8Array(AVATAR_INPUT_LIMIT + 1)], "large.png", { type: "image/png" })] } });
    expect(screen.getByRole("alert").textContent).toContain("до 5 МБ");
    expect(screen.queryByRole("img", { name: "Предпросмотр аватара на карте" })).toBeNull();
    fireEvent.change(input, { target: { files: [new File(["<svg/>"], "a.svg", { type: "image/svg+xml" })] } });
    expect(screen.getByRole("alert").textContent).toContain("JPG");
  });
  it("crops and compresses before upload instead of submitting a multi-megabyte original", async () => {
    vi.stubGlobal("Image", LoadedImage);
    const drawImage = vi.fn();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["webp"], { type: "image/webp" })));
    const result = await avatarSubmission({ mode: "upload", image: { file: new File([new Uint8Array(AVATAR_INPUT_LIMIT)], "source.png"), url: "data:image/png;base64,eA==", width: 1000, height: 600 }, crop: { zoom: 2, x: 1, y: 0 } });
    expect(result.type).toBe("image/webp"); expect(result.size).toBe(4);
    expect(drawImage.mock.calls[0].slice(1)).toEqual([700, 0, 300, 300, 0, 0, 512, 512]);
  });
  it("uses custom portraits on the board while preserving token cosmetics", () => {
    const player: GameState["players"][number] = { membershipId: "a", displayName: "Гермиона", avatarKey: "custom", avatarUrl: "/api/avatars/portrait-a", role: "player", position: 12, availableRolls: 1, nextRollExpiresAt: null, blocked: false, cosmeticTier: 3 };
    const { container } = render(<GameBoard players={[player]} viewerId="a" animatedViewerPosition={13} />);
    expect((screen.getByRole("img", { name: "Гермиона" }) as HTMLElement).style.backgroundImage).toContain("/api/avatars/portrait-a");
    expect(container.querySelectorAll(".token-crown")).toHaveLength(1);
    expect(container.querySelector(".player-token")?.getAttribute("title")).toContain("клетка 13");
    expect(container.querySelector(".cosmetic-tier-3 .token-trail")).toBeTruthy();
  });
  it("uses a named wizard emblem when no custom portrait was uploaded", () => {
    const { container } = render(<AvatarPortrait avatarKey="neville" />);
    const avatar = container.querySelector<HTMLElement>(".avatar-portrait")!;
    expect(avatar.style.backgroundImage).toBe("");
    expect(screen.getByRole("img", { name: "Невилл Долгопупс" })).toBeTruthy();
    expect(avatar.querySelector("svg")).toBeTruthy();
    expect(avatar.textContent).toBe("НД");
  });
});

describe("manager creates players", () => {
  const viewer: Viewer = { userId: "u", membershipId: "m", roomId: "room", displayName: "Артём", avatarKey: "snape", branch: null, role: "owner" };
  const initialState = { room: { id: "room", name: "Комната", slug: "room", max_players: 20 }, season: { id: "s", name: "Сезон", starts_at: "2026-09-01T00:00:00Z", ends_at: "2026-10-31T00:00:00Z", status: "active" }, members: [{ membership_id: "m", display_name: "Артём", avatar_key: "snape", role: "owner" }], tasks: [], rewards: [], finalPrizes: [], credits: [], catalog: [], invites: [], boardCells: [] };

  it("submits a selected hero and shows the created PIN", async () => {
    const requests: Array<{ path: string; body: unknown }> = [];
    vi.stubGlobal("fetch", vi.fn(async (path: string, init?: RequestInit) => {
      if (path === "/api/manager/state") return { ok: true, json: async () => initialState };
      requests.push({ path, body: init?.body });
      return { ok: true, json: async () => ({ displayName: "Гермиона К.", pin: "1234", roomUrl: "http://localhost/room/room" }) };
    }));
    render(<ManagerDashboard viewer={viewer} initialState={initialState} />);
    fireEvent.click(screen.getByRole("button", { name: /Доступ и сезон/ }));
    fireEvent.change(screen.getByLabelText("Полное имя с первой буквой фамилии"), { target: { value: "Гермиона К." } });
    fireEvent.click(screen.getByRole("button", { name: "Невилл Долгопупс" }));
    fireEvent.click(screen.getByRole("button", { name: "Создать игрока и PIN" }));
    await screen.findByText("1234");
    expect(JSON.parse(String(requests.find(request => request.path === "/api/manager/player")?.body)).avatarKey).toBe("neville");
  });
  it("submits a cropped file as multipart and blocks creation until the image is ready", async () => {
    vi.stubGlobal("Image", LoadedImage);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(callback => callback(new Blob(["webp"], { type: "image/webp" })));
    const fetch = vi.fn(async (path: string) => ({ ok: true, json: async () => path === "/api/manager/state" ? initialState : { displayName: "Гермиона К.", pin: "5678", roomUrl: "http://localhost/room/room" } }));
    vi.stubGlobal("fetch", fetch);
    render(<ManagerDashboard viewer={viewer} initialState={initialState} />);
    fireEvent.click(screen.getByRole("button", { name: /Доступ и сезон/ }));
    fireEvent.change(screen.getByLabelText("Полное имя с первой буквой фамилии"), { target: { value: "Гермиона К." } });
    fireEvent.click(screen.getByRole("button", { name: "Своё изображение" }));
    const create = screen.getByRole("button", { name: "Создать игрока и PIN" }) as HTMLButtonElement;
    expect(create.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Выбрать изображение"), { target: { files: [new File(["picture"], "a.png", { type: "image/png" })] } });
    await waitFor(() => expect(create.disabled).toBe(false));
    fireEvent.click(create);
    await screen.findByText("5678");
    const request = fetch.mock.calls.find(([path]) => path === "/api/manager/player") as unknown as [string, RequestInit];
    const form = request[1].body as FormData;
    expect(form.get("displayName")).toBe("Гермиона К.");
    expect((form.get("avatar") as File).type).toBe("image/webp");
    expect(request[1].headers).toBeUndefined();
  });
  it("preserves the created player's PIN even if refreshing the list fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async (path: string) => {
      if (path === "/api/manager/state") throw new Error("network failure");
      return { ok: true, json: async () => path === "/api/manager/player"
        ? { displayName: "Гермиона К.", pin: "9876", roomUrl: "http://localhost/room/room" }
        : { target: 100000, defeatedAt: null } };
    }));
    render(<ManagerDashboard viewer={viewer} initialState={initialState} />);
    fireEvent.click(screen.getByRole("button", { name: /Доступ и сезон/ }));
    fireEvent.change(screen.getByLabelText("Полное имя с первой буквой фамилии"), { target: { value: "Гермиона К." } });
    fireEvent.click(screen.getByRole("button", { name: "Создать игрока и PIN" }));
    await screen.findByText("9876");
    expect(screen.getByText("Игрок создан. Передайте ему общую ссылку комнаты и личный PIN.")).toBeTruthy();
  });
});
