import { handleStaffApi } from "@/lib/staff-app/router";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ path?: string[] }> };
async function handler(request: Request, context: Context) {
  const { path = [] } = await context.params;
  return handleStaffApi(request, path);
}
export { handler as GET, handler as POST, handler as PATCH, handler as OPTIONS };
