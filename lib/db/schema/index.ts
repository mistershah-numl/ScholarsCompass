/**
 * Drizzle schema entry point. Every table module is re-exported from here so
 * drizzle-kit and the shared `db` instance see the whole schema.
 */
export * from "./auth";
export * from "./settings";
export * from "./audit";
export type { SealedValue } from "./types";
export * from "./ai";
export * from "./profile";
export * from "./opportunities";
export * from "./professors";
export * from "./embeddings";
export * from "./mailbox";
export * from "./credits";
export * from "./chat";
export * from "./documents";
export * from "./projects";
export * from "./plans";
export * from "./admin";
export * from "./automation";
