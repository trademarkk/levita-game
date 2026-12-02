import { winterArtifactCopy, winterChapters } from "@/lib/winter-theme";

const achievementKeys = ["chapter-pride-trail","chapter-watering-place","chapter-heir-rock","chapter-thorns","chapter-agrabah","chapter-ice","chapter-castle"] as const;
export const artifacts = achievementKeys.map((achievement, index) => ({
  achievement, ...winterArtifactCopy[index], color: winterChapters[index].color, at: (index + 1) * 10,
}));
