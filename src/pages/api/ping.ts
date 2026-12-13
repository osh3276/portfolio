import type { APIRoute } from "astro";
import { pingDatabase } from "../../lib/supabase";

export const prerender = false;

// Fire-and-forget keep-alive. Always reports success (204) so the browser
// never sees an error, even when the database is paused.
export const POST: APIRoute = async () => {
	await pingDatabase();
	return new Response(null, { status: 204 });
};

export const GET: APIRoute = async () => {
	await pingDatabase();
	return new Response(null, { status: 204 });
};
