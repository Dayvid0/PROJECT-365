import { permanentRedirect } from "next/navigation";

/** The reading hub graduated from preview to a confirmed feature at /app/reading. */
export default function ReadingPreviewRedirect() {
  permanentRedirect("/app/reading");
}
