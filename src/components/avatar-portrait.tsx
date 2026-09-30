import { getAvatar } from "@/lib/avatars";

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
  const x = avatar.column === 0 ? 0 : (avatar.column / 3) * 100;
  const y = avatar.row === 0 ? 0 : (avatar.row / 4) * 100;
  return (
    <span
      className={`avatar-portrait ${className}`.trim()}
      style={{
        "--avatar-color": avatar.color,
        "--avatar-x": avatarUrl ? "50%" : `${x}%`,
        "--avatar-y": avatarUrl ? "50%" : `${y}%`,
        ...(avatarUrl ? { backgroundImage: `url("${avatarUrl}")`, backgroundSize: "cover" } : {}),
      } as React.CSSProperties}
      role="img"
      aria-label={title || (avatarUrl ? "Аватар игрока" : avatar.name)}
      title={title || (avatarUrl ? "Аватар игрока" : avatar.name)}
    />
  );
}
