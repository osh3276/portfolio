import { createHmac, timingSafeEqual } from "node:crypto";
import { Resend } from "resend";
import { supabaseClient } from "./supabase";

export function isValidEmail(email: string): boolean {
	return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

function siteUrl(): string {
	return (
		(import.meta.env.SITE_URL as string | undefined) ??
		(import.meta.env.SITE as string | undefined) ??
		"http://localhost:4321"
	);
}

// --- signed confirmation links (stateless, no storage needed) ---

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

function hmacSecret(): string {
	const s = import.meta.env.NEWSLETTER_SECRET as string | undefined;
	if (!s) throw new Error("newsletter: set NEWSLETTER_SECRET");
	return s;
}

/** Creates a signed token containing the email, valid for 24h. */
export function createConfirmationToken(email: string): string {
	const expires = Date.now() + TOKEN_TTL_MS;
	const payload = `${normalizeEmail(email)}:${expires}`;
	const sig = createHmac("sha256", hmacSecret()).update(payload).digest("hex");
	return `${payload}:${sig}`;
}

/** Returns the email if the token is valid and unexpired, otherwise null. */
export function verifyConfirmationToken(token: string): string | null {
	const parts = token.split(":");
	if (parts.length !== 3) return null;
	const [email, expiresRaw, sig] = parts;
	if (!isValidEmail(email) || !/^\d+$/.test(expiresRaw)) return null;

	const expected = createHmac("sha256", hmacSecret())
		.update(`${email}:${expiresRaw}`)
		.digest("hex");
	if (sig.length !== expected.length) return null;
	if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
	if (Number(expiresRaw) < Date.now()) return null;

	return email;
}

// --- subscriber list, stored in a Supabase Postgres table ---
// schema in supabase/schema.sql

/** Returns true if the email is already on the subscriber list. */
export async function isSubscribed(email: string): Promise<boolean> {
	const { data, error } = await supabaseClient()
		.from("subscribers")
		.select("email")
		.eq("email", normalizeEmail(email))
		.maybeSingle();
	if (error) throw new Error(error.message);
	return data !== null;
}

/** Adds the subscriber to the list (idempotent by email). */
export async function confirmSubscriber(email: string): Promise<void> {
	const { error } = await supabaseClient()
		.from("subscribers")
		.upsert({ email: normalizeEmail(email) }, { onConflict: "email" });
	if (error) throw new Error(error.message);
}

/** Removes a subscriber. Returns false if they weren't on the list. */
export async function unsubscribe(email: string): Promise<boolean> {
	const { error, count } = await supabaseClient()
		.from("subscribers")
		.delete({ count: "exact" })
		.eq("email", normalizeEmail(email));
	if (error) throw new Error(error.message);
	return (count ?? 0) > 0;
}

export async function sendConfirmationEmail(
	email: string,
	token: string,
): Promise<void> {
	const apiKey = import.meta.env.RESEND_API_KEY as string | undefined;
	if (!apiKey) throw new Error("newsletter: set RESEND_API_KEY");

	const resend = new Resend(apiKey);
	const confirmUrl = `${siteUrl()}/api/confirm?token=${encodeURIComponent(token)}`;

	const { error } = await resend.emails.send({
		from:
			(import.meta.env.NEWSLETTER_FROM as string | undefined) ??
			"onboarding@resend.dev",
		to: [email],
		subject: "confirm your newsletter subscription",
		html: `
			<div style="font-family: Verdana, Geneva, sans-serif; color: #000000; font-size: 16px; line-height: 1.35;">
				<h1 style="margin: 0 0 16px; font-family: 'Instrument Serif', Georgia, serif; font-weight: 400; font-size: 32px; line-height: 1.1; color: #000000;">almost there</h1>
				<p style="margin: 0 0 16px;">click the link below to confirm your subscription:</p>
				<p style="margin: 0 0 16px;"><a href="${confirmUrl}" style="color: #0000ff; text-decoration: underline;">confirm subscription</a></p>
				<p style="margin: 0;">if you didn't sign up for this, you can ignore this email.</p>
			</div>
		`,
	});
	if (error) throw new Error(error.message);
}
