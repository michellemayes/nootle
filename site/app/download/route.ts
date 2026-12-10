import { latestDownloadUrl } from "@/lib/download";

export async function GET() {
  return Response.redirect(await latestDownloadUrl(), 302);
}
