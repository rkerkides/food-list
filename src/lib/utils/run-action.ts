import { unstable_rethrow } from "next/navigation";

export const CONNECTION_MESSAGE = "Could not reach Trapezi. Check your connection, then try again.";

/**
 * Runs a server action from a click or submit handler. An action rejects when the phone is offline
 * or the app was updated underneath the page; turning that into a normal failure keeps the button
 * from spinning forever. Redirects (an expired session) still pass through to Next.
 */
export async function runAction<T>(action: () => Promise<T>): Promise<T | { ok: false; error: string }> {
  try {
    return await action();
  } catch (error) {
    unstable_rethrow(error);
    return { ok: false, error: CONNECTION_MESSAGE };
  }
}
