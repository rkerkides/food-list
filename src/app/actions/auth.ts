"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { credentialsSchema } from "@/lib/domain/schemas";
import { ensureMigrations, getDb } from "@/lib/db";
import { createRepositories } from "@/lib/data/repositories";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  sessionCookieOptions,
} from "@/lib/auth/session";
import { ensureDemoUser } from "@/lib/services/seed";

export interface AuthState {
  error?: string;
  /** What was typed, so a mistake does not clear the form. Never the password. */
  email?: string;
  name?: string;
}

const text = (value: FormDataEntryValue | null) => (typeof value === "string" ? value.slice(0, 200) : "");
const WRONG_SIGN_IN = "That email and password combination does not match an account.";

async function repositories() {
  const db = getDb();
  await ensureMigrations(db);
  return createRepositories(db);
}

export async function signInAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = text(formData.get("email"));
  const parsed = credentialsSchema.safeParse({ email, password: formData.get("password") });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue?.path[0] === "email" ? issue.message : WRONG_SIGN_IN, email };
  }

  const repos = await repositories();
  const user = await repos.users.findByEmail(parsed.data.email);
  if (!user || !verifyPassword(parsed.data.password, user.password_hash)) {
    return { error: WRONG_SIGN_IN, email };
  }

  const { token, expiresAt } = await createSession(user.id);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  redirect("/");
}

export async function signUpAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const typed = { email: text(formData.get("email")), name: text(formData.get("name")) };
  const parsed = credentialsSchema.safeParse({ ...typed, password: formData.get("password") });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Check your details.", ...typed };
  }

  const repos = await repositories();
  const existing = await repos.users.findByEmail(parsed.data.email);
  if (existing) {
    return { error: "An account with that email already exists. Sign in instead.", ...typed };
  }

  const user = await repos.users.create({
    email: parsed.data.email,
    name: parsed.data.name?.trim() || parsed.data.email.split("@")[0],
    passwordHash: hashPassword(parsed.data.password),
  });

  const { token, expiresAt } = await createSession(user.id);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  redirect("/");
}

/** One-click demo access: creates (or reuses) the seeded demo account. */
export async function demoSignInAction(): Promise<void> {
  const repos = await repositories();
  const { userId } = await ensureDemoUser(repos);
  const { token, expiresAt } = await createSession(userId);
  const store = await cookies();
  store.set(SESSION_COOKIE, token, sessionCookieOptions(expiresAt));
  redirect("/");
}

export async function signOutAction(): Promise<void> {
  await destroySession();
  redirect("/login");
}
