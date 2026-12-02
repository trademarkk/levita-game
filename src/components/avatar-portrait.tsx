import { getAvatar } from "@/lib/avatars";
import { Zap, BookOpen, Dice5, Heart, MoonStar, Sprout, Gem, WandSparkles, Sparkles, Feather, Trophy, Snowflake, Flame, Star, Cat, Sun, FlaskConical, Lamp, Gift, HandHeart } from "lucide-react";

const emblems = [Zap, BookOpen, Dice5, Heart, MoonStar, Sprout, Gem, WandSparkles, Sparkles, Feather, Trophy, Snowflake, Flame, Star, Cat, Sun, FlaskConical, Lamp, Gift, HandHeart];

export function AvatarPortrait({
  avatarKey,
  avatarUrl,
  className = "",
  title,
}: {
  avatarKey: string;
  avatarUrl?: string | null;
  className?: string;
  title?: string;
}) {
  const avatar = getAvatar(avatarKey);
  const Emblem = emblems[avatar.row * 4 + avatar.column];
  const initials = avatar.name.split(" ").map(word => word[0]).slice(0, 2).join("");
  return (
    <span
      className={`avatar-portrait ${avatarUrl ? "custom-portrait" : "wizard-portrait"} ${className}`.trim()}
      style={{
        "--avatar-color": avatar.color,
        ...(avatarUrl ? { backgroundImage: `url("${avatarUrl}")`, backgroundSize: "cover", backgroundPosition: "center" } : {}),
      } as React.CSSProperties}
      role="img"
      aria-label={title || (avatarUrl ? "Аватар игрока" : avatar.name)}
      title={title || (avatarUrl ? "Аватар игрока" : avatar.name)}
    >
      {!avatarUrl && <><Emblem aria-hidden="true" className="wizard-emblem" strokeWidth={1.6} /><span className="wizard-initials" aria-hidden="true">{initials}</span></>}
    </span>
  );
}
