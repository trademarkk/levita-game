import type { BoardCell, CellType } from "@/lib/types";

const treasureCells = new Set([4, 13, 22, 31, 43, 52, 61, 67]);
const surpriseCells = new Set([9, 18, 27, 46, 55, 64]);
const trapCells = new Set([7, 16, 25, 33, 40, 49, 58, 66]);
const setbacks = new Map([
  [19, -1],
  [44, -2],
  [62, -2],
]);
const accelerators = new Map<number, Pick<BoardCell, "effect" | "value">>([
  [6, { effect: "move", value: 1 }],
  [28, { effect: "move", value: 2 }],
  [54, { effect: "move", value: 2 }],
  [38, { effect: "extra_roll", value: 1 }],
  [65, { effect: "extra_roll", value: 1 }],
]);

export const boardCells: BoardCell[] = Array.from({ length: 70 }, (_, index) => {
  const number = index + 1;
  if (number === 70) return { number, type: "finish" };
  if (treasureCells.has(number)) return { number, type: "treasure" };
  if (surpriseCells.has(number)) return { number, type: "surprise" };
  if (trapCells.has(number)) return { number, type: "trap" };
  if (setbacks.has(number)) {
    return { number, type: "setback", effect: "move", value: setbacks.get(number) };
  }
  const accelerator = accelerators.get(number);
  if (accelerator) return { number, type: "accelerate", ...accelerator };
  return { number, type: "normal" };
});

export function getBoardCell(number: number) {
  return boardCells[Math.max(1, Math.min(70, number)) - 1];
}

export const cellMeta: Record<
  CellType,
  { label: string; icon: string; color: string; description: string }
> = {
  normal: {
    label: "Волшебный путь",
    icon: "•",
    color: "#fff7dc",
    description: "Заснеженные коридоры Хогвартса",
  },
  treasure: {
    label: "Подарок Хогвартса",
    icon: "✦",
    color: "#f4c84b",
    description: "Подарок из доступных запасов сезона под праздничной елью",
  },
  surprise: {
    label: "Совиная почта",
    icon: "?",
    color: "#7bc4d6",
    description: "Праздничные вести из волшебного мира",
  },
  setback: {
    label: "Движущаяся лестница",
    icon: "↓",
    color: "#d56b4b",
    description: "Возвращает на одну или две клетки",
  },
  trap: {
    label: "Испытание Хогвартса",
    icon: "!",
    color: "#a76bb5",
    description: "Открывает задание и блокирует следующий ход до его проверки",
  },
  accelerate: {
    label: "Волшебная помощь",
    icon: "↑",
    color: "#75b86b",
    description: "Полёт на Нимбусе или бросок от Распределительной шляпы",
  },
  finish: {
    label: "Новогодний пир",
    icon: "♛",
    color: "#efc85f",
    description: "Финиш сезона",
  },
};

type Point = { x: number; y: number };

// Ten positions per chapter, aligned to the seven terrain bands in the artwork.
export function generateBoardCoordinates(count = 70): Point[] {
  if (count !== 70) throw new Error("The seven-chapter layout requires 70 cells");
  return Array.from({ length: count }, (_, index) => {
    const chapter = Math.floor(index / 10);
    const step = index % 10;
    return { x: 8 + (chapter % 2 === 0 ? step : 9 - step) * (84 / 9), y: 93 - chapter * 13 };
  });
}
export const boardCoordinates = generateBoardCoordinates();

export const surpriseStories = [
  "Совиная почта принесла письмо из Хогвартса. В праздничной книге открылась новая страница твоего пути.",
  "В витрине Косого переулка кружатся волшебные снежинки. Остановись на мгновение: даже маленькая победа заслуживает радости.",
  "Хогвартс-экспресс пробирается сквозь снег. За окном загораются огни замка — впереди новогодние каникулы в Хогвартсе.",
  "В Хогсмиде пахнет имбирным печеньем, а на дверях звенят колокольчики. Тёплая поддержка команды согревает сильнее любого заклинания.",
  "На Карте Мародёров появились новые следы. Каждый ход приближает тебя к тайнам зимнего Хогвартса.",
  "В Большом зале зажглись парящие свечи. Под праздничной елью ждут подарки, а впереди — ещё одна волшебная глава.",
  "Серебристый Патронус осветил снежную тропу. Вспомни свою маленькую победу и сохрани это тёплое чувство."
];

export function assertBoardDistribution() {
  const counts = boardCells.reduce<Record<CellType, number>>(
    (acc, cell) => {
      acc[cell.type] += 1;
      return acc;
    },
    { normal: 0, treasure: 0, surprise: 0, setback: 0, trap: 0, accelerate: 0, finish: 0 },
  );
  return counts;
}
