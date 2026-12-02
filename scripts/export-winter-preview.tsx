import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, writeFileSync } from "node:fs";
import { GameBoard } from "../src/components/game-board";
import { AvatarPortrait } from "../src/components/avatar-portrait";
import { ArtifactPortrait } from "../src/components/artifact-portrait";
import { AchievementEmblem } from "../src/components/achievement-emblem";
import { BrandMark } from "../src/components/brand-mark";
import { avatars } from "../src/lib/avatars";
import { artifacts } from "../src/lib/artifacts";
import { achievementCatalog } from "../src/lib/achievement-catalog";
import { WINTER_TITLE } from "../src/lib/winter-theme";

const players = avatars.slice(0, 5).map((avatar, index) => ({
  membershipId: `demo-${index}`, displayName: ["Артём", "Алина", "Софья", "Татьяна", "Мария"][index],
  avatarKey: avatar.key, role: "player" as const, position: [0, 17, 26, 34, 58][index],
  availableRolls: 3, nextRollExpiresAt: null, blocked: false, cosmeticTier: Math.min(3, index),
}));

let css = readFileSync("src/app/globals.css", "utf8").replace('@import "tailwindcss";', "");
css += `body{padding:24px}main{max-width:1450px;margin:auto}.preview-heading{display:flex;justify-content:space-between;align-items:center;gap:24px;margin:12px 0 24px}.preview-heading h1{font-size:clamp(25px,3vw,42px);margin-bottom:8px}.preview-heading p{color:var(--ink-soft);margin:0}.preview-nav{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}.preview-nav button{padding:12px 18px;border:1px solid var(--line);border-radius:14px;background:var(--paper);cursor:pointer}.preview-nav button.active{background:#183651;color:#f7dfa1;border-color:#c1a56a}.preview-section[hidden]{display:none}.preview-heroes{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px}.preview-heroes article{text-align:center;background:var(--paper);padding:24px 12px;border:1px solid var(--line);border-radius:20px}.preview-heroes .avatar-portrait{width:90px;height:90px;border-radius:50%;margin:0 auto 15px;font-size:32px}.preview-heroes h3{margin:0;font-size:17px}.preview-message{padding:25px;background:#fcfdff;border:1px solid var(--line);border-radius:20px;max-width:700px;line-height:1.75}.preview-section .artifact-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:16px}.preview-section .artifact-grid article{padding:20px;text-align:center;border-radius:20px;background:#fcfdff}.preview-note{margin-top:24px;font-size:13px;color:var(--ink-soft)}@media(max-width:640px){body{padding:12px}.preview-heading{display:block}.preview-heading .brand-mark{margin-top:16px}}`;

const markup = renderToStaticMarkup(<main>
  <header className="preview-heading"><div><p className="eyebrow">Новогоднее приключение</p><h1>{WINTER_TITLE}</h1><p>Зимний Хогвартс · 70 клеток · 7 глав</p></div><BrandMark compact /></header>
  <nav className="preview-nav" aria-label="Разделы предпросмотра">{["Карта", "Герои", "Достижения", "Артефакты", "Уведомления"].map((label, index) => <button key={label} data-preview-tab={index} className={index === 0 ? "active" : ""}>{label}</button>)}</nav>
  <section className="preview-section" data-preview-panel="0"><GameBoard players={players} viewerId="demo-0" /><p className="preview-note">Волан-де-Морт охраняет проход между клетками 34 и 35. Командная победа открывает путь к новогоднему пиру.</p></section>
  <section className="preview-section" data-preview-panel="1" hidden><div className="preview-heroes">{avatars.map(avatar => <article key={avatar.key}><AvatarPortrait avatarKey={avatar.key} /><h3>{avatar.name}</h3></article>)}</div><p className="preview-note">Для каждого героя используются имя, индивидуальный цвет и волшебная эмблема.</p></section>
  <section className="preview-section" data-preview-panel="2" hidden><div className="title-showcase"><div className="title-grid">{achievementCatalog.map(achievement => <article className="title-card unlocked" key={achievement.key}><AchievementEmblem achievement={achievement} /><h3>{achievement.title}</h3><p>{achievement.description}</p><small>{achievement.story}</small></article>)}</div></div></section>
  <section className="preview-section" data-preview-panel="3" hidden><div className="artifact-grid">{artifacts.map((artifact, index) => <article key={artifact.achievement}><ArtifactPortrait index={index} /><h3>{artifact.name}</h3><p>{artifact.story}</p><small>Клетка {artifact.at}</small></article>)}</div></section>
  <section className="preview-section" data-preview-panel="4" hidden><article className="preview-message"><h2>❄️ {WINTER_TITLE}</h2><h3>✨ Чары Волан-де-Морта разрушены!</h3><p>Руководитель подтвердил достижение дневной цели — <b>100 000 ₽</b>.</p><p>Тёмные чары рассеялись: проход после клетки 34 открыт для каждого! Впереди — зимний Хогсмид и новогодний пир.</p></article><p className="preview-note">Пример оформления уведомления. Отправки в чаты не происходит.</p></section>
</main>);

let html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${WINTER_TITLE}</title><style>${css}</style></head><body>${markup}<script>document.querySelectorAll('[data-preview-tab]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-preview-tab]').forEach(b=>b.classList.toggle('active',b===button));document.querySelectorAll('[data-preview-panel]').forEach(panel=>panel.hidden=panel.dataset.previewPanel!==button.dataset.previewTab)}));</script></body></html>`;
for (const name of ["hogwarts-winter-board.webp", "hogwarts-winter-artifacts.webp", "voldemort-winter-realistic.webp"]) {
  html = html.replaceAll(`/assets/${name}`, `data:image/webp;base64,${readFileSync(`public/assets/${name}`).toString("base64")}`);
}
writeFileSync("docs/winter-preview.html", html);
console.log("docs/winter-preview.html — самостоятельный предпросмотр без сервера и доступа к базе.");
