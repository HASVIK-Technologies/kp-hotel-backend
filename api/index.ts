import "reflect-metadata";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { createApp } from "../src/bootstrap";

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => void;

let expressHandler: Promise<ExpressHandler> | undefined;

async function getExpressHandler(): Promise<ExpressHandler> {
  if (!expressHandler) {
    expressHandler = (async () => {
      const app: NestExpressApplication = await createApp();
      await app.init();
      return app.getHttpAdapter().getInstance() as ExpressHandler;
    })().catch((error: unknown) => {
      expressHandler = undefined;
      throw error;
    });
  }
  return expressHandler;
}

export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const rewrittenUrl = new URL(
      req.url ?? "/",
      "http://localhost",
    );

    const originalPath =
      rewrittenUrl.searchParams.get("__vercel_path");

    const isApiPath =
      originalPath === "/api" ||
      originalPath?.startsWith("/api/");

    const isSwaggerPath =
      originalPath === "/swagger" ||
      originalPath?.startsWith("/swagger/") ||
      originalPath === "/swagger-json";

    if (!isApiPath && !isSwaggerPath) {
      res.statusCode = 400;
      res.end("Invalid Vercel rewrite path");
      return;
    }

    rewrittenUrl.searchParams.delete("__vercel_path");

    req.url = `${originalPath}${rewrittenUrl.search}`;

    const appHandler = await getExpressHandler();

    appHandler(req, res);
  } catch (error) {
    console.error("NestJS serverless initialization error:", error);

    if (!res.headersSent) {
      res.statusCode = 500;
      res.end("Internal Server Error");
    }
  }
}