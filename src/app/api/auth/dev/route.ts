import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function isDev() {
  return process.env.NODE_ENV === "development";
}

function notFound() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}

export async function GET() {
  if (!isDev()) return notFound();
  try {
    const users = await prisma.user.findMany({
      select: { id: true, name: true, email: true, image: true },
      orderBy: [{ lastLogin: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
    });
    return NextResponse.json({ users });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to load dev users" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  if (!isDev()) return notFound();
  try {
    let email: string | undefined;
    try {
      const body = await request.json();
      if (typeof body?.email === "string" && body.email.trim()) {
        email = body.email.trim();
      }
    } catch {
      // Empty or non-JSON body defaults to the most recent user
    }

    let user = email
      ? await prisma.user.findUnique({ where: { email } })
      : await prisma.user.findFirst({
          orderBy: [{ lastLogin: { sort: "desc", nulls: "last" } }, { createdAt: "asc" }],
        });

    if (!user) {
      const devEmail = email || "dev@matheditor.local";
      user = await prisma.user.create({
        data: {
          email: devEmail,
          name: email ? email.split("@")[0] : "Dev User",
          emailVerified: new Date(),
        },
      });
    }

    const sessionToken = randomUUID();
    const expires = new Date(Date.now() + SESSION_MAX_AGE_MS);
    await prisma.session.create({
      data: {
        sessionToken,
        userId: user.id,
        expires,
      },
    });

    const useSecureCookies =
      authOptions.useSecureCookies ??
      (process.env.NEXTAUTH_URL ? process.env.NEXTAUTH_URL.startsWith("https://") : false);
    const cookieName =
      authOptions.cookies?.sessionToken?.name ??
      `${useSecureCookies ? "__Secure-" : ""}next-auth.session-token`;

    const response = NextResponse.json({
      user: { id: user.id, name: user.name, email: user.email, image: user.image },
    });
    response.cookies.set(cookieName, sessionToken, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: useSecureCookies,
      expires,
    });
    return response;
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "Failed to create dev session" }, { status: 500 });
  }
}
