import { notFound } from "next/navigation";
import { AnimationPreview } from "@/components/animation-preview";

export default function PreviewPage() {
  if(process.env.NODE_ENV !== "development")notFound();
  return <AnimationPreview/>;
}
