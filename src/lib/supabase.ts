import { randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Unrelated table used only by the keep-alive ping. It just needs a text
// primary key:
//
//   create table if not exists public.keepalive (id text primary key);
//
// The service role key bypasses RLS, so no policies are needed.
const KEEPALIVE_TABLE = "keepalive";
const KEEPALIVE_TIMEOUT_MS = 5_000;

export function supabaseClient(timeoutMs?: number): SupabaseClient {
	const url = import.meta.env.SUPABASE_URL as string | undefined;
	const key = import.meta.env.SUPABASE_SERVICE_ROLE_KEY as string | undefined;
	if (!url || !key) {
		throw new Error(
			"supabase: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY",
		);
	}

	return createClient(
		url,
		key,
		timeoutMs
			? {
					global: {
						fetch: (input: RequestInfo | URL, init?: RequestInit) =>
							fetch(input, {
								...init,
								signal: AbortSignal.timeout(timeoutMs),
							}),
					},
				}
			: undefined,
	);
}

/**
 * Wakes the Supabase project by inserting and immediately deleting a row.
 * Never throws: a paused or unreachable database must not break the site.
 */
export async function pingDatabase(): Promise<boolean> {
	try {
		const db = supabaseClient(KEEPALIVE_TIMEOUT_MS);
		const id = randomUUID();

		const { error } = await db.from(KEEPALIVE_TABLE).insert({ id });
		if (error) throw error;

		const { error: deleteError } = await db
			.from(KEEPALIVE_TABLE)
			.delete()
			.eq("id", id);
		if (deleteError) throw deleteError;

		return true;
	} catch (error) {
		console.warn(
			"keepalive ping failed:",
			error instanceof Error ? error.message : error,
		);
		return false;
	}
}
