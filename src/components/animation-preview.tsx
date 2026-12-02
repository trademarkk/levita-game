"use client";
import { useState } from "react";
import { WebglEventCinematic } from "@/components/webgl-event-cinematic";
import { AchievementCelebration } from "@/components/achievement-celebration";
import { achievementCatalog } from "@/lib/achievement-catalog";
import type { RollOutcome } from "@/lib/game";

const scenes=[['treasure','Сундук'],['trap','Свиток'],['finish','Корона и салют'],['setback','Камнепад'],['accelerate','Ветер'],['extra','Дополнительный кубик'],['surprise','Событие'],['chapter','Титул главы']] as const;
export function AnimationPreview(){
  const [scene,setScene]=useState<string|null>(null);
  const outcome:RollOutcome={diceValue:4,startPosition:0,basePosition:4,finalPosition:4,cellType:scene==='extra'?'accelerate':scene||'normal',effectText:scene==='trap'?'Задание «Добрые слова»\nСними короткое видео с добрыми словами своей команде и отправь в общий чат.\nСледующий ход закрыт до проверки руководителем.':scene==='extra'?'Волшебство дарит дополнительный бросок.':scene==='accelerate'?'Попутный ветер переносит на 2 клетки вперёд.':'Радуга появляется, когда солнечный свет преломляется и отражается в каплях воды.',rewardTitle:'Сертификат на маркетплейс',rewardValue:500,winnerName:'Герой тестового сезона',seasonCompleted:scene==='finish',unlockedAchievements:[]};
  const achievement={...achievementCatalog.find(a=>a.key==='chapter-ice')!,progress:60,unlocked:true,unlockedAt:new Date().toISOString()};
  return <main style={{padding:24}}><h1>Проверка анимаций · только локально</h1><p>Эта страница не меняет игру и недоступна в production.</p><nav style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:20}}>{scenes.map(([key,label])=><button className="outline-button" key={key} onClick={()=>setScene(key)}>{label}</button>)}</nav><div className="map-stage" style={{position:'relative',minHeight:680,background:'url(/assets/hogwarts-winter-board.webp) center/cover',borderRadius:24,overflow:'hidden'}}>{scene==='chapter'?<AchievementCelebration achievement={achievement} current={0} total={1} onContinue={()=>setScene(null)} onOpenJourney={()=>setScene(null)}/>:scene&&<WebglEventCinematic key={scene} outcome={outcome} onContinue={()=>setScene(null)}/>}</div></main>;
}
