import "server-only";

import type { McpServer } from "@modelcontextprotocol/server";
import type { z } from "zod";

import type { ApiKeyRow } from "@kit/database";

import { fieldsOf, type ToolField } from "@/lib/toolbox/spec";

import { registerClientTrackerTools } from "./client-tracker";
import { registerCrmTools } from "./crm";
import { registerRoadmapTools } from "./roadmap";

export { CRM_TOOL_SCOPES } from "./crm";
export { ROADMAP_TOOL_SCOPES } from "./roadmap";

export type McpToolDoc = { name: string; description: string; fields: ToolField[] };

/**
 * The Client Tracker tools as documentation. Registers them on a recording
 * stub — handlers are captured, never called — so the docs read straight
 * from the real tool definitions.
 */
export function listClientTrackerToolDocs(): McpToolDoc[] {
  return record((server, key) => registerClientTrackerTools(server, key, ""));
}

export function listRoadmapToolDocs(): McpToolDoc[] {
  return record((server, key) => registerRoadmapTools(server, key));
}

export function listCrmToolDocs(): McpToolDoc[] {
  return record((server, key) => registerCrmTools(server, key));
}

function record(
  register: (server: Pick<McpServer, "registerTool">, key: ApiKeyRow) => void,
): McpToolDoc[] {
  const out: McpToolDoc[] = [];
  const recorder = {
    registerTool(name: string, config: { description?: string; inputSchema?: z.ZodObject }) {
      out.push({
        name,
        description: config.description ?? "",
        fields: config.inputSchema ? fieldsOf(config.inputSchema) : [],
      });
      return undefined;
    },
  } as unknown as Pick<McpServer, "registerTool">;

  const stubKey = { id: "docs", userId: "docs", scopes: [] } as unknown as ApiKeyRow;
  register(recorder, stubKey);
  return out;
}

/** Which scope each tracker tool checks (mirrors client-tracker.ts). */
export const TRACKER_TOOL_SCOPES: Record<string, string> = {
  list_clients: "clients:read",
  create_client: "clients:write",
  update_client: "clients:write",
  create_task: "clients:write",
  update_task: "clients:write",
  list_tasks: "clients:read",
  create_invoice: "invoices:write",
  list_invoices: "invoices:read",
  get_invoice: "invoices:read",
  send_invoice: "invoices:write",
  record_payment: "invoices:write",
  void_invoice: "invoices:write",
  billing_summary: "clients:read",
};
