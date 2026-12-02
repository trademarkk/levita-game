import "server-only";

import { randomUUID } from "node:crypto";
import { surpriseStories } from "@/lib/board";
import type { Transaction } from "@libsql/client";
import type { TaskAchievementTag } from "@/lib/types";

type TemplateReward = {
  name: string;
  value: number;
  brands?: string[];
};

type TemplateCell = {
  number: number;
  type: "normal" | "treasure" | "surprise" | "setback" | "trap" | "accelerate";
  title?: string;
  description?: string;
  achievementTag?: TaskAchievementTag;
  effect?: "move" | "extra_roll";
  value?: number;
  reward?: TemplateReward;
};

type TemplateTask = {
  title: string;
  description: string;
  achievementTag: TaskAchievementTag | null;
};

const surprise = (number: number, description: string): TemplateCell => ({ number, type: "surprise", description });
const normal = (number: number): TemplateCell => ({ number, type: "normal" });
const accelerate = (number: number, value = 1): TemplateCell => ({ number, type: "accelerate", effect: "move", value });
const setback = (number: number, value = -1): TemplateCell => ({ number, type: "setback", effect: "move", value });
const task = (
  number: number,
  title: string,
  description: string,
  achievementTag?: TaskAchievementTag,
): TemplateCell => ({ number, type: "trap", title, description, achievementTag });
const treasure = (
  number: number,
  name: string,
  value: number,
  brands: string[] = [],
): TemplateCell => ({ number, type: "treasure", reward: { name, value, brands } });

// Shared defaults copied into each new room; managers customize their own copy.
export const defaultRoomCells: readonly TemplateCell[] = [
  treasure(4, "Пополнение баланса телефона", 100),
  treasure(13, "Сертификат на маркетплейс", 300, ["Ozon", "Wildberries", "Золотое яблоко"]),
  treasure(22, "Пополнение баланса телефона", 200),
  treasure(31, "Сертификат на маркетплейс", 400, ["Ozon", "Wildberries", "Золотое яблоко"]),
  treasure(43, "Пополнение баланса телефона", 300),
  treasure(52, "Сертификат на маркетплейс", 500, ["Ozon", "Wildberries", "Золотое яблоко"]),
  treasure(61, "Пополнение баланса телефона", 300),
  treasure(67, "Сертификат на маркетплейс", 500, ["Ozon", "Wildberries", "Золотое яблоко"]),
  task(7,"Тёплые слова для Ордена Феникса","Сними короткое видео с добрыми словами своей команде и отправь его в общий чат."),
  task(16,"Колдография из Хогвартса","С согласия клиента сделай совместное фото после занятия и отправь в общий чат.","client_photo"),
  task(25,"Совиная почта с отзывом","Попроси довольного клиента оставить честный положительный отзыв на Яндекс Картах, 2ГИС или Google Картах. Покажи руководителю результат.","review"),
  task(33,"Поддержка Ордена Феникса","Поблагодари в общем чате коллегу за конкретную помощь клиенту или команде."),
  task(40,"Колдография команды","С согласия участников сделай общее фото после тренировки и отправь в чат.","client_photo"),
  task(49,"Заклинание заботы","Поделись с командой одной идеей улучшения сервиса и объясни, как её проверить."),
  task(58,"Тёплый приём в Хогвартсе","Узнай у нового клиента впечатления после занятия. Передай руководителю короткий итог без личных данных."),
  task(66,"Добрые вести для Хогвартса","Получите честный положительный отзыв довольного клиента на Яндекс Картах, 2ГИС или Google Картах и покажите руководителю.","review"),
  surprise(9,surpriseStories[0]),
  surprise(18,surpriseStories[1]),
  surprise(27,surpriseStories[2]),
  surprise(46,surpriseStories[3]),
  surprise(55,surpriseStories[4]),
  surprise(64,surpriseStories[5]),
  accelerate(6), accelerate(28,2), accelerate(54,2),
  {number:38,type:"accelerate",effect:"extra_roll",value:1},
  {number:65,type:"accelerate",effect:"extra_roll",value:1},
  setback(19), setback(44,-2), setback(62,-2),
  normal(35),
] as const;

