import { randomUUID } from "node:crypto";
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());

async function main() {
const { sendMaxMessage } = await import("../src/lib/max");
const { query } = await import("../src/lib/db");
const room = (await query("SELECT id, max_bot_token, max_chat_id FROM rooms ORDER BY created_at LIMIT 1")).rows[0];
if (!room) throw new Error("Нет комнаты для проверки MAX.");
const roomId = String(room.id);
const credentials = {
  token: room.max_bot_token == null ? null : String(room.max_bot_token),
  chatId: room.max_chat_id == null ? null : String(room.max_chat_id),
};

const messages = [
  {
    "key": "season-start",
    "title": "Старт сезона",
    "text": "🚂❄️ Хогвартс-экспресс отправляется! Сезон «LEVITA: книга о Гарри Поттере» начался. Все волшебники на старте, финиш — клетка 70. Главный подарок — 10 000 ₽."
  },
  {
    "key": "credit",
    "title": "Начислен бросок",
    "text": "🎩🎲 Гермиона, Распределительная шляпа награждает тебя новым броском! Он доступен 72 часа. На время задания и ожидания победы над Волан-де-Мортом на клетке 34 отсчёт приостанавливается. Открывай Карту Мародёров!"
  },
  {
    "key": "roll-normal",
    "title": "Обычный ход",
    "text": "🎲 Гермиона бросает кубик в Хогвартсе — выпало 4! Клетка 12. Карта Мародёров ведёт тебя по заснеженным коридорам замка."
  },
  {
    "key": "roll-treasure",
    "title": "Подарок",
    "text": "🎁 Гермиона открывает подарок под елью Хогвартса на клетке 13 — сертификат на маркетплейс 300 ₽."
  },
  {
    "key": "roll-treasure-empty",
    "title": "Подарки закончились",
    "text": "🎁 Под праздничной елью больше нет доступных подарков. Ход сохранён в журнале Хогвартса."
  },
  {
    "key": "roll-surprise",
    "title": "Совиная почта",
    "text": "🦉 Сова принесла письмо из Хогвартса. В Большом зале зажглись парящие свечи, а под елью ждут новогодние подарки."
  },
  {
    "key": "roll-setback",
    "title": "Движущаяся лестница",
    "text": "🪜 Лестница Хогвартса меняет направление и возвращает Гермиону на 2 клетки."
  },
  {
    "key": "roll-accelerate",
    "title": "Нимбус",
    "text": "🧹 Нимбус подхватывает Гермиону и переносит вперёд на 2 клетки."
  },
  {
    "key": "roll-extra",
    "title": "Дополнительный бросок",
    "text": "🎩 Распределительная шляпа награждает Гермиону дополнительным броском на 72 часа."
  },
  {
    "key": "roll-task",
    "title": "Испытание",
    "text": "📜 Гермиона получает свиток с испытанием «Колдография с клиенткой». Выполни задание и дождись подтверждения руководителя, чтобы продолжить путь."
  },
  {
    "key": "task-complete",
    "title": "Задание подтверждено",
    "text": "✅ Гермиона, испытание Хогвартса пройдено! Руководитель подтвердил выполнение. Отсчёт времени бросков возобновится, если путь открыт. На клетке 34 до победы над Волан-де-Мортом пауза сохраняется."
  },
  {
    "key": "achievement",
    "title": "Достижение",
    "text": "🏅 Хогвартс присуждает новый титул — Гермиона! «Письмо из Хогвартса». Ещё одна награда в твоей коллекции волшебника."
  },
  {
    "key": "villain",
    "title": "Победа над Волан-де-Мортом",
    "text": "🏰 Чары Волан-де-Морта разрушены! Руководитель подтвердил дневную цель команды. Проход после клетки 34 открыт для каждого."
  },
  {
    "key": "finish",
    "title": "Финиш",
    "text": "🏆 Хогвартс чествует победителя — Гермиона! Клетка 70 достигнута раньше остальных. Большой зал ждёт тебя на новогоднем пиру."
  },
  {
    "key": "prize",
    "title": "Главный приз вручён",
    "text": "🎁 Главный подарок зимнего Хогвартса вручён! Победитель — Гермиона, приз — 10 000 ₽. Счастливого волшебного Нового года!"
  },
  {
    "key": "reminder-24",
    "title": "Напоминание за сутки",
    "text": "🦉 Гермиона, Распределительная шляпа напоминает о броске! До сгорания осталось меньше суток. Загляни на Карту Мародёров."
  },
  {
    "key": "reminder-3",
    "title": "Срочное напоминание",
    "text": "⏳ Гермиона, срочная совиная почта! До сгорания броска осталось меньше 3 часов. Открывай Карту Мародёров и бросай кубик!"
  },
  {
    "key": "digest",
    "title": "Итоги дня",
    "text": "🦉 LEVITA: книга о Гарри Поттере. Совы принесли итоги дня. Зачтено продаж — 2, совершено ходов — 2, пройдено клеток — 8, получено титулов — 1. До встречи в новогоднем Хогвартсе!"
  }
] as const;

const batchId = `${new Date().toISOString()}:${randomUUID()}`;
let failed = 0;
for (let index = 0; index < messages.length; index += 1) {
  const message = messages[index];
  const heading = `🧪 **ТЕСТ MAX ${index + 1}/${messages.length}: ${message.title}**`;
  const result = await sendMaxMessage(roomId, `${heading}\n\n${message.text}`, `preview:${batchId}:${message.key}`, credentials);
  console.log(`${index + 1}. ${message.title}: ${result.status}`);
  if (result.status !== "sent") failed += 1;
}

if (failed) {
  console.error(`Не отправлено сообщений: ${failed} из ${messages.length}.`);
  process.exitCode = 1;
} else {
  console.log(`Отправлено тестовых сообщений: ${messages.length}.`);
}
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
