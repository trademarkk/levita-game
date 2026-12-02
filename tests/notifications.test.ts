import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
vi.mock("@/lib/db",()=>({query:vi.fn()}));
vi.mock("@/lib/max",()=>({sendMaxMessage:vi.fn()}));
vi.mock("@/lib/telegram",()=>({sendTelegramMessage:vi.fn()}));
import { query } from "@/lib/db";
import { sendMaxMessage } from "@/lib/max";
import { sendTelegramMessage } from "@/lib/telegram";
import { sendGameNotification } from "@/lib/notifications";
describe("room notification routing",()=>{
  beforeEach(()=>vi.resetAllMocks());
  it("uses only the selected room credentials for both channels",async()=>{
    vi.mocked(query).mockResolvedValue({rows:[{max_bot_token:"max-room-a",max_chat_id:"-101",telegram_bot_token:"tg-room-a",telegram_chat_id:"-202"}]} as unknown as Awaited<ReturnType<typeof query>>);
    vi.mocked(sendMaxMessage).mockResolvedValue({status:"sent"});
    vi.mocked(sendTelegramMessage).mockResolvedValue({status:"sent",messageIds:[1]});
    await sendGameNotification("room-a","✨💛 Победа!","victory:a");
    expect(query).toHaveBeenCalledWith(expect.any(String),["room-a"]);
    expect(sendMaxMessage).toHaveBeenCalledWith("room-a","❄️ **LEVITA: книга о Гарри Поттере**\n\n✨💛 Победа!","victory:a",{token:"max-room-a",chatId:"-101"});
    expect(sendTelegramMessage).toHaveBeenCalledWith("room-a","❄️ **LEVITA: книга о Гарри Поттере**\n\n✨💛 Победа!","victory:a",{token:"tg-room-a",chatId:"-202"});
  });
  it("does not use environment tokens when the room has no settings",async()=>{
    vi.mocked(query).mockResolvedValue({rows:[{}]} as unknown as Awaited<ReturnType<typeof query>>);
    await sendGameNotification("room-b","test","event");
    expect(sendMaxMessage).toHaveBeenCalledWith("room-b","❄️ **LEVITA: книга о Гарри Поттере**\n\ntest","event",{token:null,chatId:null});
    expect(sendTelegramMessage).toHaveBeenCalledWith("room-b","❄️ **LEVITA: книга о Гарри Поттере**\n\ntest","event",{token:null,chatId:null});
  });
  it("still sends Telegram when MAX fails",async()=>{
    vi.mocked(query).mockResolvedValue({rows:[{}]} as unknown as Awaited<ReturnType<typeof query>>);
    vi.mocked(sendMaxMessage).mockRejectedValue(new Error("offline"));
    vi.mocked(sendTelegramMessage).mockResolvedValue({status:"sent",messageIds:[2]});
    const log=vi.spyOn(console,"error").mockImplementation(()=>{});
    try {expect(await sendGameNotification("room","test","event")).toEqual({max:{status:"failed"},telegram:{status:"sent",messageIds:[2]}});} finally {log.mockRestore();}
  });
});
