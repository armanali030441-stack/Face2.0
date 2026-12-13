import { requireUser } from "@/lib/auth/permissions";
import { userCanAccessFeature } from "@/lib/billing/service";
import { apiError } from "@/lib/http";

export async function GET(
  _request: Request,
  context: { params: Promise<{ featureKey: string }> },
) {
  try {
    const actor = await requireUser();
    const { featureKey } = await context.params;
    const allowed = await userCanAccessFeature(actor.id, featureKey);
    return Response.json({ featureKey, allowed });
  } catch (error) {
    return apiError(error);
  }
}
