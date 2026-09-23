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
    label: "Тропа",
    icon: "•",
    color: "#fff7dc",
    description: "Спокойный участок пути",
  },
  treasure: {
    label: "Сокровище",
    icon: "✦",
    color: "#f4c84b",
    description: "Случайный подарок из запасов сезона",
  },
  surprise: {
    label: "Событие",
    icon: "?",
    color: "#7bc4d6",
    description: "Интересный факт",
  },
  setback: {
    label: "Препятствие",
    icon: "↓",
    color: "#d56b4b",
    description: "Возвращает на одну или две клетки",
  },
  trap: {
    label: "Задание",
    icon: "!",
    color: "#a76bb5",
    description: "Открывает задание и блокирует следующий ход до его проверки",
  },
  accelerate: {
    label: "Ускорение",
    icon: "↑",
    color: "#75b86b",
    description: "Движение вперёд или дополнительный бросок",
  },
  finish: {
    label: "Замок великих",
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
  "Луна не светит сама: мы видим солнечный свет, отражённый её поверхностью.",
  "У осьминога три сердца. Два направляют кровь к жабрам, а третье — к остальному телу.",
  "Кораллы — животные, а не растения. Рифы создаются колониями крошечных коралловых полипов.",
  "Снежинки формируются из кристаллов льда. Их шестилучевая симметрия связана со строением кристалла.",
  "Киты дышат воздухом: чтобы сделать вдох, им нужно подниматься к поверхности воды.",
  "Пустыня — не обязательно жаркое место. Антарктида тоже пустыня: там выпадает очень мало осадков.",
  "Радуга появляется, когда солнечный свет преломляется и отражается в каплях воды.",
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
