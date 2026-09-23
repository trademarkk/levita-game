import { mkdirSync } from "node:fs";

async function main() {
  mkdirSync("data",{recursive:true});
  // This command can never use production credentials or send chat messages.
  process.env.TURSO_DATABASE_URL="file:./data/disney-preview.db";
  delete process.env.TURSO_AUTH_TOKEN;
  delete process.env.MAX_BOT_TOKEN;
  delete process.env.MAX_CHAT_ID;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CHAT_ID;
  process.env.OWNER_PIN="2468";
  const {query}=await import("../src/lib/db");
  const {createRoom,createRoomPlayer}=await import("../src/lib/rooms");
  const {awardRolls}=await import("../src/lib/game");
  const existing=await query("SELECT slug FROM rooms WHERE name='Тест семи миров' LIMIT 1");
  if(existing.rows.length){console.log(`Preview: http://localhost:3001/room/${existing.rows[0].slug} — PIN 8642 (local test only)`);return;}
  const room=await createRoom({roomName:"Тест семи миров",ownerName:"Артём · тест",ownerPin:"8642",seasonName:"Приключение семи миров",endsAt:new Date(Date.now()+30*86400000),giftBudget:10000,finalPrize:"Путешествие мечты"});
  const viewer={roomId:room.roomId,userId:room.userId,membershipId:room.membershipId,displayName:"Артём · тест",avatarKey:"mickey",role:"owner" as const,branch:null};
  for(const [name,avatarKey,position] of [["Эльза · тест","elsa",17],["Моана · тест","moana",26],["Мерида · тест","merida",34],["Геркулес · тест","hercules",9]] as const){
    const player=await createRoomPlayer(viewer,{displayName:name,avatarKey});
    await query("UPDATE season_players SET position=? WHERE membership_id=?",[position,player.membershipId]);
  }
  for(let i=0;i<4;i++)await awardRolls(viewer,[viewer.membershipId],"Тестовое начисление");
  console.log(`Preview: http://localhost:3001/room/${room.slug} — PIN 8642 (local test only)`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});
