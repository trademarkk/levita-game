import { act } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GameBoard, leadingPlayerId, tokenTransform } from "@/components/game-board";
import { boardCoordinates } from "@/lib/board";
import type { GameState } from "@/lib/types";

const players: GameState["players"] = [
  {
    membershipId: "viewer",
    displayName: "Гермиона",
    avatarKey: "lioness-sun",
    role: "player",
    position: 0,
    availableRolls: 0,
    nextRollExpiresAt: null,
    blocked: false,
    cosmeticTier: 0,
  },
  {
    membershipId: "second",
    displayName: "Елена",
    avatarKey: "lioness-dawn",
    role: "player",
    position: 0,
    availableRolls: 0,
    nextRollExpiresAt: null,
    blocked: false,
    cosmeticTier: 0,
  },
  {
    membershipId: "third",
    displayName: "Мария",
    avatarKey: "zebra-light",
    role: "player",
    position: 0,
    availableRolls: 0,
    nextRollExpiresAt: null,
    blocked: false,
    cosmeticTier: 0,
  },
];

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("game board hydration", () => {
  it("anchors the villain portrait at the midpoint between cells 34 and 35", () => {
    const container = document.createElement("div");
    container.innerHTML = renderToString(<GameBoard players={players} viewerId="viewer" />);
    const marker = container.querySelector<HTMLElement>(".villain-board-marker");
    expect(Number.parseFloat(marker?.style.left || "")).toBeCloseTo((boardCoordinates[33].x + boardCoordinates[34].x) / 2);
    expect(Number.parseFloat(marker?.style.top || "")).toBeCloseTo((boardCoordinates[33].y + boardCoordinates[34].y) / 2);
  });

  it("shows exactly one crown above the furthest player, regardless of cosmetic tier", () => {
    const competitors = players.map((player, index) => ({
      ...player,
      position: index === 0 ? 12 : 7,
      cosmeticTier: index === 0 ? 0 : 3,
    }));
    const markup = renderToString(<GameBoard players={competitors} viewerId="viewer" />);
    expect(leadingPlayerId(competitors, "viewer")).toBe("viewer");
    expect(markup.match(/class="token-crown"/g)).toHaveLength(1);
    expect(markup).toMatch(/player-token cosmetic-tier-0 is-me[^>]*>[\s\S]*?<span class="token-crown"/);
  });

  it("uses a stable tie-breaker and follows the animated position", () => {
    const competitors = players.map((player) => ({ ...player, position: 10, cosmeticTier: 3 }));
    expect(leadingPlayerId(competitors, "viewer")).toBe("second");
    expect(leadingPlayerId(competitors, "viewer", 11)).toBe("viewer");
    expect(leadingPlayerId(players, "viewer")).toBeNull();
  });

  it("serializes negative token offsets as stable valid CSS", () => {
    expect(tokenTransform(-9.000000000000007, -15.58845726811989))
      .toBe("translate(calc(-50% - 9px), calc(-72% - 15.588px))");
  });

  it("hydrates overlapping player tokens without a style mismatch", async () => {
    const board = <GameBoard players={players} viewerId="viewer" />;
    const container = document.createElement("div");
    container.innerHTML = renderToString(board);
    document.body.appendChild(container);
    const errors: unknown[][] = [];
    const errorSpy = vi.spyOn(console, "error").mockImplementation((...args) => errors.push(args));
    let root: Root | undefined;

    await act(async () => {
      root = hydrateRoot(container, board);
      await Promise.resolve();
    });

    expect(errors.flat().join(" ")).not.toContain("hydration");
    await act(async () => root?.unmount());
    errorSpy.mockRestore();
  });
});