export const defaultRoomTasks: readonly TemplateTask[] = [
  {
    title: "Письмо с добрым отзывом",
    achievementTag: "review",
    description: "Попроси клиентку, которая действительно довольна тренировкой, оставить честный положительный отзыв на Яндекс Картах, 2ГИС или Google Картах прямо при тебе. Выбери карточку той студии, которую она посещала, и не подсказывай готовый текст.",
  },
  {
    title: "Колдография с клиенткой",
    achievementTag: "client_photo",
    description: "Сделай тёплое фото с клиенткой в студии и отправь его в общий чат. Перед съёмкой и публикацией обязательно получи её согласие.",
  },
  {
    title: "Колдография после тренировки",
    achievementTag: "client_photo",
    description: "Сделай общее фото с группой после тренировки и отправь его в общий чат. Убедись, что все попавшие в кадр согласны на фото и публикацию.",
  },
  {
    title: "Маленький Патронус",
    achievementTag: null,
    description: "Узнай у клиентки, какой небольшой результат она заметила благодаря занятиям, и поделись этой историей в общем чате без личных данных.",
  },
  {
    title: "Заклинание заботы после занятия",
    achievementTag: null,
    description: "После тренировки уточни у новой клиентки её самочувствие и впечатления. Напиши руководителю короткий итог и важные пожелания клиентки.",
  },
  {
    title: "Порядок в Большом зале",
    achievementTag: null,
    description: "Проверь клиентскую зону, раздевалку и инвентарь по чек-листу. Пришли в общий чат фото аккуратно подготовленного пространства.",
  },
  {
    title: "Доброе слово для Ордена Феникса",
    achievementTag: null,
    description: "Отметь в общем чате конкретное действие коллеги, которое помогло клиентке или команде сегодня.",
  },
  {
    title: "Полезный контент",
    achievementTag: null,
    description: "Сними короткий полезный фрагмент о тренировке или студии для будущего контента. Не публикуй лица клиенток без их согласия.",
  },
  {
    title: "Встреча новой клиентки",
    achievementTag: null,
    description: "Лично помоги новой клиентке освоиться: покажи пространство, объясни порядок занятия и после уточни, всё ли было понятно.",
  },
  {
    title: "Идея для сервиса",
    achievementTag: null,
    description: "Предложи одно конкретное улучшение клиентского сервиса, которое можно проверить в течение недели, и отправь идею руководителю.",
  },
] as const;

export async function applyDefaultRoomTemplate(
  tx: Transaction,
  roomId: string,
  ownerMembershipId: string,
  now: string,
) {
  for (const templateTask of defaultRoomTasks) {
    await tx.execute({
      sql: `INSERT INTO task_templates
        (id, room_id, title, description, achievement_tag, requires_proof, is_active, created_at)
        VALUES (?, ?, ?, ?, ?, 1, 1, ?)`,
      args: [randomUUID(), roomId, templateTask.title, templateTask.description, templateTask.achievementTag, now],
    });
  }

  for (const cell of defaultRoomCells) {
    const rewardId = cell.reward ? `custom-cell:${roomId}:${cell.number}` : null;
    if (cell.reward) {
      await tx.execute({
        sql: `INSERT INTO reward_catalog
          (id, room_id, name, category, value, brand_choices_json, quantity, is_active, created_at)
          VALUES (?, ?, ?, 'custom_cell', ?, ?, 12, 1, ?)`,
        args: [rewardId, roomId, cell.reward.name, cell.reward.value, JSON.stringify(cell.reward.brands || []), now],
      });
    }
    await tx.execute({
      sql: `INSERT INTO board_cell_configs
        (room_id, cell_number, type, title, description, task_achievement_tag, effect, move_value,
          reward_catalog_id, updated_by_membership_id, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      args: [
        roomId,
        cell.number,
        cell.type,
        cell.title || null,
        cell.description || null,
        cell.achievementTag || null,
        cell.effect || null,
        cell.value ?? null,
        rewardId,
        ownerMembershipId,
        now,
      ],
    });
  }
}
